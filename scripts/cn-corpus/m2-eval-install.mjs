#!/usr/bin/env node
// Evaluates one M2 style-pack run on its frozen Val (2 songs) then Test once (2 songs),
// compares against M1, and installs the new checkpoint only when the gates pass.
//   node scripts/cn-corpus/m2-eval-install.mjs --pack A1 [--no-install]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const API = process.env.MUSIC_PRO_API || 'http://127.0.0.1:8791';
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const args = process.argv.slice(2);
const argVal = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const packId = argVal('--pack', '');
const noInstall = args.includes('--no-install');
if (!packId) { console.error('usage: --pack A1'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const REPORTS = path.join(CORPUS, 'reports');
const jread = (p, fb = null) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fb; } };

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status} ${JSON.stringify(body).slice(0, 200)}`);
  return body;
}
async function postJson(url, body, timeoutMs = 180000) {
  // Right after a run reaches `done` the training exclusive guard can take a moment to
  // drop; retry 409 engine-busy answers for up to ~3 minutes before failing.
  for (let attempt = 0; attempt < 40; attempt++) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let parsed = null; try { parsed = JSON.parse(text); } catch {}
    if (res.ok) return parsed;
    if (res.status === 409 && /in use|busy|going on the card/i.test(text) && attempt < 39) { await sleep(5000); continue; }
    throw new Error(`${url}: HTTP ${res.status} ${text.slice(0, 300)}`);
  }
  throw new Error(`${url}: engine kept busy`);
}
async function del(url) {
  const res = await fetch(url, { method: 'DELETE', signal: AbortSignal.timeout(60000) });
  return { status: res.status, text: (await res.text()).slice(0, 300) };
}

function passGate(ev) {
  const s = ev?.summary || {};
  if (ev?.state !== 'done') return false;
  if (![s.ar_ce_mean_base, s.ar_ce_mean_adapted, s.nar_mse_mean_adapted, s.nar_mse_mean_base].every(finite)) return false;
  if (!(s.ar_ce_mean_adapted < s.ar_ce_mean_base)) return false;
  if (s.nar_mse_delta_pct != null && s.nar_mse_delta_pct > 2) return false;
  for (const it of ev.items || []) {
    if (![it.ar_ce_base, it.ar_ce_adapted, it.nar_mse_base, it.nar_mse_adapted].every(finite)) return false;
  }
  return true;
}

async function evaluate(runId, step, datasetId, itemIds) {
  const started = Date.now();
  const run = await postJson(`${API}/v1/training/runs/${runId}/checkpoints/${step}/eval`, { dataset_id: datasetId, nar_window: 1500, item_ids: itemIds });
  const list = run?.evaluations || [];
  const evalId = list[list.length - 1]?.id;
  if (!evalId) throw new Error('the evaluation was not recorded on the run');
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    const state = await getJson(`${API}/v1/training`);
    const r = (state.runs || []).find((x) => x.id === runId);
    const ev = (r?.evaluations || []).find((x) => x.id === evalId);
    if (ev && ev.state !== 'running') return { ...ev, elapsed_ms: Date.now() - started };
    await sleep(3000);
  }
  throw new Error('evaluation timed out');
}

function checkpointCandidates(train, runInfo) {
  const planned = Number(train.recipe?.steps ?? runInfo?.recipe?.steps ?? Infinity);
  const fromDisk = (train.steps_file || []).map((d) => Number(String(d).replace('checkpoint-step', ''))).filter(Number.isFinite);
  const fromApi = (runInfo?.checkpoints || []).map(Number).filter(Number.isFinite);
  const all = [...new Set([...fromDisk, ...fromApi])].sort((a, b) => b - a);
  const below = all.filter((n) => n < planned);
  return { planned, all, candidates: below.length ? below : all };
}

(async () => {
  const train = jread(path.join(REPORTS, 'runs', `pack-${packId}-m2.json`));
  if (!train) throw new Error(`missing training record for ${packId}`);
  if (train.status !== 'done' || (train.gate_failures || []).length) throw new Error(`training not clean: ${train.status} ${JSON.stringify(train.gate_failures || [])}`);
  const ds = jread(path.join(REPORTS, 'pack-dataset-ids-m2', `${packId}.json`));
  if (!ds?.id) throw new Error(`missing M2 dataset id for ${packId}`);
  const map = jread(path.join(REPORTS, 'core-eval-map.json'));
  const packDefs = jread(path.join(HERE, 'packs.json')).packs;
  const packDef = packDefs.find((p) => p.id === packId);
  if (!packDef) throw new Error(`unknown pack ${packId}`);
  const valIds = map.packs[packId].val.map((x) => x.item_id);
  const testIds = map.packs[packId].test.map((x) => x.item_id);
  if (valIds.length !== 2 || testIds.length !== 2) throw new Error(`frozen val/test slice sizes unexpected ${valIds.length}/${testIds.length}`);
  const state = await getJson(`${API}/v1/training`);
  const runInfo = (state.runs || []).find((r) => r.id === train.run_id);
  if (!runInfo) throw new Error(`run ${train.run_id} not listed`);
  const { planned, all, candidates } = checkpointCandidates(train, runInfo);
  const old = jread(path.join(REPORTS, 'pack-results.json'))?.packs?.[packId] || null;

  const record = {
    pack: packId, name: packDef.name, priority: packDef.priority, trigger: packDef.trigger,
    dataset_id: ds.id, dataset_name: ds.name, dataset_items: ds.items,
    run_id: train.run_id, planned_steps: planned, checkpoints_all: all,
    evaluated_at: new Date().toISOString(), tried: [], val: null, test: null,
    decision: null, reason: null, installed: null,
    m1: old ? { run_id: old.run_id, checkpoint_step: old.checkpoint_step, adapter_id: old.installed?.id || null, val_delta_pct: old.val?.summary?.ar_ce_delta_pct ?? null, val_adapted_mean: old.val?.summary?.ar_ce_mean_adapted ?? null, test_delta_pct: old.test?.summary?.ar_ce_delta_pct ?? null } : null,
  };

  // Val: try latest checkpoint below planned steps first, then earlier ones.
  let chosen = null;
  for (const step of candidates) {
    console.log(packId, 'eval Val step', step, 'items', valIds.length);
    const val = await evaluate(train.run_id, step, map.datasets.val, valIds);
    const ok = passGate(val);
    record.tried.push({ split: 'val', step, id: val.id, state: val.state, summary: val.summary || null, error: val.error || null, passed: ok, elapsed_ms: val.elapsed_ms });
    record.val = { step, id: val.id, state: val.state, error: val.error || null, summary: val.summary || null, items: val.items || [] };
    if (ok) { chosen = step; break; }
  }
  const write = () => {
    writeFileSync(path.join(REPORTS, 'runs', `pack-${packId}-m2-eval.json`), JSON.stringify(record, null, 2));
    const m2File = path.join(REPORTS, 'pack-results-m2.json');
    const m2 = existsSync(m2File) ? jread(m2File) : { generated_at: new Date().toISOString(), packs: {} };
    m2.generated_at = new Date().toISOString();
    m2.packs[packId] = record;
    writeFileSync(m2File, JSON.stringify(m2, null, 2));
  };
  if (chosen === null) {
    record.decision = 'kept-m1'; record.reason = 'M2 val did not beat the base on any checkpoint';
    write();
    console.log(JSON.stringify({ pack: packId, decision: record.decision, reason: record.reason, val: record.val?.summary }));
    return;
  }
  console.log(packId, 'Val passed', JSON.stringify(record.val.summary));

  // Test: evaluated once at the accepted checkpoint.
  console.log(packId, 'eval Test step', chosen, 'items', testIds.length);
  const test = await evaluate(train.run_id, chosen, map.datasets.test, testIds);
  const testOk = passGate(test);
  record.test = { step: chosen, id: test.id, state: test.state, error: test.error || null, summary: test.summary || null, items: test.items || [] };
  record.tried.push({ split: 'test', step: chosen, id: test.id, state: test.state, summary: test.summary || null, error: test.error || null, passed: testOk, elapsed_ms: test.elapsed_ms });
  if (!testOk) {
    record.decision = 'kept-m1'; record.reason = 'M2 test did not beat the base at the accepted checkpoint';
    write();
    console.log(JSON.stringify({ pack: packId, decision: record.decision, reason: record.reason, test: record.test.summary }));
    return;
  }
  console.log(packId, 'Test passed', JSON.stringify(record.test.summary));

  // M2 must not be worse than M1 on Val to replace it.
  const m2Delta = record.val.summary.ar_ce_delta_pct;
  const m1Delta = record.m1?.val_delta_pct;
  if (finite(m1Delta) && finite(m2Delta) && m2Delta > m1Delta + 1e-9) {
    record.decision = 'kept-m1'; record.reason = `M2 val delta ${m2Delta.toFixed(3)}% worse than M1 ${m1Delta.toFixed(3)}%`;
    write();
    console.log(JSON.stringify({ pack: packId, decision: record.decision, reason: record.reason }));
    return;
  }

  if (noInstall) {
    record.decision = 'passed-no-install'; record.reason = '--no-install';
    write();
    console.log(JSON.stringify({ pack: packId, decision: record.decision, val: record.val.summary, test: record.test.summary }));
    return;
  }

  // Replace the old (M1) adapter with the new (M2) checkpoint under the same name/trigger.
  const oldId = old?.installed?.id || null;
  const installName = old?.installed?.name || `CN-风格包-${packId}-${packDef.name}`;
  let deleteStatus = null;
  if (oldId) {
    const delRes = await del(`${API}/v1/adapters/${oldId}`);
    deleteStatus = delRes.status;
    if (![200, 204, 404].includes(delRes.status)) throw new Error(`delete old adapter failed ${delRes.status}: ${delRes.text}`);
  }
  const meta = await postJson(`${API}/v1/training/runs/${train.run_id}/checkpoints/${chosen}/install`, { name: installName });
  if (!meta?.id) throw new Error('install returned no adapter id');
  if (meta.name !== installName) throw new Error(`installed name ${meta.name} != ${installName}`);
  const trigger = meta.trigger ?? packDef.trigger;
  if (trigger !== packDef.trigger) throw new Error(`installed trigger ${trigger} != ${packDef.trigger}`);
  const originRun = meta.origin?.run ?? meta.origin?.trained?.run ?? meta.trained?.run ?? null;
  const originStep = meta.origin?.step ?? meta.origin?.trained?.step ?? meta.trained?.step ?? null;
  record.decision = 'installed';
  record.installed = { id: meta.id, name: meta.name, trigger, replaced_adapter_id: oldId, delete_status: deleteStatus, run_id: originRun, step: originStep };
  if (originRun !== train.run_id || Number(originStep) !== chosen) {
    throw new Error(`installed origin mismatch ${JSON.stringify({ origin: meta.origin, installed: record.installed })}`);
  }
  // Update the authoritative current-state ledger.
  const prFile = path.join(REPORTS, 'pack-results.json');
  const pr = jread(prFile);
  const next = {
    pack: packId, name: packDef.name, priority: packDef.priority, trigger: packDef.trigger,
    dataset_id: ds.id, dataset_name: ds.name, run_id: train.run_id, checkpoint_step: chosen,
    val: record.val, test: record.test, installed: record.installed,
    checked_at: new Date().toISOString(), ok: true, reason: null, m2: true,
    m1_prev: record.m1, val_tried: record.tried.filter((t) => t.split === 'val'),
  };
  pr.packs[packId] = next;
  pr.generated_at = new Date().toISOString();
  writeFileSync(prFile, JSON.stringify(pr, null, 2));
  // Rollback ledger (M1 checkpoint/run stays on disk for reinstall).
  const rbFile = path.join(REPORTS, 'adapter-rollback-m2.json');
  const rb = existsSync(rbFile) ? jread(rbFile) : { generated_at: new Date().toISOString(), packs: {} };
  rb.generated_at = new Date().toISOString();
  rb.packs[packId] = { pack: packId, at: new Date().toISOString(), old_adapter_id: oldId, new_adapter_id: meta.id, name: meta.name, trigger, m1_run_id: old?.run_id || null, m1_step: old?.checkpoint_step ?? null, m2_run_id: train.run_id, m2_step: chosen };
  writeFileSync(rbFile, JSON.stringify(rb, null, 2));
  write();
  console.log(JSON.stringify({ pack: packId, decision: 'installed', adapter: record.installed, val: record.val.summary, test: record.test.summary }));
})().catch((e) => { console.error('ERR', e.stack || e.message); process.exit(1); });
