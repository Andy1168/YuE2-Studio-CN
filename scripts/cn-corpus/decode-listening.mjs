#!/usr/bin/env node
// Decodes a hidden A/B blind-listening package: joins listening-ratings.csv with
// key.json (hidden_A/hidden_B) and writes a summary JSON (preference counts,
// dimension means, opera/non-opera split, per-pair rows with notes).
// Usage:
//   node scripts/cn-corpus/decode-listening.mjs --dir reports/listening-pack-33 --out reports/listening-pack-33-summary.json
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const dir = path.resolve(CORPUS, arg('--dir', 'reports/listening-pack-33'));
const out = path.resolve(CORPUS, arg('--out', 'reports/listening-summary.json'));
const key = JSON.parse(readFileSync(path.join(dir, 'key.json'), 'utf8'));
const keyById = new Map(key.pairs.map((p) => [String(p.pair_id).padStart(2, '0'), p]));

// Packs whose operatic/xiqu singing style was not achieved (user blind verdict 2026-12-18).
const OPERA_PACKS = new Set(['B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10']);
const DIMS = {
  pronunciation: '咬字清晰度(1-5)',
  vocal_style: '风格贴合(1-5)',
  musicality: '音乐性(1-5)',
  overall: '整体(1-5)',
};

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
    else if (c !== '\r') field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

const table = parseCsv(readFileSync(path.join(dir, 'listening-ratings.csv'), 'utf8'));
const header = table[0].map((h) => h.trim());
const records = table.slice(1).map((cells) => Object.fromEntries(header.map((h, i) => [h, (cells[i] ?? '').trim()])));

const mean = (xs) => (xs.length ? Number((xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2)) : null);
const rows = [];
for (const rec of records) {
  const pairId = (rec['pair_id'] || '').trim().padStart(2, '0');
  const k = keyById.get(pairId);
  if (!k) throw new Error(`unknown pair_id ${pairId} in ${dir}`);
  const rawPref = (rec['偏好(A/B/平)'] || '').trim();
  const choice = rawPref === 'A' ? k.hidden_A : rawPref === 'B' ? k.hidden_B : rawPref === '平' ? 'tie' : 'missing';
  const ratings = {};
  for (const [field, col] of Object.entries(DIMS)) {
    const v = rec[col];
    ratings[field] = Number.isFinite(Number(v)) && v !== '' ? Number(v) : null;
  }
  rows.push({
    pair_id: pairId,
    prompt_id: k.prompt_id,
    category: k.category,
    hidden_A: k.hidden_A,
    hidden_B: k.hidden_B,
    preference: rawPref || 'missing',
    preferred: choice,
    ratings,
    note: rec['备注'] || '',
  });
}

function agg(list) {
  const counts = { adapted: 0, base: 0, tie: 0, missing: 0 };
  for (const r of list) counts[r.preferred]++;
  const means = {};
  for (const field of Object.keys(DIMS)) means[field] = mean(list.map((r) => r.ratings[field]).filter((v) => v != null));
  const notes = list.filter((r) => r.note).map((r) => `${r.prompt_id}: ${r.note}`);
  return { pairs: list.length, preference_prefers: counts, score_mean_all_pairs: means, notes };
}
const nonOpera = rows.filter((r) => !OPERA_PACKS.has(r.prompt_id));
const opera = rows.filter((r) => OPERA_PACKS.has(r.prompt_id));
const summary = {
  decoded_at: new Date().toISOString(),
  package: path.relative(CORPUS, dir).replace(/\\/g, '/'),
  pairs: rows.length,
  rated: rows.filter((r) => r.preferred !== 'missing').length,
  ...agg(rows),
  non_opera: agg(nonOpera),
  opera: agg(opera),
  opera_packs: [...OPERA_PACKS].filter((id) => rows.some((r) => r.prompt_id === id)),
  rows,
};
writeFileSync(out, JSON.stringify(summary, null, 2));
console.log(path.relative(CORPUS, out), 'pairs', summary.pairs, 'rated', summary.rated, JSON.stringify(summary.preference_prefers),
  'non-opera', JSON.stringify(summary.non_opera.preference_prefers), 'opera_style_fit_mean', summary.opera.score_mean_all_pairs.vocal_style);
