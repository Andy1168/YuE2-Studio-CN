#!/usr/bin/env node
// Imports one staged pack dataset (dataset.json + files.json) into the running music-server
// and records the server-assigned dataset id after checking name/trigger/item count.
//   node scripts/cn-corpus/import-dataset.mjs --dir packages/packs-m2/A1 --pack A1 --expect-suffix M2
//   node scripts/cn-corpus/import-dataset.mjs --dir packages/CN-语料-CoreM2-Train --out reports/core-m2-train.json
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const args = process.argv.slice(2);
const argVal = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const API = process.env.MUSIC_PRO_API || 'http://127.0.0.1:8791';
const dir = argVal('--dir');
const packId = argVal('--pack', '');
const expectSuffix = argVal('--expect-suffix', '');
const outFile = argVal('--out', '');
if (!dir) { console.error('usage: --dir <dataset dir> [--pack A1] [--expect-suffix M2] [--out file]'); process.exit(2); }

const manifestPath = path.join(dir, 'dataset.json');
const filesPath = path.join(dir, 'files.json');
if (!existsSync(manifestPath)) throw new Error(`missing ${manifestPath}`);
const dataset = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (dataset.format !== 'music-dataset-v1') throw new Error(`bad format ${dataset.format}`);
if (!Array.isArray(dataset.items) || !dataset.items.length) throw new Error('dataset has no items');
if (dataset.items.length !== new Set(dataset.items.map((x) => x.id)).size) throw new Error('duplicate item ids');
for (const item of dataset.items) {
  if (!item.id || !item.file || !item.lyrics || !item.style) throw new Error(`incomplete item ${JSON.stringify(item).slice(0, 120)}`);
}
if (expectSuffix && !dataset.name.endsWith(`-${expectSuffix}`)) throw new Error(`dataset name ${dataset.name} does not end with -${expectSuffix}`);
if (packId) {
  const packsDoc = JSON.parse(readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'packs.json'), 'utf8'));
  const pack = packsDoc.packs.find((p) => p.id === packId);
  if (!pack) throw new Error(`unknown pack ${packId}`);
  if (dataset.trigger !== pack.trigger) throw new Error(`trigger ${dataset.trigger} != packs.json ${pack.trigger}`);
}
// Upload list: prefer files.json (staged sources); else audio files beside dataset.json.
let uploads = [];
if (existsSync(filesPath)) {
  uploads = JSON.parse(readFileSync(filesPath, 'utf8'));
} else {
  uploads = dataset.items.map((it) => ({ file: it.file, source: path.join(dir, it.file) }));
  uploads.unshift({ file: 'dataset.json', source: manifestPath });
}
const manifestUpload = uploads.find((u) => u.file === 'dataset.json');
if (manifestUpload) {
  // dataset.json is uploaded from the parsed manifest path (files.json never lists itself)
}
const uploadList = uploads.filter((u) => u.file !== 'dataset.json');
const wantFiles = new Set(dataset.items.map((it) => it.file));
for (const u of uploadList) {
  if (!wantFiles.has(u.file)) throw new Error(`files.json has extra file ${u.file}`);
  if (!existsSync(u.source)) throw new Error(`missing source ${u.source}`);
}
for (const f of wantFiles) if (!uploadList.some((u) => u.file === f)) throw new Error(`missing upload entry for ${f}`);

const curlArgs = ['--noproxy', '*', '-sS', '-m', '1800', '-X', 'POST', `${API}/v1/training/datasets/import`,
  '-F', `files=@${manifestPath};filename=dataset.json`];
for (const u of uploadList) curlArgs.push('-F', `files=@${u.source};filename=${u.file}`);
const res = spawnSync('curl', curlArgs, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (res.status !== 0) throw new Error(`curl failed (${res.status}): ${(res.stderr || '').slice(0, 400)}`);
let imported;
try { imported = JSON.parse(res.stdout); } catch { throw new Error(`import response not JSON: ${res.stdout.slice(0, 300)}`); }
if (!imported || !imported.id) throw new Error(`import response has no id: ${res.stdout.slice(0, 400)}`);
if (imported.name !== dataset.name) throw new Error(`imported name mismatch: ${imported.name} != ${dataset.name}`);
if (Number(imported.items?.length) !== dataset.items.length) throw new Error(`imported items ${imported.items?.length} != ${dataset.items.length}`);
if (imported.trigger !== dataset.trigger) throw new Error(`imported trigger ${imported.trigger} != ${dataset.trigger}`);

const record = {
  imported_at: new Date().toISOString(),
  pack: packId || null,
  id: imported.id,
  name: imported.name,
  trigger: imported.trigger,
  trigger_chosen: imported.trigger_chosen,
  items: imported.items.length,
  staged_id: dataset.id,
  item_ids: imported.items.map((it) => ({ id: it.id, title: it.title, artist: it.artist })),
};
if (outFile) {
  const abs = path.isAbsolute(outFile) ? outFile : path.join(process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus', 'reports', outFile);
  mkdirSync(path.dirname(abs), { recursive: true });
  writeFileSync(abs, JSON.stringify(record, null, 2));
}
console.log(`IMPORT OK ${record.pack || ''} id=${record.id} name=${record.name} items=${record.items} trigger=${record.trigger}`);
