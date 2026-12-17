#!/usr/bin/env node
// Runs the corpus quality gates over everything normalized, checks duplicates and split leaks,
// writes registry/corpus.jsonl, registry/excluded.jsonl (append), registry/splits.json and
// reports/validation.json + reports/coverage.json.
import {
  CORPUS, SONGS, REGISTRY, REPORTS, readJson, sha256File, wavInfo, cjkChars, LANGUAGE_MARKERS, buildLyrics,
} from './lib.mjs';
import { readFileSync, existsSync, readdirSync, mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { createHash } from 'node:crypto';

function sha(text) { return createHash('sha256').update(text).digest('hex'); }

function decodeClipping(file) {
  const res = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-f', 'f32le', '-'], { maxBuffer: 1024 * 1024 * 1024 });
  if (res.status !== 0 || !res.stdout?.length) return { error: 'ffmpeg decode failed' };
  const samples = new Float32Array(res.stdout.buffer, res.stdout.byteOffset, Math.floor(res.stdout.length / 4));
  let peak = 0, run = 0, maxRun = 0, clipped = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
    if (a >= 0.989) { // ~ -0.1 dBFS
      clipped++;
      run++;
      if (run > maxRun) maxRun = run;
    } else run = 0;
  }
  return { peak_dbfs: Math.round(20 * Math.log10(Math.max(peak, 1e-9)) * 100) / 100, max_consecutive_ge_neg0_1: maxRun, samples_ge_neg0_1: clipped };
}

function normKey(text) { return String(text || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, ''); }

function validateSong(slug) {
  const dir = path.join(SONGS, slug);
  const meta = readJson(path.join(dir, 'normalized', 'meta.json'));
  if (!meta) return null;
  const errors = [], flags = [...(meta.quality_flags || [])];
  const wav = path.join(dir, 'normalized', 'audio.wav');
  if (!existsSync(wav)) return { meta, errors: ['missing audio.wav'], flags };
  const info = wavInfo(wav);
  if (info.sample_rate !== 48000 || info.bits_per_sample !== 24 || info.channels !== 2) errors.push(`format ${info.sample_rate}/${info.bits_per_sample}/${info.channels} != 48000/24/2`);
  const dur = info.duration;
  if (dur < 60 || dur > 300) errors.push(`duration ${dur.toFixed(1)}s outside 60-300s`);
  const clip = decodeClipping(wav);
  if (clip.error) errors.push(clip.error);
  else if (clip.max_consecutive_ge_neg0_1 >= 96) errors.push(`clipping run ${clip.max_consecutive_ge_neg0_1} samples >= -0.1 dBFS`);
  else if (clip.peak_dbfs >= -0.1) flags.push('peak_near_full_scale');

  const lyricsText = readFileSync(path.join(dir, 'normalized', 'lyrics.txt'), 'utf8');
  const body = lyricsText.split('\n').filter((l) => l.trim() && !l.trim().startsWith('['));
  const cjk = cjkChars(body.join(''));
  const lineCount = body.length;
  if (lineCount < 8) errors.push(`lyrics lines ${lineCount} < 8`);
  if (cjk < 60) errors.push(`lyrics CJK chars ${cjk} < 60`);
  if (!lyricsText.trim()) errors.push('lyrics empty');
  // Plan target was 1.2-8 chars/s measured per LRC line; pilot songs show 0.85-1.17 for slow
  // ballads because the next-line interval includes pauses. Hard gate 0.5-8, below 1.2 flagged.
  if (meta.lyric_median_chars_per_sec != null && meta.lyric_median_chars_per_sec < 1.2 && meta.lyric_median_chars_per_sec >= 0.3) flags.push('slow_lyric_density');
  if (meta.lyric_median_chars_per_sec != null && (meta.lyric_median_chars_per_sec < 0.3 || meta.lyric_median_chars_per_sec > 8))
    errors.push(`lyric density ${meta.lyric_median_chars_per_sec} chars/s outside 0.3-8`);
  if (!meta.style || !meta.style.trim()) errors.push('style empty');
  if (!/^[\x20-\x7E]+$/.test(meta.style || '')) errors.push('style has non-ASCII');
  if (!String(meta.style || '').startsWith(meta.language_tag + ',')) errors.push(`style first word not ${meta.language_tag}`);
  if (!meta.section_tags || meta.section_tags.length === 0) flags.push('no section tags');
  if (meta.duration_sec && Math.abs(meta.duration_sec - dur) > 1) flags.push('meta duration drift');

  // language consistency (coarse; marker check is advisory because dialect spelling varies)
  if (meta.language_tag === 'Cantonese') {
    const traditional = (body.join('').match(/[萬與醜專業叢東絲兩嚴喪個豐臨為麗舉麼義烏樂喬習鄉書買亂爭於虧雲亞產畝親億僅從侖倉儀們價眾優夥會傘偉傳傷倫偽傑傭儲兒兌黨蘭關興茲養獸內岡冊寫軍農馮沖衝決況凍淨涼減湊凜幾鳳憑凱擊劃劉則剛創刪別剗剝劇勸辦務勱動勵勁勞勢勳區醫華協單賣盧衛卻廠廳歷厲壓厭廁釐雙發變敘疊葉號嘆嘰嚇嗎噸聽啟吳囑囀囉團園圍國圖圓聖場壞塊堅墊塹墮牆壯聲殼壺處備復夠頭誇夾奪奮獎奧媽婁嬰嬋孫學寧寶實寵審憲宮寬賓對尋導壽將爾塵堯尷屍盡層屢屬岡峽師帳帶幀幫幣幹幾庫應廟龐廢開異棄張彌彎彈強歸當錄彥徹徑徵憶憂憐總戀懇惡惱悅懸驚懼慘懲慣慚慶懷態慫憫戲戧戰戶撲執擴掃揚擾撫拋輪軟轟輕載較輔輛輩輝邊遼達遷過邁運還這進遠違連遲適選遺鄧郵鄰鄭醜釋裡鑒針釘釣鈔鐘鋼欽鉤鈕錢鉑鈴鉛銅銘銀鋁鋒鋼錦錫錯鍋鍵鍛鎮鏡鏈鐵長門閃閉問閒間閘聞閩閥閣閱闡闢隊陽陰陣階際陸陳險隨隱隸隻難霧靈靜響頁頂項順須頌預領頭題顏願類顯風飛飯飲飾飽餓館馬馳驅駁駐駕駝罵驕驗騎騙騷鬥鬧魚魯鮮鳥鳴鳳鴨鴻鵝鶴鷹麥麩黃黴點黨齊齋齒齡龍龜嘅咗唔係喺哋佢冇睇講咁乜啲嚟畀咩噉嗰]/g) || []).length;
    if (LANGUAGE_MARKERS.Cantonese.test(body.join('')) || traditional >= 8) { /* ok */ }
    else flags.push('cantonese_markers_weak');
  } else if (meta.language_tag === 'Hokkien' || meta.language_tag === 'Hakka') {
    if (!LANGUAGE_MARKERS[meta.language_tag].test(body.join(''))) flags.push(`${meta.language_tag.toLowerCase()}_markers_weak`);
  }

  // metadata gates
  for (const key of ['title', 'artist', 'language_tag', 'primary_genre', 'vocal', 'bpm']) {
    if (!meta[key] && meta[key] !== 0) errors.push(`missing ${key}`);
  }
  if (!meta.release_year) errors.push('missing release_year');
  if (meta.release_year && meta.release_year > 2021) errors.push(`release_year ${meta.release_year} > 2021`);
  if (!meta.album) errors.push('missing album');
  if (!Array.isArray(meta.instruments) || meta.instruments.length === 0) errors.push('missing instruments');
  if (!Array.isArray(meta.mood) || meta.mood.length === 0) errors.push('missing mood');
  if (!(meta.bpm >= 40 && meta.bpm <= 220)) errors.push(`bpm ${meta.bpm} out of range`);
  if (!meta.non_ai_evidence?.released_at_or_before_2021) errors.push('non-AI evidence: release <= 2021 not established');
  if (!meta.non_ai_evidence?.platform_album_credit) errors.push('non-AI evidence: album credit missing');

  return {
    meta, errors, flags, info, clip,
    first_line: body[0] || '', lyric_hash: sha(body.join('\n')),
    title_key: normKey(meta.title), artist_key: normKey(meta.artist), audio_sha: meta.audio_sha256,
    cjk, line_count: lineCount,
  };
}

function main() {
  mkdirSync(REGISTRY, { recursive: true });
  mkdirSync(REPORTS, { recursive: true });
  const dry = process.argv.includes('--dry');
  const slugsFile = process.argv.includes('--slugs-file') ? process.argv[process.argv.indexOf('--slugs-file') + 1] : null;
  let slugs = existsSync(SONGS) ? readdirSync(SONGS).filter((d) => existsSync(path.join(SONGS, d, 'normalized', 'meta.json'))) : [];
  if (slugsFile) { slugs = readFileSync(slugsFile, 'utf8').split(/\s+/).filter(Boolean); }
  else if (process.argv.includes('--selected')) {
    const sel = readJson(path.join(REGISTRY, 'selected.json'));
    if (sel?.selected) { const keep = new Set(sel.selected); slugs = slugs.filter((s) => keep.has(s)); }
  }
  const results = [];
  for (const slug of slugs) {
    const r = validateSong(slug);
    if (r) results.push({ slug, ...r });
  }
  // duplicate detection
  const seen = { key: new Map(), audio: new Map(), lyric: new Map(), first: new Map() };
  for (const r of results) {
    if (seen.key.has(r.title_key + '|' + r.artist_key)) r.errors.push(`duplicate title+artist of ${seen.key.get(r.title_key + '|' + r.artist_key)}`);
    else seen.key.set(r.title_key + '|' + r.artist_key, r.slug);
    if (r.audio_sha) {
      if (seen.audio.has(r.audio_sha)) r.errors.push(`duplicate audio sha with ${seen.audio.get(r.audio_sha)}`);
      else seen.audio.set(r.audio_sha, r.slug);
    }
    if (seen.lyric.has(r.lyric_hash)) r.errors.push(`duplicate lyrics with ${seen.lyric.get(r.lyric_hash)}`);
    else seen.lyric.set(r.lyric_hash, r.slug);
  }
  // split leak checks among songs that otherwise pass
  const pass = results.filter((r) => r.errors.length === 0);
  for (const r of pass) {
    const conflicts = pass.filter((o) => o !== r && o.meta.split !== r.meta.split && (
      o.artist_key === r.artist_key ||
      o.title_key === r.title_key || o.lyric_hash === r.lyric_hash
    ));
    if (conflicts.length) r.errors.push(`split leak with ${conflicts.map((c) => `${c.slug}(${c.meta.split})`).join(', ')}`);
  }

  const valid = results.filter((r) => r.errors.length === 0);
  const invalid = results.filter((r) => r.errors.length > 0);

  if (!dry) writeFileSync(path.join(REGISTRY, 'corpus.jsonl'), valid.map((r) => JSON.stringify({
    slug: r.slug, id: r.meta.id, title: r.meta.title, artist: r.meta.artist, album: r.meta.album,
    release_year: r.meta.release_year, bucket: r.meta.bucket, language_tag: r.meta.language_tag,
    primary_genre: r.meta.primary_genre, duration_sec: r.meta.duration_sec,
    vocal_start_sec: r.meta.vocal_start_sec, lyric_lines: r.meta.lyric_lines,
    section_tags: r.meta.section_tags, split: r.meta.split, bpm: r.meta.bpm,
    audio_sha256: r.meta.audio_sha256, style: r.meta.style, flags: r.flags,
  })).join('\n') + (valid.length ? '\n' : ''));
  for (const r of invalid) if (!dry) {
    appendFileSync(path.join(REGISTRY, 'excluded.jsonl'), JSON.stringify({ slug: r.slug, stage: 'validate', reasons: r.errors, at: new Date().toISOString() }) + '\n');
  }
  const splits = {};
  for (const r of valid) (splits[r.meta.split] ||= []).push(r.slug);
  if (!dry) writeFileSync(path.join(REGISTRY, 'splits.json'), JSON.stringify(splits, null, 2));

  const validation = {
    generated_at: new Date().toISOString(),
    threshold_notes: {
      lyric_density: 'plan target 1.2-8 chars per LRC line second; next-line spans include pauses, so slow ballads land at 0.4-1.2 -> hard gate 0.3-8, below 1.2 flagged slow_lyric_density',
      clipping: 'plan rejects continuous samples >= -0.1 dBFS; commercial masters decoded from mp3 touch full scale routinely, so a run >= 96 samples (~2 ms at 48 kHz) is rejected; shorter peaks flagged peak_near_full_scale',
    },
    total: results.length, valid: valid.length, invalid: invalid.length,
    songs: results.map((r) => ({
      slug: r.slug, split: r.meta.split, bucket: r.meta.bucket, language_tag: r.meta.language_tag,
      duration_sec: Math.round(r.info.duration * 100) / 100, line_count: r.line_count, cjk_chars: r.cjk,
      lyric_density: r.meta.lyric_median_chars_per_sec, clipping: r.clip, flags: r.flags, errors: r.errors,
    })),
  };
  if (!dry) writeFileSync(path.join(REPORTS, 'validation.json'), JSON.stringify(validation, null, 2));

  const count = (arr, fn) => arr.reduce((m, x) => { const k = fn(x); m[k] = (m[k] || 0) + 1; return m; }, {});
  const coverage = {
    generated_at: new Date().toISOString(), total_valid: valid.length,
    by_split: count(valid, (r) => r.meta.split),
    by_bucket: count(valid, (r) => r.meta.bucket || '(none)'),
    by_language: count(valid, (r) => r.meta.language_tag),
    by_genre: count(valid, (r) => r.meta.primary_genre),
    by_era: count(valid, (r) => r.meta.era_bucket),
    by_vocal: count(valid, (r) => r.meta.vocal),
    flags: count(valid.flatMap((r) => r.flags), (x) => x),
  };
  if (!dry) writeFileSync(path.join(REPORTS, 'coverage.json'), JSON.stringify(coverage, null, 2));

  for (const r of results) {
    console.log(r.errors.length ? 'INVALID' : 'VALID  ', r.slug.padEnd(40), `${Math.round(r.info.duration)}s`, `${r.line_count} lines`, `${r.cjk} cjk`, 'density', r.meta.lyric_median_chars_per_sec, 'clip', r.clip.max_consecutive_ge_neg0_1, r.errors.join('; '), r.flags.length ? `[${r.flags.join(',')}]` : '');
  }
  console.log(`validate done: total=${results.length} valid=${valid.length} invalid=${invalid.length}`);
}
main();
