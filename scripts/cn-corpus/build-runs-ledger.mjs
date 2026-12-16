#!/usr/bin/env node
// Builds reports/runs.jsonl: one ledger line per training run with id, recipe, data
// manifest sha, commit, start/end, terminal state, steps/loss, checkpoints, readings
// (held-out evaluations) and artifact paths.
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const RUNS = 'E:/YuE2Studio/data/training/runs';
const REPO = 'D:/Users/76082/Documents/DevSpace/codes/MusicPro/03_apps/YuE2-Studio-CN';
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const reportsDir = path.join(CORPUS, 'reports');
const tagByRun = new Map();
const readingsByRun = new Map();
const runFiles = existsSync(path.join(reportsDir, 'runs')) ? readdirSync(path.join(reportsDir, 'runs')).filter((f) => f.endsWith('.json')) : [];
for (const f of runFiles) {
  try {
    const j = JSON.parse(readFileSync(path.join(reportsDir, 'runs', f), 'utf8'));
    if (j.run_id) {
      const tag = j.tag || f.replace(/\.json$/, '');
      if (!f.includes('-eval')) tagByRun.set(j.run_id, tag);
      const readings = {};
      if (j.val?.summary) readings.val = j.val.summary;
      if (j.test?.summary) readings.test = j.test.summary;
      if (Object.keys(readings).length) readingsByRun.set(j.run_id, { ...(readingsByRun.get(j.run_id) || {}), ...readings });
    }
  } catch {}
}
// Also scan eval summaries with tag matching run tag
for (const f of runFiles.filter((x) => x.includes('-eval'))) {
  try {
    const j = JSON.parse(readFileSync(path.join(reportsDir, 'runs', f), 'utf8'));
    if (j.run_id) {
      const readings = readingsByRun.get(j.run_id) || {};
      if (j.val?.summary) readings.val = j.val.summary;
      if (j.test?.summary) readings.test = j.test.summary;
      if (j.split && j.summary) readings[j.split] = j.summary;
      readingsByRun.set(j.run_id, readings);
    }
  } catch {}
}
let commit = '';
try { commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).trim(); } catch {}
const ledger = [];
for (const dirName of existsSync(RUNS) ? readdirSync(RUNS) : []) {
  const dir = path.join(RUNS, dirName);
  const runFile = path.join(dir, 'run.json');
  if (!existsSync(runFile)) continue;
  let run;
  try { run = JSON.parse(readFileSync(runFile, 'utf8')); } catch { continue; }
  const stepsFile = path.join(dir, 'steps.jsonl');
  const steps = existsSync(stepsFile) ? readFileSync(stepsFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : [];
  let dataManifestSha = null;
  for (const rel of ['prepared/source-manifest.json', 'prepared/dataset.json', 'source-manifest.json']) {
    const p = path.join(dir, rel);
    if (existsSync(p)) { dataManifestSha = sha(readFileSync(p)); break; }
  }
  const outputs = existsSync(path.join(dir, 'output')) ? readdirSync(path.join(dir, 'output')).filter((x) => x.startsWith('checkpoint-step')) : [];
  const evalsDir = path.join(dir, 'evals');
  const evals = existsSync(evalsDir) ? readdirSync(evalsDir).filter((x) => x.startsWith('eval-') && !x.endsWith('.log')).map((x) => path.join(evalsDir, x)) : [];
  const tag = tagByRun.get(run.id) || null;
  const entry = {
    run_id: run.id,
    tag,
    name: run.name,
    dataset_id: run.dataset_id,
    dataset_name: run.dataset_name,
    trigger: run.trigger,
    recipe: run.recipe,
    trainer: run.trainer || null,
    training_base: run.training_base || null,
    data_manifest_sha256: dataManifestSha,
    commit,
    created_at: run.created_at,
    finished_at: run.finished_at || null,
    status: run.status,
    steps: steps.length || run.recipe?.steps || 0,
    planned_steps: run.recipe?.steps ?? null,
    last_step: steps.length ? { step: steps[steps.length - 1].step, loss: steps[steps.length - 1].loss, step_ms: steps[steps.length - 1].step_ms ?? null, ar_kl: steps[steps.length - 1].ar_kl ?? null } : null,
    checkpoints: outputs,
    installed: run.installed || [],
    evaluations: readingsByRun.get(run.id) || run.evaluations || [],
    error: run.error || null,
    artifacts: {
      run_dir: dir.replace(/\\/g, '/'),
      run_json: runFile.replace(/\\/g, '/'),
      steps_jsonl: stepsFile.replace(/\\/g, '/'),
      run_log: path.join(dir, 'run.log').replace(/\\/g, '/'),
      report: tag ? path.join(reportsDir, 'runs', `${tag}.json`).replace(/\\/g, '/') : null,
      evals: evals.map((p) => p.replace(/\\/g, '/')),
    },
  };
  ledger.push(entry);
}
ledger.sort((a, b) => Number(a.created_at) - Number(b.created_at));
writeFileSync(path.join(reportsDir, 'runs.jsonl'), ledger.map((e) => JSON.stringify(e)).join('\n') + (ledger.length ? '\n' : ''));
console.log('ledger runs', ledger.length, 'with tag', ledger.filter((e) => e.tag).length, 'done', ledger.filter((e) => e.status === 'done').length);
