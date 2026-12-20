#!/usr/bin/env node
// Retires style-pack adapters that user blind listening judged unsupported by
// the base model (2026-12-18 opera B2–B10; 2026-12-20 dialect A5/A6): the packs'
// corpus, training runs, checkpoints and reports stay archived (not deleted);
// only the installed adapters are removed from /v1/adapters so they are no
// longer offered as supported styles. Re-install later via
//   POST /v1/training/runs/{run_id}/checkpoints/{checkpoint_step}/install {name}
// Usage: node scripts/cn-corpus/retire-adapters.mjs [--dry]
//        [--packs A5,A6] [--out adapter-retire-dialect.json] [--reason "..."]
// Defaults reproduce the 2026-12-18 opera retirement (B2–B10).
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const arg = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : def;
};
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const API = process.env.MUSIC_API || 'http://127.0.0.1:8791';
const OPERA_REASON = '用户 2026-12-18 33 风格盲听：戏曲/曲艺 9 包风格贴合 1-3（黄梅戏/评剧 3，其余 1-2），备注「都是在用普通话演绎，与戏无关」；基座与 6 首 LoRA 都不能产出戏曲唱腔。撤下可用风格目录，语料/权重/评测归档保留。';
const PACKS = arg('--packs', 'B2,B3,B4,B5,B6,B7,B8,B9,B10').split(',').map((s) => s.trim()).filter(Boolean);
const OUT = arg('--out', 'adapter-retire-opera.json');
const REASON = arg('--reason', OPERA_REASON);
const packResults = JSON.parse(readFileSync(path.join(CORPUS, 'reports', 'pack-results.json'), 'utf8')).packs;

async function api(method, pathname) {
  // /v1/adapters 全量重扫在本机可耗时 ~80s，超时给足
  const res = await fetch(API + pathname, { method, signal: AbortSignal.timeout(180000) });
  const text = await res.text().catch(() => '');
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) {}
  return { status: res.status, json, text: text.slice(0, 300) };
}
const cnInstalled = async () => ((await api('GET', '/v1/adapters')).json?.installed || []).filter((a) => /^cn-/.test(a.id));

const before = await cnInstalled();
const beforeCount = before.length;
const targets = PACKS.map((pack) => {
  const r = packResults[pack];
  return {
    pack, name: r?.name, run_id: r?.run_id, checkpoint_step: r?.checkpoint_step,
    installed_id: r?.installed?.id, adapter_name: r?.installed?.name, trigger: r?.installed?.trigger,
    present_before: before.some((a) => a.id === r?.installed?.id),
  };
});
if (targets.some((t) => !t.installed_id)) throw new Error('pack-results.json is missing an installed adapter id for a retired pack');

const deletes = [];
if (!dry) {
  for (const t of targets) {
    if (!t.present_before) { deletes.push({ pack: t.pack, id: t.installed_id, status: 'already_absent' }); continue; }
    const r = await api('DELETE', `/v1/adapters/${encodeURIComponent(t.installed_id)}`);
    deletes.push({ pack: t.pack, id: t.installed_id, status: r.status, body: r.status >= 400 ? r.text : undefined });
  }
}
const after = await cnInstalled();
const remainingPacks = [...new Set(after.map((a) => (a.name.match(/CN-风格适配器-([A-Z0-9]+)-/) || [])[1]).filter(Boolean))];
const evidence = {
  retired_at: new Date().toISOString(),
  reason: REASON,
  dry_run: dry,
  api: API,
  cn_adapters_before: beforeCount,
  targets,
  deletes,
  cn_adapters_after: after.length,
  remaining_pack_ids: remainingPacks.sort(),
  retired_still_present: targets.filter((t) => after.some((a) => a.id === t.installed_id)).map((t) => t.pack),
  general_present_after: after.some((a) => a.name === 'CN-通用中文适配器-v1'),
  reinstall: 'POST /v1/training/runs/{run_id}/checkpoints/{checkpoint_step}/install {"name": "<adapter_name>"}',
};
const outFile = path.join(CORPUS, 'reports', OUT);
if (!dry) writeFileSync(outFile, JSON.stringify(evidence, null, 2));
else console.log('DRY', JSON.stringify({ before: beforeCount, targets: targets.map((t) => [t.pack, t.installed_id, t.present_before]) }));
console.log(JSON.stringify({ dry, out: OUT, before: beforeCount, after: after.length, deletes: deletes.map((d) => `${d.pack}:${d.status}`), remaining: remainingPacks.length }, null, 0));
