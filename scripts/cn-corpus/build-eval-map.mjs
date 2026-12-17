#!/usr/bin/env node
// Maps each style pack's selected Val/Test songs to the imported Core Val/Test
// dataset item ids, so held-out evaluation can score exactly those songs.
import { readJson, SONGS } from './lib.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const DATA = 'E:/YuE2Studio/data/training/datasets';
const DS_FILE = path.join(CORPUS, 'reports', 'core-datasets.json');
const DATASETS = existsSync(DS_FILE)
  ? JSON.parse(readFileSync(DS_FILE, 'utf8')).datasets
  : { val: '01a27e8d91d974f68de0e45d60a344a8', test: '01a27e8e2688731ba269004319196e0f' };
const selected = readJson(path.join(CORPUS, 'registry', 'selected.json'));
const out = { generated_at: new Date().toISOString(), datasets: DATASETS, packs: {} };
const key = (title, artist) => `${String(title || '').trim()}|${String(artist || '').trim()}`;
const bySplit = {};
for (const split of ['val', 'test']) {
  const file = path.join(DATA, DATASETS[split], 'dataset.json');
  const dataset = JSON.parse(readFileSync(file, 'utf8'));
  const map = new Map();
  for (const item of dataset.items) map.set(key(item.title, item.artist), item);
  bySplit[split] = map;
  console.log(split, 'dataset', dataset.name, 'items', dataset.items.length);
}
for (const [pack, splits] of Object.entries(selected.by_pack)) {
  out.packs[pack] = { val: [], test: [] };
  for (const split of ['val', 'test']) {
    for (const slug of splits[split] || []) {
      const meta = readJson(path.join(SONGS, slug, 'normalized', 'meta.json'));
      const item = bySplit[split]?.get(key(meta.title, meta.artist));
      if (!item) {
        console.error('MISSING', pack, split, slug, meta.title, meta.artist);
        process.exitCode = 1;
        continue;
      }
      out.packs[pack][split].push({ slug, item_id: item.id, file: item.file, title: item.title, artist: item.artist });
    }
  }
}
writeFileSync(path.join(CORPUS, 'reports', 'core-eval-map.json'), JSON.stringify(out, null, 2));
console.log('packs mapped', Object.keys(out.packs).length);
