#!/usr/bin/env node
// Runs the M2 pipeline (UI training → Val/Test eval → install/keep-M1) for the active packs
// sequentially, skipping packs whose M2 decision is already recorded, so the loop is resumable.
//   node scripts/cn-corpus/m2-orchestrate.mjs [--packs A2,A3] [--skip-done] [--eval-only]
import { readFileSync, existsSync, appendFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const REPORTS = path.join(CORPUS, 'reports');
const packsDoc = JSON.parse(readFileSync(path.join(HERE, 'packs.json'), 'utf8'));
const active = packsDoc.packs.filter((p) => !p.retired).map((p) => p.id);
const args = process.argv.slice(2);
const argVal = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const list = argVal('--packs', '') ? argVal('--packs', '').split(',') : active;
const evalOnly = args.includes('--eval-only');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function jread(p, fb = null) { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fb; } }
function log(line) { const s = `[${new Date().toISOString()}] ${line}`; console.log(s); appendFileSync(path.join(REPORTS, 'm2-orchestrate.log'), s + '\n'); }

(async () => {
  mkdirSync(REPORTS, { recursive: true });
  const results = [];
  for (const pack of list) {
    const m2 = jread(path.join(REPORTS, 'pack-results-m2.json'), { packs: {} });
    const prior = m2.packs?.[pack];
    const trainRec = jread(path.join(REPORTS, 'runs', `pack-${pack}-m2.json`));
    if (prior && ['installed', 'kept-m1', 'passed-no-install'].includes(prior.decision)) {
      log(`${pack} skip (already ${prior.decision})`);
      results.push({ pack, decision: prior.decision, skipped: true });
      continue;
    }
    const ds = jread(path.join(REPORTS, 'pack-dataset-ids-m2', `${pack}.json`));
    if (!ds?.id) { log(`${pack} ERROR missing dataset id`); results.push({ pack, error: 'missing dataset' }); continue; }

    if (!evalOnly) {
      const trainOk = trainRec && trainRec.status === 'done' && trainRec.run_id && (trainRec.gate_failures || []).length === 0
        && (trainRec.recipe?.steps === 12 || trainRec.step_count === 12);
      if (!trainOk) {
        const logFile = path.join(REPORTS, 'runs', `pack-${pack}-m2-run.log`);
        // Clean up any interrupted/leftover run of this M2 dataset so the ledger stays tidy.
        try {
          const st = await fetch('http://127.0.0.1:8791/v1/training', { signal: AbortSignal.timeout(20000) }).then((r) => r.json());
          for (const r of st.runs || []) {
            if (r.dataset_name === ds.name && ['running', 'interrupted', 'cancelled', 'failed'].includes(r.status)) {
              if (r.status === 'running') await fetch(`http://127.0.0.1:8791/v1/training/runs/${r.id}/cancel`, { method: 'POST', signal: AbortSignal.timeout(20000) }).catch(() => {});
              await fetch(`http://127.0.0.1:8791/v1/training/runs/${r.id}`, { method: 'DELETE', signal: AbortSignal.timeout(20000) }).catch(() => {});
              log(`${pack} cleaned stale run ${r.id} (${r.status})`);
            }
          }
        } catch {}
        log(`${pack} TRAIN start dataset=${ds.name} items=${ds.items}`);
        const t0 = Date.now();
        const windowArg = argVal('--window', '2000');
        const r = spawnSync(process.execPath, [path.join(HERE, 'm2-train-ui.mjs'), '--pack', pack, '--dataset-name', ds.name, '--tag', `pack-${pack}-m2`, '--items', String(ds.items), '--window', windowArg], { encoding: 'utf8', timeout: 60 * 60 * 1000 });
        appendFileSync(logFile, `\n===== run ${new Date().toISOString()} exit=${r.status} =====\n${r.stdout || ''}\n${r.stderr || ''}`);
        const rec = jread(path.join(REPORTS, 'runs', `pack-${pack}-m2.json`));
        log(`${pack} TRAIN ${rec?.status || 'no-record'} ${Math.round((Date.now() - t0) / 1000)}s gates=${JSON.stringify(rec?.gate_failures || [])} exit=${r.status}`);
        if (r.status !== 0 || !rec || rec.status !== 'done' || (rec.gate_failures || []).length) {
          results.push({ pack, error: 'train', status: rec?.status, gates: rec?.gate_failures });
          continue;
        }
      } else {
        log(`${pack} TRAIN already done run=${trainRec.run_id}, go eval`);
      }
    }

    const e0 = Date.now();
    const r2 = spawnSync(process.execPath, [path.join(HERE, 'm2-eval-install.mjs'), '--pack', pack], { encoding: 'utf8', timeout: 40 * 60 * 1000 });
    appendFileSync(path.join(REPORTS, 'runs', `pack-${pack}-m2-run.log`), `\n===== eval ${new Date().toISOString()} exit=${r2.status} =====\n${r2.stdout || ''}\n${r2.stderr || ''}`);
    const after = jread(path.join(REPORTS, 'pack-results-m2.json'), { packs: {} }).packs?.[pack];
    log(`${pack} EVAL ${after?.decision || 'no-decision'} ${Math.round((Date.now() - e0) / 1000)}s exit=${r2.status} reason=${after?.reason || ''}`);
    results.push({ pack, decision: after?.decision, reason: after?.reason, exit: r2.status });
    await sleep(1000);
  }
  const done = results.filter((r) => ['installed', 'kept-m1', 'passed-no-install'].includes(r.decision)).length;
  log(`ORCHESTRATE DONE ${done}/${list.length} ${JSON.stringify(results)}`);
})();
