#!/usr/bin/env node
// Retires the nine Chinese opera / narrative-singing (戏曲/曲艺) style-pack
// adapters after user blind listening (2026-12-18): the base model does not sing
// operatic vocal technique, and every opera pack was rated style-fit 1-3 with
// notes "都是在用普通话演绎，与戏无关". The packs' corpus, training runs,
// checkpoints and reports stay archived (not deleted); only the installed
// adapters are removed from the live /v1/adapters list so they are no longer
// offered as supported styles. Re-install later via
//   POST /v1/training/runs/{run_id}/checkpoints/{checkpoint_step}/install {name}
// Usage: node scripts/cn-corpus/retire-opera-adapters.mjs [--dry]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const API = process.env.MUSIC_API || 'http://127.0.0.1:8791';
const OPERA_PACKS = ['B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8', 'B9', 'B10'];
const packResults = JSON.parse(readFileSync(path.join(CORPUS, 'reports', 'pack-results.json'), 'utf8')).packs;

async function api(method, pathname) {
  const res = await fetch(API + pathname, { method, signal: AbortSignal.timeout(20000) });
  const text = await res.text().catch(() => '');
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) {}
  return { status: res.status, json, text: text.slice(0, 300) };
}
const cnInstalled = async () => ((await api('GET', '/v1/adapters')).json?.installed || []).filter((a) => /^cn-/.test(a.id));

const before = await cnInstalled();
const beforeCount = before.length;
const targets = OPERA_PACKS.map((pack) => {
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
  reason: '用户 2026-12-18 33 风格盲听：戏曲/曲艺 9 包风格贴合 1-3（黄梅戏/评剧 3，其余 1-2），备注「都是在用普通话演绎，与戏无关」；基座与 6 首 LoRA 都不能产出戏曲唱腔。撤下可用风格目录，语料/权重/评测归档保留。',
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
const outFile = path.join(CORPUS, 'reports', 'adapter-retire-opera.json');
writeFileSync(outFile, JSON.stringify(evidence, null, 2));
console.log(JSON.stringify({ dry, before: beforeCount, after: after.length, deletes: deletes.map((d) => `${d.pack}:${d.status}`), remaining: remainingPacks.length }, null, 0));
