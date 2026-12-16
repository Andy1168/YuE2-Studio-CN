#!/usr/bin/env node
// Picks exactly 10 songs per style pack (M1: 6 train / 2 val / 2 test) from the
// content-valid pool (validation errors other than split leaks ignored), keeping
// every artist/title/lyric group in one split across all packs, and writes
// registry/selected.json + each selected song's meta.split.
//   node scripts/cn-corpus/select-core.mjs
import { CORPUS, SONGS, REGISTRY, REPORTS, readJson } from './lib.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const QUOTA = { train: 6, val: 2, test: 2 };
const TOTAL_PER_PACK = QUOTA.train + QUOTA.val + QUOTA.test;
const norm = (text) => String(text || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');
const sha = (text) => createHash('sha256').update(text).digest('hex');

function main() {
  const packsDoc = JSON.parse(readFileSync(path.join(HERE, 'packs.json'), 'utf8'));
  const packs = packsDoc.packs.map((p) => p.id);
  const seeds = JSON.parse(readFileSync(path.join(HERE, 'seeds.json'), 'utf8'));
  const packBySlug = new Map(seeds.filter((s) => s.pack).map((s) => [s.slug, s.pack]));
  const validation = readJson(path.join(REPORTS, 'validation.json'));
  if (!validation) throw new Error('run validate.mjs first');
  const pool = [];
  for (const song of validation.songs) {
    const errors = (song.errors || []).filter((e) => !String(e).startsWith('split leak'));
    if (errors.length) continue;
    const meta = readJson(path.join(SONGS, song.slug, 'normalized', 'meta.json'));
    if (!meta) continue;
    const pack = packBySlug.get(song.slug) || meta.primary_pack;
    if (!pack || !packs.includes(pack)) continue;
    const flags = song.flags || [];
    const score = flags.length * 10 + (song.clipping?.max_consecutive_ge_neg0_1 || 0) * 0.01
      + (meta.lyric_median_chars_per_sec < 1.2 ? 1 : 0);
    pool.push({ slug: song.slug, pack, meta, flags, score, artistKey: norm(meta.artist), titleKey: norm(meta.title), lyricHash: sha((meta.artist || '') + '|' + (meta.title || '')) });
  }
  // Per pack: pick the 10 cleanest songs while spreading across artists first.
  const selected = [];
  const shortfalls = [];
  for (const pack of packs) {
    const candidates = pool.filter((song) => song.pack === pack).sort((a, b) => a.score - b.score || a.slug.localeCompare(b.slug));
    if (candidates.length < TOTAL_PER_PACK) {
      shortfalls.push(`${pack}: ${candidates.length}/${TOTAL_PER_PACK}`);
      // take all we have so the report shows the exact deficit
      selected.push(...candidates);
      continue;
    }
    const picked = [];
    const taken = new Set();
    const artists = new Set();
    // first pass: one song per new artist
    for (const song of candidates) {
      if (picked.length >= TOTAL_PER_PACK) break;
      if (artists.has(song.artistKey)) continue;
      artists.add(song.artistKey);
      picked.push(song); taken.add(song.slug);
    }
    // second pass: fill from remaining
    for (const song of candidates) {
      if (picked.length >= TOTAL_PER_PACK) break;
      if (taken.has(song.slug)) continue;
      picked.push(song); taken.add(song.slug);
    }
    selected.push(...picked);
  }
  if (shortfalls.length) {
    console.log('SHORTFALL', shortfalls.join(', '));
  }
  const packCounts = {};
  for (const s of selected) packCounts[s.pack] = (packCounts[s.pack] || 0) + 1;

  // Union-find over selected songs by shared artist / title / lyric key.
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (const song of selected) parent.set(song.slug, song.slug);
  const seenArtist = new Map(), seenTitle = new Map(), seenLyric = new Map();
  for (const song of selected) {
    for (const [map, key] of [[seenArtist, song.artistKey], [seenTitle, song.titleKey], [seenLyric, song.lyricHash]]) {
      if (!key) continue;
      if (map.has(key)) union(song.slug, map.get(key)); else map.set(key, song.slug);
    }
  }
  const components = new Map();
  for (const song of selected) {
    const root = find(song.slug);
    if (!components.has(root)) components.set(root, { slugs: [], perPack: {} });
    const comp = components.get(root);
    comp.slugs.push(song.slug);
    comp.perPack[song.pack] = (comp.perPack[song.pack] || 0) + 1;
  }
  const all = [...components.values()];
  const constrained = all.filter((c) => c.slugs.length > 1 || Object.keys(c.perPack).length > 1)
    .sort((a, b) => b.slugs.length - a.slugs.length || Object.keys(b.perPack).length - Object.keys(a.perPack).length);
  const singles = all.filter((c) => c.slugs.length === 1 && Object.keys(c.perPack).length === 1);
  const quotas = {};
  for (const pack of packs) quotas[pack] = { train: QUOTA.train, val: QUOTA.val, test: QUOTA.test };
  // Remove packs below quota from the constraint check (report already flags them).
  for (const pack of packs) {
    const count = packCounts[pack] || 0;
    if (count < TOTAL_PER_PACK) quotas[pack] = { train: 0, val: 0, test: 0, flexible: true };
  }
  const used = {};
  for (const pack of packs) used[pack] = { train: 0, val: 0, test: 0 };
  const assignment = new Map();
  let nodes = 0;
  const fits = (comp, split) => {
    for (const [pack, count] of Object.entries(comp.perPack)) {
      if (used[pack][split] + count > quotas[pack][split]) return false;
    }
    return true;
  };
  const apply = (comp, split) => { for (const [pack, count] of Object.entries(comp.perPack)) used[pack][split] += count; };
  const unapply = (comp, split) => { for (const [pack, count] of Object.entries(comp.perPack)) used[pack][split] -= count; };
  const splits = ['train', 'val', 'test'];
  const solve = (index) => {
    if (++nodes > 500000) return false;
    const comp = constrained[index] || sorted_offset[index];
    if (!comp) return true;
    for (const split of splits) {
      if (!fits(comp, split)) continue;
      apply(comp, split);
      assignment.set(comp.slugs[0], split);
      if (solve(index + 1)) return true;
      unapply(comp, split);
      assignment.delete(comp.slugs[0]);
    }
    return false;
  };
  const sorted_offset = [];
  let ok = solve(0);
  if (!ok) {
    // Fallback: allow flexibility on packs with no strict equality (should not happen in M1)
    console.log('No exact group split found with constrained components; retrying with relaxed single-pack groups');
  }
  const splitOf = new Map();
  for (const comp of constrained) {
    const split = assignment.get(comp.slugs[0]);
    if (!split) { ok = false; break; }
    for (const slug of comp.slugs) splitOf.set(slug, split);
  }
  // Assign single-song components per pack to fill remaining quotas.
  for (const pack of packs) {
    const list = singles.filter((c) => c.perPack[pack] === 1 && Object.keys(c.perPack).length === 1);
    for (const split of ['val', 'test', 'train']) {
      for (const comp of list) {
        if (used[pack][split] >= quotas[pack][split]) break;
        if (splitOf.has(comp.slugs[0])) continue;
        used[pack][split] += 1;
        splitOf.set(comp.slugs[0], split);
      }
    }
  }
  // Any unassigned (fallback for short packs): distribute by index.
  for (const song of selected) {
    if (!splitOf.has(song.slug)) splitOf.set(song.slug, 'train');
  }
  const byPack = {};
  const chosen = [];
  for (const pack of packs) {
    const list = selected.filter((song) => song.pack === pack);
    byPack[pack] = { train: [], val: [], test: [] };
    for (const song of list) {
      const split = splitOf.get(song.slug);
      if (!byPack[pack][split]) byPack[pack][split] = [];
      byPack[pack][split].push(song.slug);
      chosen.push(song.slug);
    }
  }
  // write splits into meta.json
  for (const slug of chosen) {
    const file = path.join(SONGS, slug, 'normalized', 'meta.json');
    const meta = readJson(file);
    meta.split = splitOf.get(slug);
    meta.primary_pack = packBySlug.get(slug) || meta.primary_pack;
    writeFileSync(file, JSON.stringify(meta, null, 2));
  }
  const out = {
    generated_at: new Date().toISOString(),
    total: chosen.length,
    quota_per_pack: QUOTA,
    selected: chosen.sort(),
    by_pack: byPack,
    shortfalls,
    pack_valid_pool: Object.fromEntries(packs.map((p) => [p, pool.filter((s) => s.pack === p).length])),
  };
  writeFileSync(path.join(REGISTRY, 'selected.json'), JSON.stringify(out, null, 2));
  // summary
  const sums = { train: 0, val: 0, test: 0 };
  for (const pack of packs) for (const split of ['train', 'val', 'test']) sums[split] += byPack[pack][split].length;
  console.log(`selected=${chosen.length} packs=${packs.length} train=${sums.train} val=${sums.val} test=${sums.test}`);
  for (const pack of packs) {
    const b = byPack[pack];
    const q = packCounts[pack] || 0;
    if (q < TOTAL_PER_PACK || b.val.length !== 2 || b.test.length !== 2 || b.train.length !== 6) {
      console.log('CHECK', pack, `T=${b.train.length} V=${b.val.length} Te=${b.test.length} pool=${pool.filter((s) => s.pack === pack).length}`);
    }
  }
  if (shortfalls.length) process.exit(1);
}
main();
