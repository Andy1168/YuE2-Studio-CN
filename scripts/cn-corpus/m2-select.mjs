#!/usr/bin/env node
// P4 M2/M3 selection: extends only each active pack's Train slot from the content-valid
// candidate pool. Val/Test slots are frozen and asserted identical before writing.
//   node scripts/cn-corpus/m2-select.mjs [--min 10] [--max 12] [--write]
import { CORPUS, SONGS, REGISTRY, REPORTS, readJson } from './lib.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

export const normKey = (text) => String(text || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
export const sha = (text) => createHash('sha256').update(text).digest('hex');
export const lyricHashOf = (lyricsText) => {
  const body = String(lyricsText || '').split('\n').filter((l) => l.trim() && !l.trim().startsWith('['));
  return sha(body.join('\n'));
};
const contentErrors = (song) => (song.errors || []).filter((e) => !String(e).startsWith('split leak'));

// Pure selection over in-memory inputs so the gates can be tested without touching disk.
export function selectM2({ packsDoc, seeds, validation, selected, metaOf, lyricsOf, min = 10, max = 12 }) {
  const packs = packsDoc.packs;
  const active = new Set(packs.filter((p) => !p.retired).map((p) => p.id));
  const seedPack = new Map(seeds.filter((s) => s.pack).map((s) => [s.slug, s.pack]));
  const selectedSet = new Set(selected.selected || []);
  const byPack = JSON.parse(JSON.stringify(selected.by_pack || {}));
  const errors = [];

  // Freeze: Val/Test snapshot for identity assertion at the end.
  const frozen = {};
  for (const p of packs) frozen[p.id] = { val: [...(byPack[p.id]?.val || [])], test: [...(byPack[p.id]?.test || [])] };

  // Keys from all selected songs; Val/Test keys block Train additions (split-leak gate).
  const selPair = new Set(), selSha = new Set(), selLyric = new Set();
  const vtArtist = new Set(), vtTitle = new Set(), vtLyric = new Set();
  for (const slug of selectedSet) {
    const meta = metaOf(slug);
    if (!meta) continue;
    const lh = lyricHashOf(lyricsOf(slug));
    selPair.add(normKey(meta.title) + '|' + normKey(meta.artist));
    if (meta.audio_sha256) selSha.add(meta.audio_sha256);
    selLyric.add(lh);
    if (meta.split === 'val' || meta.split === 'test') {
      vtArtist.add(normKey(meta.artist));
      vtTitle.add(normKey(meta.title));
      vtLyric.add(lh);
    }
  }

  const validationBySlug = new Map((validation.songs || []).map((s) => [s.slug, s]));
  const validPool = {};
  const additions = {};
  for (const p of packs) {
    if (!active.has(p.id)) continue;
    validPool[p.id] = 0;
    const cur = byPack[p.id]?.train || [];
    const add = Math.max(0, max - cur.length);
    additions[p.id] = { before: cur.length, added: [], after: cur.length, shortfall_to_min: 0, rejected: {} };
    if (add === 0) continue;

    const curArtists = new Set(cur.map((slug) => normKey(metaOf(slug)?.artist)));
    const taken = { pair: new Set(selPair), sha: new Set(selSha), lyric: new Set(selLyric) };
    const cands = [];
    for (const [slug, pack] of seedPack) {
      if (pack !== p.id) continue;
      const meta = metaOf(slug);
      if (!meta) continue;
      if (selectedSet.has(slug)) { validPool[p.id]++; continue; }
      const v = validationBySlug.get(slug);
      if (!v) continue;
      const ce = contentErrors(v);
      if (ce.length) continue; // content-invalid: duplicates, clipping, lyrics gates, etc.
      validPool[p.id]++;
      const lh = lyricHashOf(lyricsOf(slug));
      const artistKey = normKey(meta.artist), titleKey = normKey(meta.title);
      const reject = (why) => { additions[p.id].rejected[why] = (additions[p.id].rejected[why] || 0) + 1; };
      if (vtArtist.has(artistKey)) { reject('val_test_artist'); continue; }
      if (vtTitle.has(titleKey)) { reject('val_test_title'); continue; }
      if (vtLyric.has(lh)) { reject('val_test_lyric'); continue; }
      if (taken.pair.has(titleKey + '|' + artistKey)) { reject('duplicate_title_artist'); continue; }
      if (meta.audio_sha256 && taken.sha.has(meta.audio_sha256)) { reject('duplicate_audio_sha'); continue; }
      if (taken.lyric.has(lh)) { reject('duplicate_lyric'); continue; }
      const flags = v.flags || [];
      const score = flags.length * 10 + ((v.clipping?.max_consecutive_ge_neg0_1 || 0) * 0.01)
        + (meta.lyric_median_chars_per_sec < 1.2 ? 1 : 0);
      cands.push({ slug, score, artistKey, titleKey, lh, sha256: meta.audio_sha256, newArtist: !curArtists.has(artistKey) });
    }
    cands.sort((a, b) => Number(b.newArtist) - Number(a.newArtist) || a.score - b.score || a.slug.localeCompare(b.slug));
    const chosen = [];
    const usedPair = new Set(taken.pair), usedSha = new Set(taken.sha), usedLyric = new Set(taken.lyric);
    const artistSeen = new Set(curArtists);
    // pass 1: one per new artist; pass 2: fill from remaining
    for (const pass of [1, 2]) {
      for (const c of cands) {
        if (chosen.length >= add) break;
        if (pass === 1 && (!c.newArtist || artistSeen.has(c.artistKey))) continue;
        if (chosen.some((x) => x.slug === c.slug)) continue;
        if (usedPair.has(c.titleKey + '|' + c.artistKey)) { continue; }
        if (c.sha256 && usedSha.has(c.sha256)) continue;
        if (usedLyric.has(c.lh)) continue;
        chosen.push(c);
        artistSeen.add(c.artistKey);
        usedPair.add(c.titleKey + '|' + c.artistKey);
        if (c.sha256) usedSha.add(c.sha256);
        usedLyric.add(c.lh);
      }
    }
    additions[p.id].added = chosen.map((c) => c.slug);
    additions[p.id].after = cur.length + chosen.length;
    additions[p.id].shortfall_to_min = Math.max(0, min - additions[p.id].after);
    if (chosen.length < add) additions[p.id].pool_exhausted = true;
  }

  // Assemble the new selected document.
  const newSelected = new Set(selectedSet);
  const newByPack = JSON.parse(JSON.stringify(byPack));
  for (const p of packs) {
    if (!active.has(p.id)) continue;
    const added = additions[p.id]?.added || [];
    if (!added.length) continue;
    if (!newByPack[p.id]) newByPack[p.id] = { train: [], val: [], test: [] };
    newByPack[p.id].train = [...(newByPack[p.id].train || []), ...added];
    for (const slug of added) newSelected.add(slug);
  }
  // Gate: Val/Test frozen for every pack (active and retired).
  for (const p of packs) {
    for (const split of ['val', 'test']) {
      const a = JSON.stringify(newByPack[p.id]?.[split] || []);
      const b = JSON.stringify(frozen[p.id][split]);
      if (a !== b) errors.push(`frozen ${split} changed for ${p.id}`);
    }
  }
  const shortfalls = packs.filter((p) => active.has(p.id) && (newByPack[p.id]?.train?.length || 0) < min)
    .map((p) => `${p.id}: ${newByPack[p.id]?.train?.length || 0}/${min}`);
  const total = newSelected.size;

  const prevM2 = selected.m2 || { additions: {}, batches: [] };
  const now = new Date().toISOString();
  const mergedAdditions = {};
  const batchAdditions = {};
  for (const [packId, v] of Object.entries(additions)) {
    const prev = prevM2.additions?.[packId];
    const added = [...new Set([...(prev?.added || []), ...v.added])];
    mergedAdditions[packId] = {
      before: prev ? prev.before : v.before,
      added,
      after: prev ? prev.after + v.added.length : v.after,
      shortfall_to_min: v.shortfall_to_min,
      rejected: v.rejected,
      pool_exhausted: v.pool_exhausted || false,
    };
    if (v.added.length) batchAdditions[packId] = { before: v.before, added: v.added, after: v.after, rejected: v.rejected, pool_exhausted: v.pool_exhausted || false };
  }
  const nextSelected = {
    ...selected,
    generated_at: selected.generated_at,
    total,
    selected: [...newSelected].sort(),
    by_pack: newByPack,
    shortfalls,
    pack_valid_pool: { ...(selected.pack_valid_pool || {}), ...validPool },
    m2: {
      generated_at: now,
      min, max,
      additions: mergedAdditions,
      batches: [...(prevM2.batches || []), { at: now, min, max, additions: batchAdditions }],
    },
  };
  return { nextSelected, additions, shortfalls, errors, total };
}

function main() {
  const args = process.argv.slice(2);
  const argVal = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
  const min = Number(argVal('--min', '10'));
  const max = Number(argVal('--max', '12'));
  const write = args.includes('--write');
  const packsDoc = JSON.parse(readFileSync(path.join(HERE, 'packs.json'), 'utf8'));
  const seeds = JSON.parse(readFileSync(path.join(HERE, 'seeds.json'), 'utf8'));
  const validation = readJson(path.join(REPORTS, 'validation.json'));
  const selected = readJson(path.join(REGISTRY, 'selected.json'));
  if (!validation || !selected) throw new Error('missing validation.json or selected.json');
  if (validation.total !== validation.songs.length) throw new Error('validation.json is not a full-pool validation run');
  const metaCache = new Map(), lyricsCache = new Map();
  const metaOf = (slug) => {
    if (!metaCache.has(slug)) {
      const p = path.join(SONGS, slug, 'normalized', 'meta.json');
      metaCache.set(slug, existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
    }
    return metaCache.get(slug);
  };
  const lyricsOf = (slug) => {
    if (!lyricsCache.has(slug)) {
      const p = path.join(SONGS, slug, 'normalized', 'lyrics.txt');
      lyricsCache.set(slug, existsSync(p) ? readFileSync(p, 'utf8') : '');
    }
    return lyricsCache.get(slug);
  };
  const res = selectM2({ packsDoc, seeds, validation, selected, metaOf, lyricsOf, min, max });
  if (res.errors.length) { console.error('GATE FAIL', res.errors.join('; ')); process.exit(1); }
  const active = packsDoc.packs.filter((p) => !p.retired);
  console.log(`m2-select active=${active.length} min=${min} max=${max} total ${selected.total} -> ${res.total}`);
  for (const p of active) {
    const a = res.additions[p.id];
    if (a && (a.added.length || a.rejected && Object.keys(a.rejected).length)) {
      console.log(`${p.id.padEnd(4)} train ${a.before} -> ${a.after} start=+${a.added.length} pool_exhausted=${Boolean(a.pool_exhausted)} rejected=${JSON.stringify(a.rejected)}`);
    }
  }
  console.log(`shortfalls_to_min=${res.shortfalls.length ? res.shortfalls.join(', ') : 'none'}`);
  if (!write) { console.log('DRY RUN (use --write to persist)'); return; }
  // Persist: update each added song's meta.split to train, then selected.json.
  for (const [packId, a] of Object.entries(res.additions)) {
    if (!a.added.length) continue;
    for (const slug of a.added) {
      const meta = metaOf(slug);
      if (!meta) throw new Error(`missing meta for ${slug}`);
      meta.split = 'train';
      meta.primary_pack = packId;
      writeFileSync(path.join(SONGS, slug, 'normalized', 'meta.json'), JSON.stringify(meta, null, 2));
    }
  }
  writeFileSync(path.join(REGISTRY, 'selected.json'), JSON.stringify(res.nextSelected, null, 2));
  const report = {
    generated_at: new Date().toISOString(), min, max,
    total_before: selected.total, total_after: res.total,
    additions: res.additions, shortfalls: res.shortfalls,
  };
  writeFileSync(path.join(REPORTS, 'm2-selection.json'), JSON.stringify(report, null, 2));
  console.log('written selected.json + reports/m2-selection.json');
}

if (process.argv[1] && path.basename(process.argv[1]) === 'm2-select.mjs') main();
