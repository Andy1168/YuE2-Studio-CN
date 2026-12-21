#!/usr/bin/env node
// Runs fixed generation prompts through the real Web UI (3791) for the base model
// or for an installed adapter, recording the form fields, the POSTed request and
// what landed in the library. Usage:
//   node scripts/cn-corpus/generation-eval.mjs --tag base
//   node scripts/cn-corpus/generation-eval.mjs --tag general --adapter "<LoRA name>" --trigger loracn...
//   node scripts/cn-corpus/generation-eval.mjs --tag holdout-base --prompts eval/holdout-nonzh.json
//   node scripts/cn-corpus/generation-eval.mjs --tag holdout-general --prompts eval/holdout-nonzh.json --adapter "..." --trigger ...
// Options: --only id1,id2 to run a subset.
import { readFileSync, appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/76082/.workbuddy/binaries/node/workspace/node_modules/playwright');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const WEB = 'http://127.0.0.1:3791/';
const API = 'http://127.0.0.1:8791';
const CHROME = 'C:/Users/76082/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const args = process.argv.slice(2);
const arg = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const PROMPTS = path.resolve(CORPUS, arg('--prompts', path.join(CORPUS, 'eval', 'prompts.json')));
const tag = arg('--tag', 'base');
const adapterName = arg('--adapter', '');
const trigger = arg('--trigger', '');
const packAdapters = args.includes('--pack-adapters');
const packResults = packAdapters ? JSON.parse(readFileSync(path.join(CORPUS, 'reports', 'pack-results.json'), 'utf8')) : null;
const only = arg('--only', '') ? arg('--only', '').split(',') : null;
const outDir = path.join(CORPUS, 'reports', 'gen-eval', tag);
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'gen.jsonl');
const prompts = JSON.parse(readFileSync(PROMPTS, 'utf8')).filter((p) => !only || only.includes(p.id));
const done = new Set();
if (existsSync(outFile)) {
  for (const line of readFileSync(outFile, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r.job?.status === 'completed') done.add(r.id); } catch (_) {}
  }
}
async function api(pathname) {
  const res = await fetch(API + pathname, { signal: AbortSignal.timeout(20000) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const clip = (value, max = 160) => (typeof value === 'string' && value.length > max ? `${value.slice(0, max)}…(${value.length} chars)` : value);
const requestSummary = (raw) => {
  if (!raw) return null;
  let body = null;
  try { body = JSON.parse(raw); } catch (_) { return String(raw).slice(0, 300); }
  if (!body || typeof body !== 'object') return body;
  const out = {};
  for (const [key, value] of Object.entries(body)) out[key] = clip(value, 240);
  return out;
};

async function unfoldCard(page, titleText) {
  // The card header is a button with aria-expanded; opening it renders the controls.
  const header = page.locator('button[aria-expanded]').filter({ hasText: new RegExp(`^\\s*${titleText}\\s*$`, 'i') }).first();
  if (await header.count()) {
    if ((await header.getAttribute('aria-expanded')) === 'false') {
      await header.click();
      await sleep(450);
    }
    return true;
  }
  return false;
}

async function setRangeValue(page, selector, value) {
  return page.evaluate(({ selector, value }) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(el, String(value));
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  }, { selector, value });
}

async function main() {
  const browser = await chromium.launch({ headless: false, executablePath: CHROME });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(2600);
  for (const prompt of prompts) {
    if (done.has(prompt.id)) { console.log('SKIP', prompt.id); continue; }
    const started = Date.now();
    const title = `评测-${tag}-${prompt.id}`;
    // Open a fresh create page. A reload right after the previous job completes can
    // land before the create form is ready, so wait for the title field and retry.
    let titleReady = false;
    for (let attempt = 1; attempt <= 4 && !titleReady; attempt++) {
      await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 60000 });
      try {
        await page.locator('input[placeholder="未命名"]').waitFor({ state: 'visible', timeout: 20000 });
        titleReady = true;
      } catch {
        console.log('RETRY open', prompt.id, 'attempt', attempt);
        await sleep(2000);
      }
    }
    if (!titleReady) throw new Error(`create page did not open for ${prompt.id}`);
    await sleep(800);
    const simple = page.locator('button', { hasText: /^简易$/ }).first();
    if (await simple.count()) { await simple.click(); await sleep(500); }
    await page.locator('input[placeholder="未命名"]').fill(title);
    await page.locator('[data-create-field="style"]').fill(prompt.style);
    await page.locator('[data-create-field="lyrics"]').fill(prompt.lyrics);
    await sleep(350);
    await unfoldCard(page, '质量');
    // Manual ceiling: turn Auto off so the slider is enabled.
    const autoBtn = page.locator('button[aria-pressed="true"]').filter({ hasText: /自动/ }).first();
    if (await autoBtn.count()) { await autoBtn.click(); await sleep(350); }
    let durationField = null;
    const range = page.locator('input[type="range"][aria-label="最长时长"]').first();
    if (await range.count()) {
      await setRangeValue(page, 'input[type="range"][aria-label="最长时长"]', prompt.duration_seconds);
      await sleep(350);
      durationField = await range.inputValue();
    }
    // Fixed seeds: turn randomize off, then fill composition and voice seeds.
    const randomSwitch = page.locator('[role="switch"][aria-label="随机种子"]').first();
    if (await randomSwitch.count() && (await randomSwitch.getAttribute('aria-checked')) === 'true') {
      await randomSwitch.click();
      await sleep(400);
    }
    const seedSet = { composition: null, voice: null };
    for (const [label, key] of [['作曲种子', 'composition'], ['声音种子', 'voice']]) {
      const wrap = page.locator('label:visible').filter({ hasText: label }).first();
      if (await wrap.count()) {
        const input = wrap.locator('input').first();
        if (await input.count()) {
          await input.click();
          await input.fill(String(prompt.seed));
          await input.press('Tab');
          await sleep(250);
          seedSet[key] = await input.inputValue();
        }
      }
    }
    // Adapter selection for the adapted run (single adapter, or the prompt's own pack adapter).
    let promptAdapter = adapterName;
    let promptTrigger = trigger;
    let expectedAdapterId = null;
    if (packAdapters) {
      const pk = prompt.pack_id || prompt.id;
      const installed = packResults?.packs?.[pk]?.installed;
      if (!installed?.id) throw new Error(`no installed adapter for pack ${pk}`);
      promptAdapter = installed.name;
      promptTrigger = installed.trigger;
      expectedAdapterId = installed.id;
    }
    let adapterPicked = false;
    let triggerAutoInserted = null;
    if (tag !== 'base' && !tag.startsWith('holdout-base') && promptAdapter) {
      await unfoldCard(page, 'LoRA');
      const add = page.locator('button[aria-haspopup="menu"]').filter({ hasText: /添加 LoRA/ }).first();
      if (await add.count()) {
        await add.click();
        await sleep(550);
        const option = page.locator('[role="menuitemradio"], [role="menuitem"]').filter({ hasText: promptAdapter }).first();
        if (await option.count()) {
          await option.click();
          await sleep(650);
          adapterPicked = true;
        }
      }
      const styleBox = page.locator('[data-create-field="style"]');
      let styleNow = await styleBox.inputValue();
      triggerAutoInserted = promptTrigger ? styleNow.includes(promptTrigger) : null;
      if (promptTrigger && !styleNow.includes(promptTrigger)) {
        await styleBox.fill(`${promptTrigger}, ${styleNow}`);
        styleNow = await styleBox.inputValue();
      }
    }
    const fieldsBefore = await page.evaluate(() => ({
      title: document.querySelector('input[placeholder="未命名"]')?.value,
      style: document.querySelector('[data-create-field="style"]')?.value,
      durationText: [...document.querySelectorAll('input[aria-label="最长时长"]')].map((el) => el.value),
      seedLabels: [...document.querySelectorAll('label')].filter((l) => /种子/.test(l.textContent || '')).map((l) => ({
        text: (l.textContent || '').trim().split('\n')[0], value: l.querySelector('input')?.value ?? null,
      })),
    }));
    let jobPost = null;
    const onResponse = async (res) => {
      if (res.url().includes('/v1/music/jobs') && res.request().method() === 'POST') {
        const text = await res.text().catch(() => '');
        let body = null; try { body = JSON.parse(text); } catch (_) {}
        jobPost = {
          status: res.status(),
          body: body ? { id: body.id ?? null, error: body.error || body.code || null } : text.slice(0, 300),
          request: requestSummary(res.request().postData()),
        };
      }
    };
    page.on('response', onResponse);
    let clicked = false;
    const submitDeadline = Date.now() + 25000;
    while (!clicked && Date.now() < submitDeadline) {
      const startBtn = page.locator('button').filter({ hasText: /^创作$/ });
      const count = await startBtn.count();
      for (let i = 0; i < count; i++) {
        const box = await startBtn.nth(i).boundingBox().catch(() => null);
        if (box && box.width > 300) {
          try { await startBtn.nth(i).click({ timeout: 10000 }); clicked = true; break; } catch (_) {}
        }
      }
      if (!clicked) await sleep(500);
    }
    if (!clicked) throw new Error(`submit button missing for ${prompt.id}`);
    await sleep(800);
    const waitPost = Date.now() + 25000;
    while (!jobPost && Date.now() < waitPost) await sleep(300);
    page.off('response', onResponse);
    const jobId = jobPost?.body?.id || null;
    console.log('POST', prompt.id, JSON.stringify({ status: jobPost?.status, id: jobId, error: jobPost?.body?.error, picked: adapterPicked }));
    const record = {
      id: prompt.id, category: prompt.category, language: prompt.language, tag,
      title, style_sent: fieldsBefore.style, duration_seconds_requested: prompt.duration_seconds,
      seed_requested: prompt.seed, duration_field: durationField, seed_set: seedSet,
      adapter: promptAdapter || null, adapter_id: expectedAdapterId, trigger_auto_inserted: triggerAutoInserted, pack_id: prompt.pack_id || null, adapter_picked: adapterPicked, fields: fieldsBefore,
      post: jobPost, job_id: jobId, started_at: new Date().toISOString(),
    };
    if (jobId) {
      let job = null;
      const deadline = Date.now() + 12 * 60 * 1000;
      while (Date.now() < deadline) {
        const r = await api('/v1/music/jobs/' + jobId);
        job = r.json;
        if (job && ['completed', 'failed', 'error', 'cancelled'].includes(job.status)) break;
        await sleep(3000);
      }
      record.job = job ? {
        status: job.status, progress: job.progress, error: job.error || job.message || null,
        song_id: job.song?.id || job.songs?.[0] || job.song_id || job.songId || null,
        duration_seconds: job.duration_seconds ?? null, elapsed_seconds: job.elapsed_seconds ?? null,
      } : null;
      if (job && job.status === 'completed') {
        await sleep(1200);
        const lib = await api('/v1/library/songs');
        const songs = Array.isArray(lib.json) ? lib.json : (lib.json?.songs || []);
        const song = songs.find((s) => s.id === record.job.song_id) || songs.find((s) => s.title === title) || null;
        if (song) {
          const settings = song.generation_settings || {};
          record.song = {
            id: song.id, title: song.title, caption: song.caption,
            duration_seconds: song.metadata?.duration_seconds ?? song.duration_seconds ?? song.duration ?? null,
            audio_path: song.audio_path ?? null, source: song.source ?? null, created_at: song.created_at ?? null,
            lyrics: song.lyrics || '',
            metadata: { duration_seconds: song.metadata?.duration_seconds ?? null, seed: song.metadata?.seed ?? null, lm_seed: song.metadata?.lm_seed ?? null, output_format: song.metadata?.output_format ?? null },
            generation_settings: {
              seed: settings.seed ?? null, lm_seed: settings.lm_seed ?? null, style: settings.style ?? null,
              adapters: settings.adapters ?? null, keys: Object.keys(settings),
            },
          };
        }
        record.songs_total = songs.length;
        await page.screenshot({ path: path.join(outDir, `${prompt.id}.png`) });
      } else {
        await page.screenshot({ path: path.join(outDir, `${prompt.id}-fail.png`) });
      }
    }
    record.elapsed_ms = Date.now() - started;
    record.page_errors = [...pageErrors];
    appendFileSync(outFile, JSON.stringify(record) + '\n');
    console.log('DONE', prompt.id, record.job?.status, 'elapsed', Math.round(record.elapsed_ms / 1000) + 's', 'song', record.song?.id || null);
  }
  await browser.close();
}
main().catch((e) => { console.error('ERR', e.stack || e.message); process.exit(1); });
