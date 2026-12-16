#!/usr/bin/env node
// Picks the pilot subset from the validated pool so it matches the bucket quotas and
// total count (default 70), writes registry/selected.json. Split assignment and packing
// then run on the selected songs only (pass --selected to validate.mjs / assign-splits.mjs).
//   node scripts/cn-corpus/select.mjs [--total 70] [--quota scripts/cn-corpus/pilot-quota.json]
import { CORPUS, SONGS, REGISTRY, REPORTS, readJson } from './lib.mjs';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const argVal = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const total = Number(argVal('--total', 70));
const quotaFile = argVal('--quota', path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'pilot-quota.json'));

function main() {
  const quota = JSON.parse(readFileSync(quotaFile, 'utf8'));
  const validation = readJson(path.join(REPORTS, 'validation.json'));
  if (!validation) throw new Error('run validate.mjs first');
  const seeds = JSON.parse(readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'seeds.json'), 'utf8'));
  const seedBySlug = new Map(seeds.map((s) => [s.slug, s]));
  const valid = validation.songs.filter((s) => s.errors.length === 0);
  // clean songs first (no flags), then any flagged
  const rank = (s) => (s.flags.length === 0 ? 0 : 1);
  const byBucket = new Map();
  for (const s of valid) {
    const seed = seedBySlug.get(s.slug);
    const bucket = seed?.quota_bucket || 'other';
    if (!byBucket.has(bucket)) byBucket.set(bucket, []);
    byBucket.get(bucket).push({ ...s, seed });
  }
  const selected = [];
  const details = {};
  for (const [bucket, target] of Object.entries(quota)) {
    const list = (byBucket.get(bucket) || []).filter((x) => !x.seed?.drop).sort((a, b) => rank(a) - rank(b) || String(a.slug).localeCompare(String(b.slug)));
    const picked = list.slice(0, target);
    details[bucket] = { target, available: list.length, picked: picked.map((p) => p.slug) };
    selected.push(...picked);
  }
  // trim or pad to total from buckets with extras (never below bucket hard min if it can be avoided)
  let chosen = selected.slice();
  if (chosen.length > total) {
    const ranked = [...chosen].sort((a, b) => (b.flags.length - a.flags.length) || String(b.slug).localeCompare(String(a.slug)));
    const drop = new Set();
    for (const s of ranked) {
      if (chosen.length - drop.size <= total) break;
      const bucket = s.seed?.quota_bucket;
      if ((quota[bucket] || 0) <= 1) continue;
      drop.add(s.slug);
    }
    chosen = chosen.filter((s) => !drop.has(s.slug));
  } else if (chosen.length < total) {
    const rest = valid.filter((s) => !chosen.some((c) => c.slug === s.slug)).sort((a, b) => rank(a) - rank(b));
    chosen.push(...rest.slice(0, total - chosen.length));
  }
  const finalByBucket = {};
  for (const s of chosen) { const b = s.seed?.quota_bucket || 'other'; (finalByBucket[b] ||= []).push(s.slug); }
  const out = {
    generated_at: new Date().toISOString(),
    total: chosen.length,
    quota_targets: quota,
    selected: chosen.map((s) => s.slug).sort(),
    by_bucket: finalByBucket,
    details,
  };
  mkdirSync(REGISTRY, { recursive: true });
  writeFileSync(path.join(REGISTRY, 'selected.json'), JSON.stringify(out, null, 2));
  console.log('selected', chosen.length, 'of valid', valid.length);
  for (const [b, slugs] of Object.entries(finalByBucket)) console.log(String(b).padEnd(6), slugs.length, '(target', quota[b] || 0, ')', slugs.join(', '));
  const missing = Object.entries(details).filter(([, d]) => d.available < d.target).map(([b, d]) => `${b}:${d.available}/${d.target}`);
  if (missing.length) console.log('SHORTFALL', missing.join(', '));
}
main();
