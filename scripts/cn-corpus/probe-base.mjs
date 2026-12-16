#!/usr/bin/env node
// Drives the creation page in a real browser against the base model (no adapter
// selected) for every prompt in eval/base-probe-prompts.json and records what
// the page actually posted and what landed in the library.
//
//   node scripts/cn-corpus/probe-base.mjs [--only <id>] [--corpus <dir>]
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/76082/.workbuddy/binaries/node/workspace/node_modules/playwright');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const WEB = 'http://127.0.0.1:3791/';
const API = 'http://127.0.0.1:8791';
const CHROME = 'C:/Users/76082/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const PROMPTS = path.join(CORPUS, 'eval', 'base-probe-prompts.json');
const OUT = path.join(CORPUS, 'reports', 'base-probe-ui.jsonl');

const args = process.argv.slice(2);
const onlyIndex = args.indexOf('--only');
const only = onlyIndex >= 0 ? args[onlyIndex + 1] : null;

async function api(pathname) {
  const res = await fetch(API + pathname, { signal: AbortSignal.timeout(15000) });
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function main() {
  const done = new Set();
  if (existsSync(OUT)) {
    for (const line of readFileSync(OUT, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line); if (r.job?.status === 'completed') done.add(r.id); } catch (_) {}
    }
  }
  const prompts = JSON.parse(readFileSync(PROMPTS, 'utf8')).filter((p) => (!only || p.id === only) && !done.has(p.id));
  const browser = await chromium.launch({ headless: false, executablePath: CHROME });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));

  for (const prompt of prompts) {
    const started = Date.now();
    await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(2500);
    await page.locator('button', { hasText: /^简易$/ }).first().click();
    await sleep(600);

    await page.locator('input[placeholder="未命名"]').fill(prompt.title);
    await page.locator('[data-create-field="style"]').fill(prompt.style);
    await page.locator('[data-create-field="lyrics"]').fill(prompt.lyrics);
    await sleep(400);

    const adapterState = await page.evaluate(() => {
      const labels = [...document.querySelectorAll('[role="group"], section, div')]
        .map((el) => (el.innerText || '').trim())
        .filter((t) => t.startsWith('适配') || t.includes('未选择适配器'));
      return labels.slice(0, 2);
    });

    let jobPost = null;
    const onResponse = async (res) => {
      if (res.url().includes('/v1/music/jobs') && res.request().method() === 'POST') {
        const text = await res.text().catch(() => '');
        let body = null;
        try { body = JSON.parse(text); } catch (_) {}
        jobPost = { status: res.status(), body: body ? { id: body.id, error: body.error || body.code } : text.slice(0, 300) };
      }
    };
    page.on('response', onResponse);

    const idx = await page.evaluate(() => [...document.querySelectorAll('button')].findIndex((b) => (b.innerText || '').trim() === '创作' && b.getBoundingClientRect().width > 300));
    if (idx < 0) throw new Error(`submit button missing for ${prompt.id}`);
    await page.locator('button').nth(idx).click({ timeout: 20000 });
    await sleep(1200);
    const waitPost = Date.now() + 15000;
    while (!jobPost && Date.now() < waitPost) await sleep(300);
    page.off('response', onResponse);
    const jobId = jobPost?.body?.id || null;
    console.log('POST', prompt.id, JSON.stringify(jobPost));

    const record = {
      id: prompt.id,
      lang_tag: prompt.lang_tag,
      bucket: prompt.bucket,
      title: prompt.title,
      style: prompt.style,
      lyrics_lines: prompt.lyrics.split('\n').filter((l) => l.trim() && !l.startsWith('[')).length,
      adapter_state_seen: adapterState,
      post: jobPost,
      job_id: jobId,
      started_at: new Date().toISOString(),
    };

    if (jobId) {
      let job = null;
      const deadline = Date.now() + 8 * 60 * 1000;
      while (Date.now() < deadline) {
        const r = await api('/v1/music/jobs/' + jobId);
        job = r.json;
        if (job && ['completed', 'failed', 'error', 'cancelled'].includes(job.status)) break;
        await sleep(3000);
      }
      record.job = job ? { status: job.status, progress: job.progress, error: job.error, song_id: job.song_id, duration_seconds: job.duration_seconds, elapsed_seconds: job.elapsed_seconds } : null;
      if (job && job.status === 'completed') {
        await sleep(1500);
        const lib = await api('/v1/library/songs');
        const songs = Array.isArray(lib.json) ? lib.json : (lib.json?.songs || []);
        const song = songs.find((s) => s.title === prompt.title) || songs[0];
        record.song = song ? {
          id: song.id, title: song.title, caption: song.caption, duration_seconds: song.duration_seconds ?? song.duration ?? null,
          audio_path: song.audio_path ?? song.file ?? null, created_at: song.created_at, source: song.source,
          lyrics: (song.lyrics || '').slice(0, 600),
        } : null;
        record.songs_total = songs.length;
        await page.screenshot({ path: path.join(CORPUS, 'reports', `base-probe-${prompt.id}.png`) });
      } else {
        await page.screenshot({ path: path.join(CORPUS, 'reports', `base-probe-${prompt.id}-fail.png`) });
      }
    }
    record.elapsed_ms = Date.now() - started;
    record.page_errors = [...pageErrors];
    appendFileSync(OUT, JSON.stringify(record) + '\n');
    console.log('DONE', prompt.id, record.job?.status, 'elapsed', Math.round(record.elapsed_ms / 1000) + 's', 'song', record.song?.id || null);
  }
  await browser.close();
}

main().catch((e) => { console.error('ERR', e.message); process.exit(1); });
