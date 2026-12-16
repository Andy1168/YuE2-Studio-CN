#!/usr/bin/env node
// PCM fingerprint (sha256 of first 90s decoded to 16 kHz mono s16le) for every selected
// corpus song, used to check generated audio is not a copy of any training song.
import { readJson, SONGS, CORPUS } from './lib.mjs';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';

const selected = readJson(path.join(CORPUS, 'registry', 'selected.json'));
const byPcmHash = {};
const bySlug = {};
let count = 0;
for (const slug of selected?.selected || []) {
  const wav = path.join(SONGS, slug, 'normalized', 'audio.wav');
  if (!existsSync(wav)) continue;
  try {
    const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', wav, '-t', '90', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 256 * 1024 * 1024 });
    const hash = createHash('sha256').update(buf).digest('hex');
    bySlug[slug] = { hash, bytes: buf.length };
    (byPcmHash[hash] ||= []).push(slug);
    count++;
  } catch (e) { console.log('SKIP', slug, e.message); }
}
writeFileSync(path.join(CORPUS, 'reports', 'corpus-pcm-hashes.json'), JSON.stringify({ generated_at: new Date().toISOString(), songs: count, byPcmHash, bySlug }, null, 2));
console.log('fingerprints', count);
