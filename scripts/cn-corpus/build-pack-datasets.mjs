#!/usr/bin/env node
// Builds one training dataset folder per style pack from the selected Core Train songs:
// packages/packs/<id>/dataset.json + files.json (upload list: filename -> source WAV),
// trigger taken from packs.json so every pack adapter has its own unique trigger.
import { PACKAGES, SONGS, readJson } from './lib.mjs';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const packsDoc = JSON.parse(readFileSync(path.join(HERE, 'packs.json'), 'utf8'));
const selected = readJson(path.join(CORPUS_DIR(), 'registry', 'selected.json'));
function CORPUS_DIR() { return process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus'; }

function main() {
  const root = path.join(PACKAGES, 'packs');
  mkdirSync(root, { recursive: true });
  const summary = [];
  for (const pack of packsDoc.packs) {
    const slugs = selected.by_pack[pack.id]?.train || [];
    if (slugs.length < 6) { console.log('SHORT', pack.id, slugs.length); continue; }
    const dir = path.join(root, pack.id);
    mkdirSync(dir, { recursive: true });
    const items = [];
    const files = [];
    for (const slug of slugs) {
      const meta = readJson(path.join(SONGS, slug, 'normalized', 'meta.json'));
      const lyrics = readFileSync(path.join(SONGS, slug, 'normalized', 'lyrics.txt'), 'utf8').trim();
      const file = `${slug}.wav`;
      const source = path.join(SONGS, slug, 'normalized', 'audio.wav');
      if (!existsSync(source)) throw new Error(`missing audio ${source}`);
      files.push({ file, source });
      items.push({
        id: slug, title: meta.title, artist: meta.artist,
        lyrics_source: meta.source_url || '', style: meta.style, lyrics,
        instrumental: false, file, seconds: meta.duration_sec,
        source: meta.source_url || '', lyrics_state: 'done', style_state: 'done',
      });
    }
    const digest = createHash('sha256').update(pack.id + slugs.join(',')).digest('hex').slice(0, 8);
    const dataset = {
      format: 'music-dataset-v1',
      id: `cn-pack-${pack.id.toLowerCase()}-${digest}`,
      name: `CN-风格包-${pack.id}-${pack.name}`,
      trigger: pack.trigger,
      trigger_chosen: true,
      created_at: String(Math.floor(Date.now() / 1000)),
      items,
    };
    writeFileSync(path.join(dir, 'dataset.json'), JSON.stringify(dataset, null, 2));
    writeFileSync(path.join(dir, 'files.json'), JSON.stringify(files, null, 2));
    summary.push({ pack: pack.id, name: dataset.name, trigger: pack.trigger, items: items.length, dir, slugs });
  }
  writeFileSync(path.join(root, 'manifest.json'), JSON.stringify({ generated_at: new Date().toISOString(), packs: summary }, null, 2));
  console.log('pack datasets', summary.length, 'items per pack 6');
}
main();
