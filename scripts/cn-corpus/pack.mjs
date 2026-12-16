#!/usr/bin/env node
// Packs validated songs into music-dataset-v1 folders per split (dataset.json + wavs beside it),
// under packages/<prefix>-<Split>/ ready for POST /v1/training/datasets/import.
//   node scripts/cn-corpus/pack.mjs [--prefix CN-语料-试跑] [--splits train,val,test]
import { CORPUS, SONGS, REGISTRY, PACKAGES, readJson } from './lib.mjs';
import { readFileSync, existsSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const args = process.argv.slice(2);
const prefix = args.includes('--prefix') ? args[args.indexOf('--prefix') + 1] : 'CN-语料-试跑';
const wantSplits = args.includes('--splits') ? args[args.indexOf('--splits') + 1].split(',') : ['train', 'val', 'test'];
const splitName = { train: 'Train', val: 'Val', test: 'Test' };

function main() {
  const corpus = readFileSync(path.join(REGISTRY, 'corpus.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const manifest = [];
  for (const split of wantSplits) {
    const rows = corpus.filter((r) => r.split === split);
    if (!rows.length) { console.log('PACK', split, 'empty — skipped'); continue; }
    const name = `${prefix}-${splitName[split]}`;
    const dir = path.join(PACKAGES, name);
    mkdirSync(path.join(dir, 'audio'), { recursive: true });
    const items = [];
    for (const row of rows) {
      const meta = readJson(path.join(SONGS, row.slug, 'normalized', 'meta.json'));
      const lyrics = readFileSync(path.join(SONGS, row.slug, 'normalized', 'lyrics.txt'), 'utf8').trim();
      const file = `${row.slug}.wav`;
      copyFileSync(path.join(SONGS, row.slug, 'normalized', 'audio.wav'), path.join(dir, file));
      items.push({
        id: row.slug,
        title: meta.title,
        artist: meta.artist,
        lyrics_source: meta.source_url || '',
        style: meta.style,
        lyrics,
        instrumental: false,
        file,
        seconds: meta.duration_sec,
        source: meta.source_url || '',
        lyrics_state: 'done',
        style_state: 'done',
      });
    }
    const digest = createHash('sha256').update(name + rows.map((r) => r.audio_sha256).join(',')).digest('hex').slice(0, 8);
    const dataset = {
      format: 'music-dataset-v1',
      id: `cn-${split}-${digest}`,
      name,
      trigger: `loracn${digest.slice(0, 4)}`,
      trigger_chosen: false,
      created_at: String(Math.floor(Date.now() / 1000)),
      items,
    };
    writeFileSync(path.join(dir, 'dataset.json'), JSON.stringify(dataset, null, 2));
    manifest.push({ split, name, dir, items: items.length, trigger: dataset.trigger });
    console.log('PACK', split, '->', dir, items.length, 'songs', 'trigger', dataset.trigger);
  }
  writeFileSync(path.join(PACKAGES, 'manifest.json'), JSON.stringify({ prefix, generated_at: new Date().toISOString(), packages: manifest }, null, 2));
}
main();
