#!/usr/bin/env node
// Slices the general adapter's held-out readings by language and by style pack.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const map = JSON.parse(readFileSync(path.join(CORPUS, 'reports', 'core-eval-map.json'), 'utf8'));
const byItem = new Map();
for (const [pack, splits] of Object.entries(map.packs)) {
  for (const entry of splits.val) byItem.set(entry.item_id, { pack, slug: entry.slug });
  for (const entry of splits.test) byItem.set(entry.item_id, { pack, slug: entry.slug });
}
const metaOf = (slug) => JSON.parse(readFileSync(path.join(CORPUS, 'songs', slug, 'normalized', 'meta.json'), 'utf8'));
const summarize = (items) => {
  const base = items.reduce((s, x) => s + x.ar_ce_base, 0) / items.length;
  const adapted = items.reduce((s, x) => s + x.ar_ce_adapted, 0) / items.length;
  const nb = items.reduce((s, x) => s + x.nar_mse_base, 0) / items.length;
  const na = items.reduce((s, x) => s + x.nar_mse_adapted, 0) / items.length;
  return { items: items.length, ar_ce_base: +base.toFixed(6), ar_ce_adapted: +adapted.toFixed(6), ar_ce_delta_pct: +(((adapted - base) / base) * 100).toFixed(3), nar_mse_base: +nb.toFixed(6), nar_mse_adapted: +na.toFixed(6), nar_mse_delta_pct: +(((na - nb) / nb) * 100).toFixed(3) };
};
const out = { generated_at: new Date().toISOString(), splits: {} };
for (const split of ['val', 'test']) {
  const file = path.join(CORPUS, 'reports', 'runs', `general-v1-eval-${split}.json`);
  if (!existsSync(file)) continue;
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const rows = [];
  for (const item of data.items || []) {
    const baseId = String(item.id).replace(/\.wav$/, '');
    const info = byItem.get(baseId);
    if (!info) continue;
    const meta = metaOf(info.slug);
    rows.push({ ...item, baseId, pack: info.pack, slug: info.slug, language_tag: meta.language_tag, primary_genre: meta.primary_genre, era: meta.era_bucket });
  }
  const group = (key) => {
    const groups = {};
    for (const row of rows) (groups[row[key]] ||= []).push(row);
    return Object.fromEntries(Object.entries(groups).map(([k, list]) => [k, summarize(list)]).sort((a, b) => a[0].localeCompare(b[0])));
  };
  out.splits[split] = { items: rows.length, overall: summarize(rows), by_language: group('language_tag'), by_pack: group('pack') };
}
writeFileSync(path.join(CORPUS, 'reports', 'general-slices.json'), JSON.stringify(out, null, 2));
for (const [split, data] of Object.entries(out.splits)) {
  console.log(`== ${split} items=${data.items} overall ar_ce ${data.overall.ar_ce_base} -> ${data.overall.ar_ce_adapted} (${data.overall.ar_ce_delta_pct}%) nar ${data.overall.nar_mse_delta_pct}%`);
  for (const [k, v] of Object.entries(data.by_language)) console.log(`  lang ${k}: n=${v.items} ar_ce ${v.ar_ce_delta_pct}% nar ${v.nar_mse_delta_pct}%`);
  const worst = Object.entries(data.by_pack).sort((a, b) => b[1].ar_ce_delta_pct - a[1].ar_ce_delta_pct).slice(0, 3);
  console.log('  worst packs:', worst.map(([k, v]) => `${k}:${v.ar_ce_delta_pct}%`).join(', '));
}
