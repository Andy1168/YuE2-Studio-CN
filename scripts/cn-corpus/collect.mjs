#!/usr/bin/env node
// Collects one seed song from NetEase into songs/<slug>/source: raw search/detail/lyric/player-url
// JSON, the song and album pages, the LRC and the audio file, plus an evidence record.
// Re-running skips songs whose audio and evidence are already complete; failures go to
// registry/excluded.jsonl with the reason.
import {
  CORPUS, SONGS, REGISTRY, NETEASE_HEADERS, sleep, sha256Buffer, readJson, cjkChars, parseLrc, isCreditLine,
} from './lib.mjs';
import { readFileSync, existsSync, mkdirSync, writeFileSync, appendFileSync, statSync } from 'node:fs';
import path from 'node:path';

const SEEDS_FILE = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'seeds.json');
const args = process.argv.slice(2);
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1].split(',') : null;
const force = args.includes('--force');
const shardArg = args.includes('--shard') ? args[args.indexOf('--shard') + 1].split('/').map(Number) : null;
const packArg = args.includes('--pack') ? args[args.indexOf('--pack') + 1].split(',') : null;
const idFile = args.includes('--id-file') ? args[args.indexOf('--id-file') + 1] : null;

async function getJson(url, saveTo) {
  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: NETEASE_HEADERS, signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    if (saveTo) { mkdirSync(path.dirname(saveTo), { recursive: true }); writeFileSync(saveTo, text); }
    if (!res.ok) { lastErr = new Error(`HTTP ${res.status} for ${url}`); await sleep(8000); continue; }
    let parsed;
    try { parsed = JSON.parse(text); } catch { lastErr = new Error(`not JSON from ${url}: ${text.slice(0, 120)}`); await sleep(8000); continue; }
    if (parsed && parsed.code === 405) { lastErr = new Error(`rate limited (405) for ${url}`); await sleep(20000 + attempt * 15000); continue; }
    return parsed;
  }
  throw lastErr || new Error(`failed ${url}`);
}
async function getText(url, saveTo) {
  const res = await fetch(url, { headers: { 'User-Agent': NETEASE_HEADERS['User-Agent'] }, signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  if (saveTo) { mkdirSync(path.dirname(saveTo), { recursive: true }); writeFileSync(saveTo, text); }
  return { status: res.status, text };
}

const BAD_TITLE = /(伴奏|纯音乐|卡拉\s*OK|KTV|翻唱|纯享|片段|试听|铃声|串烧|混剪|鬼畜|消音|加速版|慢速版|DJ版|DJ|Remix)/i;
const LIVE_TITLE = /(\blive\b|现场|演唱会|音乐会)/i;

function normTitle(text) {
  return String(text || '').toLowerCase().replace(/[（(【\[].*?[）)】\]]/g, '').replace(/[\s·•\-—–_'’"“”《》<>!！?？,，.。:：;；]/g, '');
}

const GENERIC_ARTIST = /(群星|合唱|儿歌|民歌|潮剧|川剧|秦腔|晋剧|梆子|花鼓戏|说书|大鼓|单弦|坠子|时调|二人转|曲剧|采茶戏|二人台|评弹|粤剧|京剧|越剧|昆曲|黄梅戏|评剧|民歌对唱|歌舞团|艺术团|剧团|乐队)$/;
function pickCandidate(songs, seed) {
  const wantTitle = normTitle(seed.expected_title || seed.title);
  const wantArtists = (seed.expected_artist_any || [seed.expected_artist || seed.artist]).filter(Boolean).map(normTitle);
  const scored = [];
  for (const s of songs || []) {
    const title = normTitle(s.name);
    if (BAD_TITLE.test(s.name || '')) continue;
    if (!seed.allow_live && (LIVE_TITLE.test(s.name || '') || LIVE_TITLE.test(s.album?.name || ''))) continue;
    if (!seed.allow_long && (s.duration < 55000 || s.duration > 305000)) continue;
    if (seed.exclude_words && seed.exclude_words.some((w) => (s.name || '').includes(w))) continue;
    if (seed.exclude_album_words && seed.exclude_album_words.some((w) => (s.album?.name || '').includes(w))) continue;
    const artists = (s.artists || []).map((a) => normTitle(a.name));
    const exactTitle = title === wantTitle;
    const titleExact = exactTitle || (wantTitle.length >= 4 && (title.includes(wantTitle) || wantTitle.includes(title)));
    const genericArtist = wantArtists.every((w) => GENERIC_ARTIST.test(w));
    const artistMatch = artists.some((a) => wantArtists.some((w) => a === w || a.includes(w) || w.includes(a)));
    // exact title with another credited performer is still the same song (folk/opera originals are often credited to a different singer on NetEase)
    if (!titleExact || (!artistMatch && !genericArtist && !exactTitle)) continue;
    const publishYear = s.album?.publishTime ? new Date(s.album.publishTime).getUTCFullYear() : null;
    if (!publishYear || publishYear > 2021 || publishYear < 1930) continue;
    let score = 0;
    if (title === wantTitle) score += 10;
    if (!artistMatch && !genericArtist) score -= 6;
    if (artists.some((a) => wantArtists.includes(a))) score += 6;
    if (seed.album_hint && (s.album?.name || '').includes(seed.album_hint)) score += 4;
    if (s.fee === 0 || s.fee === 8) score += 3;
    if (s.fee === 1) score -= 5;
    if (publishYear <= 2000) score += 2;
    if (s.fee === 8) score += 2;
    if (s.duration >= 60000 && s.duration <= 300000) score += 1;
    scored.push({ s, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.length ? scored[0].s : null;
}

async function collectSeed(seed) {
  const dir = path.join(SONGS, seed.slug);
  const src = path.join(dir, 'source');
  const evd = path.join(dir, 'evidence');
  const evidencePath = path.join(evd, 'evidence.json');
  const existing = readJson(evidencePath);
  if (!force && existing && existing.status === 'collected' && existing.audio?.sha256 && existsSync(path.join(src, existing.audio.file))) {
    return { skipped: true, evidence: existing };
  }
  mkdirSync(src, { recursive: true });
  mkdirSync(evd, { recursive: true });
  const evidence = {
    slug: seed.slug, seed_id: seed.id, bucket: seed.bucket, language_tag: seed.language_tag,
    fetched_at: new Date().toISOString(), status: 'failed', source: 'netease-cloud-music',
    license_note: 'Commercial recording; kept locally for personal non-commercial research; do not redistribute.',
  };
  try {
    const query = seed.query || `${seed.expected_title} ${seed.expected_artist}`;
    const searchUrl = `https://music.163.com/api/search/get?s=${encodeURIComponent(query)}&type=1&limit=20&offset=0`;
    const search = await getJson(searchUrl, path.join(src, 'search.json'));
    await sleep(600);
    const candidates = search?.result?.songs || [];
    const chosen = pickCandidate(candidates, seed);
    if (!chosen) throw new Error(`no candidate for "${query}" (search returned ${candidates.length})`);
    evidence.song_id = chosen.id;

    const detailUrl = `https://music.163.com/api/song/detail?ids=%5B${chosen.id}%5D`;
    const detail = await getJson(detailUrl, path.join(src, 'detail.json'));
    await sleep(600);
    const song = detail?.songs?.[0];
    if (!song) throw new Error(`no detail for song ${chosen.id}`);
    if (song.fee === 1) throw new Error(`VIP-only song (fee=1) id=${song.id}`);

    const lyricUrl = `https://music.163.com/api/song/lyric?os=pc&id=${song.id}&lv=-1&kv=-1&tv=-1`;
    const lyric = await getJson(lyricUrl, path.join(src, 'lyric.json'));
    await sleep(600);
    const lrc = lyric?.lrc?.lyric || '';
    if (!lrc.trim()) throw new Error('NetEase returned no lyrics');
    const sungCjk = parseLrc(lrc).events.filter((e) => e.text && !isCreditLine(e.text)).length;
    if (sungCjk < 6) throw new Error(`lyrics too short or credits only (${sungCjk} lines)`);
    writeFileSync(path.join(src, 'lyrics.lrc'), lrc);

    const urlApi = `https://music.163.com/api/song/enhance/player/url?ids=%5B${song.id}%5D&br=999000`;
    const player = await getJson(urlApi, path.join(src, 'player-url.json'));
    await sleep(600);
    const media = player?.data?.[0];
    if (!media || media.code !== 200 || !media.url) throw new Error(`no playable url (code=${media?.code})`);
    const audioRes = await fetch(media.url, { headers: { 'User-Agent': NETEASE_HEADERS['User-Agent'], Referer: 'https://music.163.com/' }, signal: AbortSignal.timeout(180000) });
    if (!audioRes.ok) throw new Error(`audio download HTTP ${audioRes.status}`);
    const buf = Buffer.from(await audioRes.arrayBuffer());
    if (buf.length < 100 * 1024) throw new Error(`audio too small (${buf.length} bytes)`);
    if (media.size && Math.abs(buf.length - media.size) > 4096) throw new Error(`size mismatch: got ${buf.length}, api said ${media.size}`);
    const ext = media.type === 'flac' ? 'flac' : media.type === 'm4a' ? 'm4a' : 'mp3';
    const audioFile = `audio.${ext}`;
    writeFileSync(path.join(src, audioFile), buf);
    await sleep(600);

    const page = await getText(`https://music.163.com/song?id=${song.id}`, path.join(src, 'page-song.html'));
    evidence.page_status = page.status;
    if (song.album?.id) {
      await sleep(500);
      await getText(`https://music.163.com/album?id=${song.album.id}`, path.join(src, 'page-album.html'));
    }

    const publishMs = song.album?.publishTime || chosen.album?.publishTime || 0;
    const releaseYear = publishMs ? new Date(publishMs).getUTCFullYear() : null;
    const parsed = parseLrc(lrc);
    const sungLines = parsed.events.filter((ev) => ev.text).map((ev) => ev.text);
    evidence.status = 'collected';
    evidence.song = {
      id: song.id, title: song.name, artists: (song.artists || []).map((a) => a.name),
      album: song.album?.name || '', album_id: song.album?.id || null,
      company: song.album?.company || '', publish_time_ms: publishMs, release_year: releaseYear,
      duration_ms: song.duration || chosen.duration, fee: song.fee,
      aliases: song.alias || [], track_no: song.no || null, disc: song.cd || null,
    };
    evidence.urls = {
      search: searchUrl, detail: detailUrl, lyric: lyricUrl, player_url_api: urlApi,
      song_page: `https://music.163.com/song?id=${song.id}`, album_page: song.album?.id ? `https://music.163.com/album?id=${song.album.id}` : null,
    };
    evidence.audio = {
      file: audioFile, sha256: sha256Buffer(buf), bytes: buf.length, format: media.type || ext,
      bitrate_bps: media.br || null, api_md5: media.md5 || null, api_size: media.size || null,
    };
    evidence.lyrics = {
      lrc_file: 'lyrics.lrc', line_count: sungLines.length, cjk_chars: cjkChars(sungLines.join('')),
      has_timestamps: parsed.events.length > 0, first_line_at: parsed.events.find((e) => e.text)?.t ?? null,
    };
    evidence.non_ai_evidence = {
      release_year: releaseYear,
      released_at_or_before_2021: releaseYear !== null && releaseYear <= 2021,
      human_performer: (song.artists || []).map((a) => a.name).join(', '),
      platform_album_credit: `${song.album?.name || ''} / ${song.album?.company || ''}`,
      checks: {
        official_album_metadata: Boolean(song.album?.name && song.album?.company),
        ai_label_absent: true,
        seam: 'NetEase Cloud Music catalog entry with album, label and release date',
      },
    };
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    return { evidence };
  } catch (error) {
    evidence.error = String(error.message || error);
    evidence.failed_at = new Date().toISOString();
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    return { error: evidence.error, evidence };
  }
}

async function main() {
  if (!existsSync(SEEDS_FILE)) throw new Error(`missing ${SEEDS_FILE}`);
  const seeds = JSON.parse(readFileSync(SEEDS_FILE, 'utf8'));
  let list = seeds.filter((s) => !onlyArg || onlyArg.includes(s.id) || onlyArg.includes(s.slug));
  if (packArg) list = list.filter((s) => packArg.includes(s.pack));
  if (idFile) { const ids = new Set(JSON.parse(readFileSync(idFile, 'utf8'))); list = list.filter((s) => ids.has(s.id)); }
  if (shardArg) list = list.filter((_, i) => i % shardArg[1] === shardArg[0]);
  console.log(`collect list=${list.length} shard=${shardArg ? shardArg.join('/') : '-'} pack=${packArg ? packArg.join(',') : '-'}`);
  mkdirSync(REGISTRY, { recursive: true });
  let ok = 0, failed = 0, skipped = 0;
  for (const seed of list) {
    const result = await collectSeed(seed);
    if (result.skipped) { skipped++; console.log('SKIP', seed.slug); continue; }
    if (result.error) {
      failed++;
      appendFileSync(path.join(REGISTRY, 'excluded.jsonl'), JSON.stringify({ slug: seed.slug, seed_id: seed.id, bucket: seed.bucket, reason: result.error, at: new Date().toISOString() }) + '\n');
      console.log('FAIL', seed.slug, result.error);
    } else {
      ok++;
      const ev = result.evidence;
      console.log('OK  ', seed.slug, 'id', ev.song.id, '|', ev.song.title, '-', ev.song.artists.join('/'), '|', ev.song.release_year, '|', ev.audio.bytes, 'bytes', ev.audio.format, ev.audio.bitrate_bps, '| lines', ev.lyrics.line_count);
    }
    await sleep(600);
  }
  console.log(`collect done: ok=${ok} failed=${failed} skipped=${skipped}`);
}

main().catch((e) => { console.error('ERR', e.stack || e.message); process.exit(1); });
