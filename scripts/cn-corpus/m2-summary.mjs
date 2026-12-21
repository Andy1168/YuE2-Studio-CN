#!/usr/bin/env node
// Generates reports/m2-summary.md from recorded M2 evidence:
// pack-results-m2.json (Val/Test readings, M1 reference, installed adapter),
// runs/pack-<ID>-m2.json (training duration/steps), gen-eval/m2pack/gen.jsonl
// (full-length generation checks) and listening-m2-22/key.json.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const R = path.join(CORPUS, 'reports');
const ACTIVE = ['A1', 'A2', 'A3', 'A4', 'B1', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'D1', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9', 'E10'];
const jread = (p, fb = null) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fb; } };
const pct = (n) => (typeof n === 'number' ? `${n >= 0 ? '+' : ''}${n.toFixed(2)}%` : '—');
const m2 = jread(path.join(R, 'pack-results-m2.json'), { packs: {} }).packs || {};
const prompts = jread(path.join(CORPUS, 'eval', 'prompts-22-full-v24.json'), []);
const gen = existsSync(path.join(R, 'gen-eval', 'm2pack', 'gen.jsonl'))
  ? readFileSync(path.join(R, 'gen-eval', 'm2pack', 'gen.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean)
  : [];
const key = jread(path.join(R, 'listening-m2-22', 'key.json'));
const genById = new Map(gen.map((r) => [r.id, r]));
const promptById = new Map(prompts.map((p) => [p.id, p]));

const rows = [];
let m1Vals = [], m2Vals = [], m2Tests = [], m1Tests = [];
for (const id of ACTIVE) {
  const e = m2[id];
  if (!e) { rows.push(`| ${id} | — | — | — | — | — | — | — | 未运行 |`); continue; }
  const tr = jread(path.join(R, 'runs', `pack-${id}-m2.json`), null);
  const v = e.val?.summary || null;
  const t = e.test?.summary || null;
  const m1v = e.m1?.val_delta_pct ?? null;
  const m1t = e.m1?.test_delta_pct ?? null;
  if (typeof m1v === 'number') m1Vals.push(m1v);
  if (typeof v?.ar_ce_delta_pct === 'number') m2Vals.push(v.ar_ce_delta_pct);
  if (typeof t?.ar_ce_delta_pct === 'number') m2Tests.push(t.ar_ce_delta_pct);
  if (typeof m1t === 'number') m1Tests.push(m1t);
  rows.push(`| ${id} | ${e.dataset_items ?? '—'} | ${e.run_id?.slice(0, 12) || '—'} | ${Math.round(tr?.elapsed_s ?? 0) || '—'}s | ${pct(m1v)} | ${pct(v?.ar_ce_delta_pct)} | ${pct(m1t)} | ${pct(t?.ar_ce_delta_pct)} | ${e.decision}${e.installed?.id ? ` → \`${e.installed.id}\`` : ''} |`);
}
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

const genRows = [];
let genCompleted = 0, genVerified = 0;
for (const id of ACTIVE) {
  const r = genById.get(id);
  const p = promptById.get(id);
  const req = r?.post?.request || {};
  const adapterId = (req.adapters || []).map((a) => a.id).join(',');
  const wantId = m2[id]?.installed?.id || '';
  const audioOk = Boolean(r?.song?.audio_path && existsSync(r.song.audio_path));
  const done = r?.job?.status === 'completed';
  const seedOk = req.seed === p?.seed;
  const durOk = req.duration_seconds === p?.duration_seconds;
  const adapterOk = Boolean(adapterId && adapterId === wantId && r?.adapter_picked && r?.trigger_auto_inserted);
  const verified = done && audioOk && seedOk && durOk && adapterOk;
  if (done) genCompleted++;
  if (verified) genVerified++;
  genRows.push(`| ${id} | ${done ? 'completed' : (r ? r.job?.status : '未生成')} | ${r?.song?.duration_seconds != null ? Math.round(r.song.duration_seconds) + 's' : '—'} | ${seedOk ? '✓' : '✗'} | ${durOk ? '✓' : '✗'} | ${adapterOk ? '✓' : '✗'} | ${audioOk ? '✓' : '✗'} |`);
}
const pairs = key?.pairs?.length ?? 0;
const lines = [];
lines.push('# P4 · M2/M3 加量重训汇总（机器生成）');
lines.push('');
lines.push(`生成时间：${new Date().toISOString()}`);
lines.push('');
lines.push(`- M2 已决策包：${ACTIVE.filter((k) => m2[k]?.decision).length}/22；已安装新适配器：${ACTIVE.filter((k) => m2[k]?.decision === 'installed').length}/22`);
lines.push(`- M1 Val Δ 均值 ${pct(mean(m1Vals))}（n=${m1Vals.length}）→ M2 Val Δ 均值 ${pct(mean(m2Vals))}（n=${m2Vals.length}）`);
lines.push(`- M1 Test Δ 均值 ${pct(mean(m1Tests))}（n=${m1Tests.length}）→ M2 Test Δ 均值 ${pct(mean(m2Tests))}（n=${m2Tests.length}）`);
lines.push('');
lines.push('## 1. 逐包训练与留出集（Val/Test 各 2 首，M1 与 M2 同一留出集）');
lines.push('');
lines.push('| 包 | Train 数 | run | 训练耗时 | M1 Val Δ | M2 Val Δ | M1 Test Δ | M2 Test Δ | 决策 / 适配器 |');
lines.push('|---|---|---|---|---|---|---|---|---|');
lines.push(...rows);
lines.push('');
lines.push('## 2. 整首生成（22 条固定题面，seed/240s 上限/style 不变；base 侧复用 full24-base 同 seed 产物）');
lines.push('');
lines.push('| 包 | 生成状态 | 实际时长 | seed | 时长请求 | adapter/trigger | 音频落盘 |');
lines.push('|---|---|---|---|---|---|---|');
lines.push(...genRows);
lines.push('');
lines.push(`整首生成核对：completed ${genCompleted}/22，全部门禁（status+落盘+seed+240s+选中新适配器且 trigger 命中）通过 ${genVerified}/22。`);
lines.push('');
lines.push(`集中盲听包：\`reports/listening-m2-22/\`，pair 数 ${pairs}，seed ${key?.seed ?? '—'}。`);
lines.push('');
writeFileSync(path.join(R, 'm2-summary.md'), lines.join('\n'));
console.log('wrote', path.join(R, 'm2-summary.md'), '\n' + lines.slice(2, 8).join('\n'));
