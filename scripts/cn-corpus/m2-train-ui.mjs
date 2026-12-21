#!/usr/bin/env node
// Starts one M2 style-pack training run through the real Web UI (3791) and follows it
// to a terminal state, enforcing the M2 recipe and terminal-state gates.
//   node scripts/cn-corpus/m2-train-ui.mjs --pack A1 --dataset-name "CN-风格包-A1-粤语流行-M2" \
//        --tag pack-A1-m2 --items 12
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/76082/.workbuddy/binaries/node/workspace/node_modules/playwright');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const API = 'http://127.0.0.1:8791';
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const DATA_ROOT = process.env.YUE_STUDIO_DATA_ROOT || 'E:/YuE2Studio/data';
const CHROME = 'C:/Users/76082/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const args = process.argv.slice(2);
const arg = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const packId = arg('--pack', '');
const datasetName = arg('--dataset-name', '');
const tag = arg('--tag', packId ? `pack-${packId}-m2` : '');
const epochs = Number(arg('--epochs', '1'));
const saveEvery = Number(arg('--save-every', '2'));
const lr = Number(arg('--lr', '0.0001'));
const dim = Number(arg('--dim', '128'));
const windowFrames = Number(arg('--window', '3000'));
const expectedItems = Number(arg('--items', '0'));
if (!packId || !datasetName || !tag) { console.error('usage: --pack A1 --dataset-name "..." --tag pack-A1-m2 --items 12'); process.exit(2); }
const outDir = path.join(CORPUS, 'reports', 'runs');
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `${tag}.json`);

async function getJson(url, timeout = 20000) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return body;
}

(async () => {
  const out = {
    tag, pack: packId, dataset_name: datasetName,
    requested: { epochs, save_every: saveEvery, lr, lokr_dim: dim, ar_crop_frames: windowFrames, stop: 'epochs', seed: 42, expected_items: expectedItems || null },
    started_at: new Date().toISOString(), stages: [], gate_failures: [],
  };
  // Pre-flight mutex gate: no training / evaluation / diagnostics already on the card.
  const pre = await getJson(`${API}/v1/training`, 60000);
  if (pre.active) throw new Error(`card busy: training active ${pre.active}`);
  const runningEval = (pre.runs || []).flatMap((r) => (r.evaluations || []).filter((e) => e.state === 'running'));
  if (runningEval.length) throw new Error('card busy: an evaluation is running');
  const runningDiag = (pre.datasets || []).filter((d) => d.diagnostics && d.diagnostics.state === 'running');
  if (runningDiag.length) throw new Error('card busy: a diagnostics is running');

  const browser = await chromium.launch({ headless: true, executablePath: CHROME, args: ['--disable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const posts = [];
  page.on('response', async (res) => {
    if (res.url().endsWith('/v1/training/runs') && res.request().method() === 'POST') {
      let body = '';
      try { body = await res.text(); } catch {}
      posts.push({ status: res.status(), body: body.slice(0, 4000) });
    }
  });
  const progress = (msg) => console.log(`[${new Date().toISOString()}] ${msg}`);
  await page.goto('http://127.0.0.1:3791/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(3000);
  await page.locator('button[title="LoRA"]').first().click();
  await sleep(1500);
  await page.locator('[role="tab"]').filter({ hasText: /训练/ }).first().click();
  await sleep(2000);
  const card = page.locator('button').filter({ hasText: datasetName }).first();
  await card.waitFor({ state: 'visible', timeout: 30000 });
  await card.click();
  await sleep(1200);
  const next = page.locator('button:visible').filter({ hasText: '下一步：训练' }).first();
  await next.waitFor({ state: 'visible', timeout: 15000 });
  await next.click();
  await sleep(1500);
  // M2 trains with the retained 5.5 trainer (a67f6cba) so the M1→M2 delta is not confounded
  // by the 6.0.0 trainer (measured ~25x slower per step on this 8 GB card).
  const trainerSel = page.locator('input[role="combobox"][aria-label="训练器"]').first();
  if (await trainerSel.count()) {
    const cur = await trainerSel.inputValue();
    if (!/a67f6cba|5\.5/.test(cur)) {
      await trainerSel.click();
      await sleep(500);
      await page.locator('[role="option"]').filter({ hasText: /a67f6cba|5\.5/ }).first().click();
      await sleep(900);
    }
  }
  const preset = page.locator('input[role="combobox"][aria-label="配方"]').last();
  await preset.click();
  await sleep(500);
  await page.locator('[role="option"]').filter({ hasText: '沿用旧法' }).first().click();
  await sleep(800);
  async function setNumber(label, value) {
    const input = page.locator('label:visible', { hasText: label }).locator('input[type="number"]').first();
    await input.waitFor({ state: 'visible', timeout: 10000 });
    await input.click();
    await input.fill(String(value));
    await input.press('Tab');
    await sleep(250);
    const got = await input.inputValue();
    if (Number(got) !== Number(value)) throw new Error(`field ${label}: wanted ${value}, got ${got}`);
    return got;
  }
  const stop = page.locator('input[role="combobox"][aria-label="停止方式"]').last();
  await stop.click();
  await sleep(400);
  await page.locator('[role="option"]').filter({ hasText: '按轮数' }).first().click();
  await sleep(600);
  await setNumber('轮数', epochs);
  await setNumber('每隔保存', saveEvery);
  await setNumber('种子', 42);
  const adv = page.locator('button:visible').filter({ hasText: /^高级$/ }).first();
  if (await adv.count()) { await adv.click(); await sleep(700); }
  const adapter = page.locator('input[role="combobox"][aria-label="类型"]:visible').first();
  if (await adapter.count()) {
    await adapter.click(); await sleep(400);
    const lokr = page.locator('[role="option"]').filter({ hasText: /^LoKr$/ }).first();
    if (await lokr.count()) await lokr.click();
    await sleep(400);
  }
  await setNumber('LoKr 维度', dim);
  await setNumber('Alpha', 256);
  await setNumber('因子', 4);
  const opt = page.locator('input[role="combobox"][aria-label="优化器"]:visible').first();
  await opt.click(); await sleep(400);
  await page.locator('[role="option"]').filter({ hasText: /^AdamW$/ }).first().click();
  await sleep(500);
  await setNumber('学习率', lr);
  const lyricToggle = page.locator('label:visible', { hasText: '歌词时间对齐' }).locator('input[type="checkbox"]').first();
  if (await lyricToggle.count() && await lyricToggle.isChecked()) { await lyricToggle.click(); await sleep(350); }
  await setNumber('规划器窗口', windowFrames);
  // Snapshot visible field values and assert the recipe we will actually submit.
  out.fields = await page.evaluate(() => {
    const vals = {};
    for (const el of document.querySelectorAll('input[role="combobox"]')) {
      const label = el.getAttribute('aria-label');
      if (label) vals[label] = el.value;
    }
    for (const label of Array.from(document.querySelectorAll('label'))) {
      const text = (label.textContent || '').trim();
      const input = label.querySelector('input[type="number"]');
      if (input && text && text.length < 40) vals[text.split('\n')[0]] = input.value;
    }
    return vals;
  });
  await page.screenshot({ path: path.join(outDir, `${tag}-before.png`), fullPage: true });
  // The page boot auto-starts the music engine (~4.4 GB VRAM); free it so the 8 GB card fits the trainer.
  spawnSync('taskkill', ['/F', '/IM', 'yue-server.exe'], { encoding: 'utf8' });
  await sleep(2500);
  const gpuFree = spawnSync('nvidia-smi', ['--query-gpu=memory.used', '--format=csv,noheader,nounits'], { encoding: 'utf8' });
  out.gpu_before_start_mib = Number(String(gpuFree.stdout || '').trim().split('\n')[0]) || null;
  if (out.gpu_before_start_mib && out.gpu_before_start_mib > 2500) {
    out.gate_failures.push(`vram still ${out.gpu_before_start_mib} MiB before start`);
  }
  const start = page.locator('button:visible').filter({ hasText: '开始训练' }).first();
  progress(`starting ${tag} on ${datasetName}`);
  // The UI may briefly hold an engine lease just after page load; on 409 "engine is in
  // use" kill the engine again, wait for the lease to drop and click start once more.
  out.start_attempts = [];
  let okPost = null;
  for (let attempt = 1; attempt <= 8 && !okPost; attempt++) {
    await start.click({ timeout: 15000 }).catch(() => {});
    for (let i = 0; i < 300 && posts.length === 0; i++) await sleep(1000); // base SHA hashing ~1-2 min
    const p = posts.shift() || null;
    out.start_attempts.push({ attempt, status: p?.status ?? null, body: (p?.body || '').slice(0, 200) });
    if (p && p.status === 200) { okPost = p; break; }
    spawnSync('taskkill', ['/F', '/IM', 'yue-server.exe'], { encoding: 'utf8' });
    await sleep(5000);
  }
  out.post = okPost;
  if (!out.post || out.post.status !== 200) {
    out.error = 'POST /v1/training/runs did not return 200';
    out.page_errors = errors;
    await page.screenshot({ path: path.join(outDir, `${tag}-failed.png`), fullPage: true });
    writeFileSync(outFile, JSON.stringify(out, null, 2));
    console.log('FAILED', JSON.stringify(out.post));
    await browser.close();
    process.exit(1);
  }
  const runId = JSON.parse(out.post.body).id;
  out.run_id = runId;
  out.run_started_at = new Date().toISOString();
  writeFileSync(outFile, JSON.stringify(out, null, 2));
  // The run has been accepted; release the browser's GPU/RAM share while training runs.
  try { await browser.close(); } catch {}
  out.browser_closed_after_post = true;
  const t0 = Date.now();
  let lastStage = '', lastStep = 0, run = null;
  while (Date.now() - t0 < 40 * 60 * 1000) {
    const state = await fetch(`${API}/v1/training`, { signal: AbortSignal.timeout(20000) }).then((r) => r.json()).catch(() => null);
    run = state?.runs?.find((r) => r.id === runId) || null;
    if (run) {
      if (run.stage && run.stage !== lastStage) {
        lastStage = run.stage;
        out.stages.push({ at_s: Math.round((Date.now() - t0) / 1000), stage: run.stage });
        progress(`${tag} stage=${run.stage} at ${Math.round((Date.now() - t0) / 1000)}s`);
      }
      const step = run.steps?.[run.steps.length - 1];
      if (step && step.step !== lastStep) {
        lastStep = step.step;
        progress(`${tag} step=${step.step}/${run.recipe?.steps} loss=${step.loss} step_ms=${step.step_ms}`);
      }
      if (['done', 'failed', 'cancelled', 'interrupted'].includes(run.status)) break;
    }
    await sleep(10000);
  }
  out.finished_at = new Date().toISOString();
  out.elapsed_s = Math.round((Date.now() - t0) / 1000);
  out.status = run?.status || 'timeout';
  out.error = run?.error || null;
  out.recipe = run?.recipe;
  out.trainer_id = run?.trainer?.id || null;
  out.trainer_version = run?.trainer?.version || null;
  out.step_count = run?.steps?.length || 0;
  out.last_steps = (run?.steps || []).slice(-5);
  out.api_checkpoints = run?.checkpoints || [];
  out.api_installed = run?.installed || [];
  const runDir = path.join(DATA_ROOT, 'training', 'runs', runId);
  try { out.trainer_steps = readFileSync(path.join(runDir, 'steps.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch {}
  try { out.steps_file = (readdirSync(path.join(runDir, 'output')) || []).filter((f) => f.startsWith('checkpoint-step')); } catch {}
  try {
    const log = readFileSync(path.join(runDir, 'run.log'), 'utf8');
    out.cuda_oom = /out of memory|ACC failed|CUDA error/i.test(log);
    out.log_tail = log.trim().split('\n').slice(-8);
  } catch {}
  out.page_errors = errors;
  // Terminal-state gates.
  if (out.status !== 'done') out.gate_failures.push(`status ${out.status} ${out.error || ''}`);
  if (Number(out.recipe?.steps) !== epochs * expectedItems && expectedItems) out.gate_failures.push(`recipe.steps ${out.recipe?.steps} != ${epochs}×${expectedItems}`);
  if (out.trainer_steps && out.trainer_steps.length !== epochs * expectedItems && expectedItems) out.gate_failures.push(`trainer steps ${out.trainer_steps.length} != ${epochs * expectedItems}`);
  if ((out.trainer_steps || []).some((s) => !Number.isFinite(s.loss))) out.gate_failures.push('non-finite loss in steps.jsonl');
  if (out.cuda_oom) out.gate_failures.push('CUDA/OOM signature in run.log');
  if (out.recipe && out.recipe.adapter !== 'lokr') out.gate_failures.push(`adapter ${out.recipe.adapter}`);
  if (out.recipe && Number(out.recipe.lokr_dim) !== dim) out.gate_failures.push(`lokr_dim ${out.recipe.lokr_dim}`);
  if (out.recipe && Number(out.recipe.ar_crop_frames) !== windowFrames) out.gate_failures.push(`ar_crop_frames ${out.recipe.ar_crop_frames}`);
  if (out.recipe && Number(out.recipe.learning_rate) !== lr) out.gate_failures.push(`learning_rate ${out.recipe.learning_rate}`);
  if (out.recipe && out.recipe.lyric_timing !== false) out.gate_failures.push(`lyric_timing ${out.recipe.lyric_timing}`);
  if (out.recipe && out.recipe.preset !== 'tuned') out.gate_failures.push(`preset ${out.recipe.preset}`);
  if (!String(out.trainer_version || '').startsWith('a67f6cba')) out.gate_failures.push(`trainer version ${out.trainer_version}`);
  if (out.recipe && out.recipe.stop !== 'epochs') out.gate_failures.push(`stop ${out.recipe.stop}`);
  writeFileSync(outFile, JSON.stringify(out, null, 2));
  progress(`RESULT ${tag} status=${out.status} elapsed=${out.elapsed_s}s steps=${out.step_count} checkpoints=${JSON.stringify(out.steps_file)} gates=${JSON.stringify(out.gate_failures)}`);
  process.exit(out.gate_failures.length ? 1 : 0);
})().catch((e) => { console.error('ERR', e.stack || e.message); process.exit(1); });
