#!/usr/bin/env node
// Turns each collected song into normalized/audio.wav (48 kHz / 24-bit / stereo), normalized/lyrics.txt
// (sectioned lyric text) and normalized/meta.json (metadata + English style string + estimated BPM).
//   node scripts/cn-corpus/normalize.mjs [--slugs a,b] [--force]
import {
  CORPUS, SONGS, NETEASE_HEADERS, readJson, wavInfo, buildLyrics, cjkChars, traditionalRatio, sleep,
} from './lib.mjs';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import path from 'node:path';

const SEEDS_FILE = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'seeds.json');
const args = process.argv.slice(2);
const only = args.includes('--slugs') ? args[args.indexOf('--slugs') + 1].split(',') : null;
const force = args.includes('--force');
const shardArg = args.includes('--shard') ? args[args.indexOf('--shard') + 1].split('/').map(Number) : null;

function estimateBpm(file) {
  const res = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', '11025', '-f', 's16le', '-'], { maxBuffer: 512 * 1024 * 1024 });
  if (res.status !== 0 || !res.stdout?.length) return null;
  const pcm = new Int16Array(res.stdout.buffer, res.stdout.byteOffset, Math.floor(res.stdout.length / 2));
  const frame = 256;
  const frames = Math.floor(pcm.length / frame);
  const env = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let j = 0; j < frame; j++) { const v = pcm[i * frame + j] / 32768; sum += v * v; }
    env[i] = Math.sqrt(sum / frame);
  }
  const onset = new Float32Array(frames);
  for (let i = 1; i < frames; i++) onset[i] = Math.max(0, env[i] - env[i - 1]);
  // remove mean
  let mean = 0; for (let i = 0; i < frames; i++) mean += onset[i]; mean /= frames || 1;
  for (let i = 0; i < frames; i++) onset[i] -= mean;
  const fps = 11025 / frame;
  let best = { bpm: 0, score: -Infinity };
  for (let bpm = 60; bpm <= 180; bpm += 0.5) {
    const lag = (60 * fps) / bpm;
    const lo = Math.floor(lag);
    const acc = [];
    for (let i = 0; i + lo + 1 < frames; i++) acc.push(onset[i] * onset[i + lo]);
    let sum = 0, normA = 0, normB = 0;
    for (let i = 0; i + lo + 1 < frames; i++) { sum += onset[i] * onset[i + lo]; normA += onset[i] ** 2; normB += onset[i + lo] ** 2; }
    const corr = (normA > 0 && normB > 0) ? sum / Math.sqrt(normA * normB) : 0;
    // mild prior favouring 65-135 BPM; double/half-tempo peaks above 135 or below 65 are down-weighted
    const prior = bpm >= 65 && bpm <= 135 ? 1 : (bpm >= 50 ? 0.78 : 0.9);
    const score = corr * prior;
    if (score > best.score) best = { bpm, score };
  }
  return best.bpm ? Math.round(best.bpm) : null;
}

function styleString(seed, meta) {
  const lang = meta.language_tag;
  const genre = seed.genre_phrase || String(meta.primary_genre || 'pop').toLowerCase();
  const vocalMap = {
    male: 'male vocal', female: 'female vocal', duet: 'male and female duet',
    choir: 'choir vocals', child: 'child vocal', group: 'group vocal', opera: 'opera-style vocal delivery',
  };
  const vocal = seed.vocal_detail || vocalMap[meta.vocal] || 'vocal';
  const instruments = (meta.instruments || []).length ? meta.instruments.join(' and ') : 'acoustic instruments';
  const mood = (meta.mood || []).length ? meta.mood.join(', ') : 'expressive';
  return `${lang}, ${genre}, ${vocal}, ${instruments}, ${mood}, ${meta.bpm} BPM`;
}

function pickSplit(seed, index) {
  if (seed.split) return seed.split;
  return ['train', 'train', 'train', 'train', 'val', 'train', 'test'][index % 7];
}

function normalizeOne(seed, seedIndex) {
  const dir = path.join(SONGS, seed.slug);
  const src = path.join(dir, 'source');
  const out = path.join(dir, 'normalized');
  const evidence = readJson(path.join(dir, 'evidence', 'evidence.json'));
  if (!evidence || evidence.status !== 'collected') return { error: 'no collected evidence' };
  if (!force && existsSync(path.join(out, 'meta.json')) && existsSync(path.join(out, 'audio.wav'))) return { skipped: true };
  mkdirSync(out, { recursive: true });

  const prevMeta = readJson(path.join(out, 'meta.json'));
  const audioSrc = path.join(src, evidence.audio.file);
  const wavOut = path.join(out, 'audio.wav');
  const conv = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', audioSrc, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s24le', wavOut], { encoding: 'utf8' });
  if (conv.status !== 0) return { error: `ffmpeg convert failed: ${conv.stderr.slice(0, 200)}` };
  const info = wavInfo(wavOut);

  const lrcText = readFileSync(path.join(src, 'lyrics.lrc'), 'utf8');
  const lyrics = buildLyrics(lrcText);
  writeFileSync(path.join(out, 'lyrics.txt'), lyrics.text || '');
  const bpm = seed.bpm || estimateBpm(wavOut);
  const year = evidence.song?.release_year ?? null;
  const eraBucket = year ? (year < 1980 ? '<=1979' : year < 2000 ? '1980-1999' : year <= 2021 ? '2000-2021' : '>2021') : 'unknown';
  const meta = {
    id: seed.id,
    slug: seed.slug,
    title: evidence.song?.title || seed.title,
    artist: (evidence.song?.artists || [seed.expected_artist]).join(' / '),
    album: evidence.song?.album || '',
    release_year: year,
    era_bucket: seed.era || eraBucket,
    language_tag: seed.language_tag || 'Mandarin',
    dialect: seed.dialect || '',
    script: traditionalRatio(lyrics.text) >= 0.25 ? 'traditional' : 'simplified',
    primary_genre: seed.primary_genre || '',
    secondary_genres: seed.secondary_genres || [],
    vocal: seed.vocal || 'unknown',
    instruments: seed.instruments || [],
    bpm: bpm || 80,
    bpm_method: seed.bpm ? 'seed' : 'energy-autocorrelation-estimate',
    mood: seed.mood || [],
    structure: seed.structure || '',
    duration_sec: Math.round(info.duration * 100) / 100,
    vocal_start_sec: lyrics.vocal_start_sec ?? null,
    lyric_lines: lyrics.line_count,
    section_tags: lyrics.section_tags,
    source_url: evidence.urls?.song_page || '',
    license_note: evidence.license_note || '',
    non_ai_evidence: evidence.non_ai_evidence || {},
    audio_sha256: evidence.audio.sha256,
    split: prevMeta?.split || pickSplit(seed, seedIndex),
    quality_flags: [...(lyrics.warnings || [])],
    notes: seed.notes || '',
    bucket: seed.bucket || '',
    lyric_median_chars_per_sec: lyrics.median_chars_per_sec,
    netease_id: evidence.song?.id || null,
    style: '',
  };
  meta.style = styleString(seed, meta);
  writeFileSync(path.join(out, 'meta.json'), JSON.stringify(meta, null, 2));

  const asciiOk = /^[\x20-\x7E]+$/.test(meta.style);
  if (!asciiOk) meta.quality_flags.push('style_has_non_ascii');
  return {
    meta,
    summary: `${seed.slug} | ${info.duration.toFixed(1)}s | ${info.sample_rate}Hz/${info.bits_per_sample}bit/${info.channels}ch | bpm ${meta.bpm} | lines ${lyrics.line_count} | tags ${lyrics.section_tags.join(',')} | vocal_start ${meta.vocal_start_sec} | ${meta.style}`,
  };
}

function main() {
  const seeds = JSON.parse(readFileSync(SEEDS_FILE, 'utf8'));
  let ok = 0, failed = 0, skipped = 0;
  seeds.forEach((seed, index) => {
    if (only && !only.includes(seed.slug) && !only.includes(seed.id)) return;
    if (shardArg && index % shardArg[1] !== shardArg[0]) return;
    const r = normalizeOne(seed, index);
    if (r.skipped) { skipped++; return; }
    if (r.error) { failed++; console.log('FAIL', seed.slug, r.error); return; }
    ok++;
    console.log('OK  ', r.summary);
  });
  console.log(`normalize done: ok=${ok} failed=${failed} skipped=${skipped}`);
}
main();
