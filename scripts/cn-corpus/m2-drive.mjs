#!/usr/bin/env node
// M2 phase driver: waits for any running M2 orchestrator to finish, tops up the
// remaining packs (A3/A4/B1), then runs the 22-prompt full-length M2 generation
// through the real UI and builds the hidden A/B listening pack.
// Resumable: each stage checks existing evidence before redoing work.
//   node scripts/cn-corpus/m2-drive.mjs [--window 3000] [--tag m2pack] [--seed 47]
import { readFileSync, existsSync, appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const REPORTS = path.join(CORPUS, 'reports');
const args = process.argv.slice(2);
const argVal = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const WINDOW = argVal('--window', '3000');
const TAG = argVal('--tag', 'm2pack');
const SEED = argVal('--seed', '47');
const NODE = process.execPath;
const LOG = path.join(REPORTS, 'm2-drive.log');
const STATE = path.join(REPORTS, 'm2-drive-state.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ACTIVE = ['A1', 'A2', 'A3', 'A4', 'B1', 'C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'D1', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9', 'E10'];
mkdirSync(REPORTS, { recursive: true });
function log(line) { const s = `[${new Date().toISOString()}] ${line}`; console.log(s); appendFileSync(LOG, s + '\n'); }
function jread(p, fb = null) { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return fb; } }
function state(patch) { writeFileSync(STATE, JSON.stringify({ ...(jread(STATE, {}) || {}), ...patch, updated_at: new Date().toISOString() }, null, 2)); }
function runNode(script, argv, timeoutMs) {
  const r = spawnSync(NODE, [path.join(HERE, script), ...argv], { encoding: 'utf8', timeout: timeoutMs });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? String(r.error.message) : null };
}
function ledger() { return jread(path.join(REPORTS, 'pack-results-m2.json'), { packs: {} }).packs || {}; }
function installedPacks() { const p = ledger(); return ACTIVE.filter((k) => ['installed', 'kept-m1', 'passed-no-install'].includes(p[k]?.decision)); }
function pidAlive(pid) {
  if (!pid) return false;
  const r = spawnSync('powershell', ['-NoProfile', '-Command', `if (Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { 'yes' } else { 'no' }`], { encoding: 'utf8' });
  return /yes/.test(r.stdout || '');
}
function findOrchestrators() {
  const r = spawnSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'm2-orchestrate\\.mjs' } | ForEach-Object { $_.ProcessId }"], { encoding: 'utf8' });
  return (r.stdout || '').split(/\r?\n/).map((x) => Number(x.trim())).filter((n) => n > 0);
}

async function main() {
  state({ phase: 'wait-orchestrator', started_at: new Date().toISOString() });
  // Stage 1: wait for any in-flight orchestrator process to exit (up to 5 h).
  const waitUntil = Date.now() + 5 * 60 * 60 * 1000;
  for (;;) {
    const pids = findOrchestrators().filter(pidAlive);
    const done = installedPacks();
    if (!pids.length) break;
    if (Date.now() > waitUntil) { log(`WAIT TIMEOUT, orchestrator still running pid=${pids.join(',')}`); process.exit(3); }
    log(`waiting orchestrator pid=${pids.join(',')} installed=${done.length}/22`);
    await sleep(60000);
  }
  log(`orchestrator idle; installed=${installedPacks().length}/22`);

  // Stage 2: top up packs that the earlier orchestrator skipped after the 409 race.
  let remaining = ACTIVE.filter((k) => !installedPacks().includes(k));
  state({ phase: 'top-up', remaining });
  if (remaining.length) {
    log(`top-up packs: ${remaining.join(',')}`);
    const r = runNode('m2-orchestrate.mjs', ['--window', WINDOW, '--packs', remaining.join(',')], 4 * 60 * 60 * 1000);
    appendFileSync(path.join(REPORTS, 'runs', 'm2-topup.log'), `\n===== top-up ${new Date().toISOString()} exit=${r.status} =====\n${r.stdout}\n${r.stderr}\n`);
    log(`top-up finished exit=${r.status} err=${r.error || ''}`);
    remaining = ACTIVE.filter((k) => !installedPacks().includes(k));
  }
  state({ phase: 'verify-installed', remaining });
  if (remaining.length) {
    log(`STOP: packs still not installed after top-up: ${remaining.join(',')}`);
    process.exit(2);
  }

  // Stage 3: full-length adapted generation for all 22 prompts via the real UI.
  state({ phase: 'generation', at: new Date().toISOString() });
  const genLog = path.join(REPORTS, 'runs', `gen-${TAG}.log`);
  const genArgs = ['--tag', TAG, '--pack-adapters', '--prompts', path.join(CORPUS, 'eval', 'prompts-22-full-v24.json')];
  log(`generation start tag=${TAG}`);
  const g = runNode('generation-eval.mjs', genArgs, 3 * 60 * 60 * 1000);
  appendFileSync(genLog, `\n===== generation ${new Date().toISOString()} exit=${g.status} =====\n${g.stdout}\n${g.stderr}\n`);
  log(`generation exit=${g.status} err=${g.error || ''}`);

  // Stage 4: verify 22 completed with audio on disk; build the hidden listening pack if complete.
  const genFile = path.join(REPORTS, 'gen-eval', TAG, 'gen.jsonl');
  const have = new Set();
  if (existsSync(genFile)) {
    for (const line of readFileSync(genFile, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line); if (r.job?.status === 'completed' && r.song?.audio_path && existsSync(r.song.audio_path)) have.add(r.id); } catch {}
    }
  }
  const missing = ACTIVE.filter((k) => !have.has(k));
  state({ phase: 'verify-generation', have: have.size, missing });
  if (missing.length) { log(`STOP: generation incomplete (${have.size}/22), missing ${missing.join(',')}`); process.exit(4); }

  state({ phase: 'listening-pack' });
  const outDir = path.join(REPORTS, 'listening-m2-22');
  const lp = runNode('build-listening-pack.mjs', ['--base', path.join(REPORTS, 'gen-eval', 'full24-base'), '--adapted', path.join(REPORTS, 'gen-eval', TAG), '--out', outDir, '--seed', SEED], 10 * 60 * 1000);
  appendFileSync(path.join(REPORTS, 'runs', 'm2-listening.log'), `\n===== listening ${new Date().toISOString()} exit=${lp.status} =====\n${lp.stdout}\n${lp.stderr}\n`);
  log(`listening pack exit=${lp.status}: ${lp.stdout.trim()} ${lp.stderr.trim()}`);
  state({ phase: 'done', listening_exit: lp.status, completed_at: new Date().toISOString() });
  if (lp.status !== 0) process.exit(5);
  log('DRIVE DONE');
}

main().catch((e) => { log('DRIVER ERROR ' + (e.stack || e.message)); process.exit(1); });
