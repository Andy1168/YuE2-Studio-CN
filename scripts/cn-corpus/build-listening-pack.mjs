#!/usr/bin/env node
// Builds the hidden A/B blind listening package from two generation-eval runs
// (base vs adapted): copies each pair's audio under numeric file names, shuffles the
// A/B mapping with a fixed seed, writes the key, a blank rating CSV and a local HTML player.
// Usage: node scripts/cn-corpus/build-listening-pack.mjs --base reports/gen-eval/base --adapted reports/gen-eval/general --out reports/listening-general --seed 42
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const baseDir = path.resolve(CORPUS, arg('--base', 'reports/gen-eval/base'));
const adaptedDir = path.resolve(CORPUS, arg('--adapted', 'reports/gen-eval/general'));
const outDir = path.resolve(CORPUS, arg('--out', 'reports/listening-general'));
const seed = Number(arg('--seed', '42'));
mkdirSync(outDir, { recursive: true });

const load = (dir) => {
  const file = path.join(dir, 'gen.jsonl');
  if (!existsSync(file)) return new Map();
  const map = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r.song?.audio_path) map.set(r.id, r); } catch (_) {}
  }
  return map;
};
const base = load(baseDir);
const adapted = load(adaptedDir);
const ids = [...base.keys()].filter((id) => adapted.has(id));
if (!ids.length) { console.error('no paired generations found'); process.exit(1); }
let state = seed >>> 0;
const rnd = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 0x100000000; };
const key = []; const csv = ['pair_id,prompt_id,category,hidden_A,hidden_B,file_a,file_b'];
const ratings = ['pair_id,咬字清晰度(1-5),风格贴合(1-5),音乐性(1-5),整体(1-5),偏好(A/B/平),备注'];
const htmlAudios = [];
ids.forEach((id, index) => {
  const pairId = String(index + 1).padStart(2, '0');
  const aIsBase = rnd() < 0.5;
  const a = aIsBase ? base.get(id) : adapted.get(id);
  const b = aIsBase ? adapted.get(id) : base.get(id);
  const extA = path.extname(a.song.audio_path) || '.flac';
  const extB = path.extname(b.song.audio_path) || '.flac';
  const fileA = `pair-${pairId}-A${extA}`;
  const fileB = `pair-${pairId}-B${extB}`;
  if (!existsSync(a.song.audio_path) || !existsSync(b.song.audio_path)) { console.error('missing audio for', id, a.song.audio_path, b.song.audio_path); return; }
  copyFileSync(a.song.audio_path, path.join(outDir, fileA));
  copyFileSync(b.song.audio_path, path.join(outDir, fileB));
  key.push({ pair_id: pairId, prompt_id: id, category: a.category, hidden_A: aIsBase ? 'base' : 'adapted', hidden_B: aIsBase ? 'adapted' : 'base', file_a: fileA, file_b: fileB, base_duration: base.get(id).song.duration_seconds, adapted_duration: adapted.get(id).song.duration_seconds });
  csv.push([pairId, id, a.category, aIsBase ? 'base' : 'adapted', aIsBase ? 'adapted' : 'base', fileA, fileB].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
  ratings.push(`"${pairId}","","","","","",""`);
  htmlAudios.push(`<section><h3>Pair ${pairId} <small>${a.category}</small></h3><label>A <audio controls preload="metadata" src="${fileA}"></audio></label><label>B <audio controls preload="metadata" src="${fileB}"></audio></label></section>`);
});
writeFileSync(path.join(outDir, 'key.json'), JSON.stringify({ seed, pairs: key }, null, 2));
writeFileSync(path.join(outDir, 'listening-pack.csv'), csv.join('\n') + '\n');
writeFileSync(path.join(outDir, 'listening-ratings.csv'), ratings.join('\n') + '\n');
writeFileSync(path.join(outDir, 'listen.html'), `<!doctype html><meta charset="utf-8"><title>盲听 A/B</title><style>body{font-family:system-ui;background:#0e0f12;color:#e6e6e6;max-width:820px;margin:24px auto;padding:0 16px}section{border:1px solid #2a2f38;border-radius:10px;padding:10px 14px;margin:12px 0;background:#16181d}label{display:block;margin:6px 0}audio{width:100%}small{color:#9aa0a6;font-weight:400}</style><h1>盲听评分包（隐藏 A/B）</h1><p>身份映射写在 key.json（评分时勿看）；请填 listening-ratings.csv：咬字/风格贴合/音乐性/整体 1-5、偏好 A/B/平、备注。</p>${htmlAudios.join('\n')}`);
console.log('pairs', key.length, '->', outDir);
