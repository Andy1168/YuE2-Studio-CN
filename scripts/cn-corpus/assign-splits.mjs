#!/usr/bin/env node
// Assigns train/val/test splits after collection: songs by the same artist or album stay
// together, buckets get at least one val/test song when they have enough songs, and the
// overall split ratio follows the pilot target (~70:12:18 -> 50:10:10 at 70 songs).
//   node scripts/cn-corpus/assign-splits.mjs [--train 50 --val 10 --test 10]
import { SONGS, REGISTRY, readJson } from './lib.mjs';
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const args = process.argv.slice(2);
const argNum = (name, def) => (args.includes(name) ? Number(args[args.indexOf(name) + 1]) : def);

function h(text) { return createHash('sha256').update(text).digest('hex'); }
function normKey(text) { return String(text || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, ''); }

function main() {
  const metaFiles = existsSync(SONGS) ? readdirSync(SONGS) : [];
  const songs = [];
  let keep = null;
  if (args.includes('--selected')) {
    const sel = readJson(path.join(REGISTRY, 'selected.json'));
    if (sel?.selected) keep = new Set(sel.selected);
  }
  for (const slug of metaFiles) {
    if (keep && !keep.has(slug)) continue;
    const meta = readJson(path.join(SONGS, slug, 'normalized', 'meta.json'));
    if (meta) songs.push({ slug, meta });
  }
  // union-find groups across artist and album
  const parent = new Map();
  const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (const s of songs) {
    const keys = [`s:${s.slug}`, `a:${normKey(s.meta.artist)}`, `al:${normKey(s.meta.album)}`];
    for (const k of keys) if (!parent.has(k)) parent.set(k, k);
    union(keys[0], keys[1]);
    if (normKey(s.meta.album)) union(keys[0], keys[2]);
  }
  // an artist group is the union of artist and album keys; avoid merging everything via shared album "群星"?
  // Use only artist key for grouping; album ties are already handled by same artist usually.
  const groupMap = new Map();
  for (const s of songs) {
    const artistKey = normKey(s.meta.artist);
    const g = (!artistKey || artistKey === '群星' || artistKey === '合唱') ? s.slug : artistKey;
    if (!groupMap.has(g)) groupMap.set(g, []);
    groupMap.get(g).push(s);
  }
  const groups = [...groupMap.entries()].map(([key, members]) => ({
    key, members,
    bucket: members[0].meta.bucket || 'other',
    hash: h(key),
  }));
  groups.sort((a, b) => (a.hash < b.hash ? -1 : 1));
  // per-bucket assignment: first val, then test, rest train (only buckets with enough songs get both)
  const byBucket = new Map();
  for (const g of groups) {
    const b = g.bucket;
    if (!byBucket.has(b)) byBucket.set(b, []);
    byBucket.get(b).push(g);
  }
  const total = songs.length;
  const wantVal = argNum('--val', Math.round(total * 10 / 70));
  const wantTest = argNum('--test', Math.round(total * 10 / 70));
  for (const [bucket, list] of byBucket) {
    const bucketSongs = list.reduce((n, g) => n + g.members.length, 0);
    let idx = 0;
    for (const g of list) {
      g.split = 'train';
      if (g.members.length > 2) { idx++; continue; }
      if (bucketSongs >= 14 && idx === 0) g.split = 'val';
      else if (bucketSongs >= 14 && idx === 1) g.split = 'test';
      else if (bucketSongs >= 6 && bucketSongs < 14 && idx === 0) g.split = 'val';
      idx++;
    }
  }
  let valCount = () => groups.filter((g) => g.split === 'val').reduce((n, g) => n + g.members.length, 0);
  let testCount = () => groups.filter((g) => g.split === 'test').reduce((n, g) => n + g.members.length, 0);
  // try to reach the global target by moving train groups
  for (const target of ['val', 'test']) {
    const count = target === 'val' ? valCount : testCount;
    const want = target === 'val' ? wantVal : wantTest;
    let guard = 0;
    while (count() < want && guard++ < groups.length) {
      const remaining = want - count();
      let candidates = groups.filter((g) => g.split === 'train' && g.members.length === remaining && g.members.length <= 2);
      if (!candidates.length) candidates = groups.filter((g) => g.split === 'train' && g.members.length <= remaining && g.members.length <= 2);
      if (!candidates.length) break;
      // prefer buckets that do not yet have this split, then smallest group
      candidates.sort((a, b) => {
        const hasA = groups.some((x) => x.bucket === a.bucket && x.split === target) ? 1 : 0;
        const hasB = groups.some((x) => x.bucket === b.bucket && x.split === target) ? 1 : 0;
        return hasA - hasB || a.members.length - b.members.length || (a.hash < b.hash ? -1 : 1);
      });
      candidates[0].split = target;
    }
  }

  const splits = { train: [], val: [], test: [] };
  let changed = 0;
  for (const g of groups) {
    for (const s of g.members) {
      if (s.meta.split !== g.split) changed++;
      s.meta.split = g.split;
      writeFileSync(path.join(SONGS, s.slug, 'normalized', 'meta.json'), JSON.stringify(s.meta, null, 2));
      splits[g.split].push(s.slug);
    }
  }
  mkdirSync(REGISTRY, { recursive: true });
  writeFileSync(path.join(REGISTRY, 'splits.json'), JSON.stringify(splits, null, 2));
  const bucketCounts = {};
  for (const g of groups) for (const s of g.members) {
    bucketCounts[g.bucket] ||= { train: 0, val: 0, test: 0 };
    bucketCounts[g.bucket][g.split]++;
  }
  console.log('groups', groups.length, 'songs', total, 'changed', changed);
  console.log('splits train/val/test =', splits.train.length, splits.val.length, splits.test.length);
  console.log('by bucket', JSON.stringify(bucketCounts));
  console.log('val', JSON.stringify(splits.val));
  console.log('test', JSON.stringify(splits.test));
}
main();
