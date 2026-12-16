#!/usr/bin/env node
// Per-adapter full-song smoke for the passing style-pack adapters (DoD C/E):
// on the real create page (3791) it picks the pack's installed LoRA, checks the
// trigger word lands in the style, submits a complete multi-section song capped at
// ~3.5 min, waits for the job, verifies the FLAC landed in the library and probes it.
// Resumable: packs whose record already has job completed are skipped.
// Usage: node scripts/cn-corpus/pack-smoke.mjs [--packs A1,B2] [--duration 210]
import { readFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
const duration = Number(arg('--duration', '210'));
const packFilter = arg('--packs', '') ? arg('--packs', '').split(',') : null;
const outDir = path.join(CORPUS, 'reports', 'pack-smoke');
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'smoke.jsonl');
const results = JSON.parse(readFileSync(path.join(CORPUS, 'reports', 'pack-results.json'), 'utf8'));
const packs = Object.entries(results.packs)
  .map(([id, r]) => ({ id, ...r }))
  .filter((p) => p.ok && p.installed?.id)
  .filter((p) => !packFilter || packFilter.includes(p.id));
const done = new Set();
if (existsSync(outFile)) {
  for (const line of readFileSync(outFile, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { const r = JSON.parse(line); if (r.job?.status === 'completed' && r.song?.audio_exists && (r.ffprobe?.duration ?? 0) >= 180) done.add(r.pack); } catch (_) {}
  }
}
const STYLE = 'Mandarin, modern pop ballad, clear female vocal, piano and strings, emotional, 84 BPM';
const LYRICS = `[Verse 1]
青石小巷落花飞
油纸伞下故人归
一盏清茶温旧梦
半窗疏影月相随
风过长街灯影碎
旧信翻开字迹微
那年桥上初相见
一树春色正芳菲

[Pre-Chorus]
谁把心事研成墨
写进江南烟雨中
谁把思念折成舟
随波流向你梦中等

[Chorus]
风过长街 吹散几度春秋
琴声悠悠 落在谁家楼头
一盏灯 一本书 一夜等候
等那归人 等那明月小楼
雨落青瓦 洗去一城烦忧
旧曲新唱 唱到月满西楼
你若听见 这隔世的温柔
请在梦醒之后 为我回头

[Verse 2]
石桥倒影水悠悠
乌篷船过小桥头
檐角风铃轻轻响
唤起当年旧温柔
柳絮飞过白墙后
谁家炊烟慢慢游
我把往事叠成信
寄给远方的渡口

[Pre-Chorus]
谁把心事研成墨
写进江南烟雨中
谁把思念折成舟
随波流向你梦中等

[Chorus]
风过长街 吹散几度春秋
琴声悠悠 落在谁家楼头
一盏灯 一本书 一夜等候
等那归人 等那明月小楼
雨落青瓦 洗去一城烦忧
旧曲新唱 唱到月满西楼
你若听见 这隔世的温柔
请在梦醒之后 为我回头

[Bridge]
时光慢慢 流过青石阶
我用一曲 把故事写完
若有一天 你路过这长街
记得那盏 为你留的灯

[Chorus]
风过长街 吹散几度春秋
琴声悠悠 落在谁家楼头
一盏灯 一本书 一夜等候
等那归人 等那明月小楼
雨落青瓦 洗去一城烦忧
旧曲新唱 唱到月满西楼
你若听见 这隔世的温柔
请在梦醒之后 为我回头

[Outro]
月落乌啼 灯火渐稀疏
一封旧信 放在你窗下
`;
const EXTRA = args.includes('--extra-chorus');
const LYRICS_EXTRA = '\n[Pre-Chorus]\n谁把心事研成墨\n写进江南烟雨中\n谁把思念折成舟\n随波流向你梦中等\n\n[Chorus]\n风过长街 吹散几度春秋\n琴声悠悠 落在谁家楼头\n一盏灯 一本书 一夜等候\n等那归人 等那明月小楼\n雨落青瓦 洗去一城烦忧\n旧曲新唱 唱到月满西楼\n你若听见 这隔世的温柔\n请在梦醒之后 为我回头\n';
const EXTRA_COUNT = Number(arg('--extra-count', '1'));
const LYRICS_FULL = EXTRA ? LYRICS + LYRICS_EXTRA.repeat(Math.max(1, EXTRA_COUNT)) : LYRICS;
const EXPECTED_TAGS = [...new Set((LYRICS_FULL.match(/\[[^\]]+\]/g) || []).map((x) => x.slice(1, -1)))];

async function api(pathname) {
  const res = await fetch(API + pathname, { signal: AbortSignal.timeout(20000) });
  return { status: res.status, json: await res.json().catch(() => null) };
}
const clip = (value, max = 200) => (typeof value === 'string' && value.length > max ? `${value.slice(0, max)}…(${value.length} chars)` : value);
const requestSummary = (raw) => {
  if (!raw) return null;
  let body = null;
  try { body = JSON.parse(raw); } catch (_) { return String(raw).slice(0, 300); }
  if (!body || typeof body !== 'object') return body;
  const out = {};
  for (const [key, value] of Object.entries(body)) {
    if (key === 'lyrics') out.lyrics_chars = String(value || '').length;
    else if (key === 'style') out.style = clip(value, 260);
    else out[key] = clip(value, 200);
  }
  return out;
};
async function unfoldCard(page, titleText) {
  const header = page.locator('button[aria-expanded]').filter({ hasText: new RegExp(`^\\s*${titleText}\\s*$`, 'i') }).first();
  if (await header.count()) {
    if ((await header.getAttribute('aria-expanded')) === 'false') { await header.click(); await sleep(450); }
    return true;
  }
  return false;
}
const probe = (file) => {
  const js = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' }));
  const s = (js.streams || []).find((x) => x.codec_type === 'audio') || {};
  return { codec_name: s.codec_name, sample_rate: Number(s.sample_rate), channels: Number(s.channels), duration: Number(js.format?.duration || s.duration || 0), size: Number(js.format?.size || 0) };
};

async function main() {
  const browser = await chromium.launch({ headless: false, executablePath: CHROME });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(2600);
  for (const pack of packs) {
    if (done.has(pack.id)) { console.log('SKIP', pack.id); continue; }
    const started = Date.now();
    const adapterName = pack.installed.name;
    const trigger = pack.installed.trigger || pack.trigger;
    const title = `风格回归-${pack.id}-${trigger}`;
    await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await sleep(2600);
    const simple = page.locator('button', { hasText: /^简易$/ }).first();
    if (await simple.count()) { await simple.click(); await sleep(500); }
    await page.locator('input[placeholder="未命名"]').fill(title);
    await page.locator('[data-create-field="style"]').fill(STYLE);
    await page.locator('[data-create-field="lyrics"]').fill(LYRICS_FULL);
    await sleep(350);
    await unfoldCard(page, '质量');
    const autoBtn = page.locator('button[aria-pressed="true"]').filter({ hasText: /自动/ }).first();
    if (await autoBtn.count()) { await autoBtn.click(); await sleep(350); }
    let durationField = null;
    const range = page.locator('input[type="range"][aria-label="最长时长"]').first();
    if (await range.count()) {
      await range.evaluate((el, value) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
        setter.call(el, String(value));
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, duration);
      await sleep(350);
      durationField = await range.inputValue();
    }
    // Pick the pack's LoRA and let the page insert its trigger into the style.
    await unfoldCard(page, 'LoRA');
    let adapterPicked = false;
    const add = page.locator('button[aria-haspopup="menu"]').filter({ hasText: /添加 LoRA/ }).first();
    if (await add.count()) {
      await add.click();
      await sleep(550);
      const option = page.locator('[role="menuitemradio"], [role="menuitem"]').filter({ hasText: adapterName }).first();
      if (await option.count()) { await option.click(); await sleep(700); adapterPicked = true; }
    }
    const styleAfterPick = await page.locator('[data-create-field="style"]').inputValue();
    const triggerInStyle = styleAfterPick.includes(trigger);
    const styleSent = triggerInStyle ? styleAfterPick : `${trigger}, ${styleAfterPick}`;
    if (!triggerInStyle) { await page.locator('[data-create-field="style"]').fill(styleSent); await sleep(300); }
    await page.screenshot({ path: path.join(outDir, `${pack.id}-before.png`), fullPage: true });
    let post = null;
    const onResponse = async (res) => {
      if (res.url().includes('/v1/music/jobs') && res.request().method() === 'POST') {
        const text = await res.text().catch(() => '');
        let body = null; try { body = JSON.parse(text); } catch (_) {}
        post = { status: res.status(), body: body ? { id: body.id ?? null, error: body.error || body.code || null } : text.slice(0, 300), request: requestSummary(res.request().postData()) };
      }
    };
    page.on('response', onResponse);
    const startBtn = page.locator('button').filter({ hasText: /^创作$/ });
    let clicked = false;
    const count = await startBtn.count();
    for (let i = 0; i < count; i++) {
      const box = await startBtn.nth(i).boundingBox().catch(() => null);
      if (box && box.width > 300) { await startBtn.nth(i).click({ timeout: 20000 }); clicked = true; break; }
    }
    if (!clicked) throw new Error(`submit button missing for ${pack.id}`);
    await sleep(800);
    const waitPost = Date.now() + 25000;
    while (!post && Date.now() < waitPost) await sleep(300);
    page.off('response', onResponse);
    const jobId = post?.body?.id || null;
    console.log('POST', pack.id, JSON.stringify({ status: post?.status, id: jobId, picked: adapterPicked, triggerInStyle }));
    const record = {
      pack: pack.id, name: pack.name, priority: pack.priority, adapter_id: pack.installed.id,
      adapter_name: adapterName, trigger, title, lyrics_variant: EXTRA ? 'extra-chorus' : 'standard', trigger_auto_inserted: triggerInStyle,
      adapter_picked: adapterPicked, duration_field: durationField, style_sent: styleSent,
      post, job_id: jobId, expected_tags: EXPECTED_TAGS, started_at: new Date().toISOString(),
    };
    if (jobId) {
      let job = null;
      const deadline = Date.now() + 15 * 60 * 1000;
      while (Date.now() < deadline) {
        const r = await api('/v1/music/jobs/' + jobId);
        job = r.json;
        if (job && ['completed', 'failed', 'error', 'cancelled'].includes(job.status)) break;
        await sleep(3000);
      }
      record.job = job ? {
        status: job.status, phase: job.phase || null, error: job.error || job.message || null,
        song_id: job.song?.id || job.songs?.[0] || job.song_id || job.songId || null,
        duration_seconds: job.duration_seconds ?? null,
      } : null;
      if (job && job.status === 'completed') {
        await sleep(1200);
        const lib = await api('/v1/library/songs');
        const songs = Array.isArray(lib.json) ? lib.json : (lib.json?.songs || []);
        const song = songs.find((s) => s.id === record.job.song_id) || songs.find((s) => s.title === title) || null;
        if (song) {
          const audio = song.audio_path || null;
          const audioExists = Boolean(audio && existsSync(audio));
          let ffprobe = null; let ffprobeError = null;
          if (audioExists) { try { ffprobe = probe(audio); } catch (e) { ffprobeError = String(e.message); } }
          const songLyrics = song.lyrics || '';
          const gotTags = [...new Set((songLyrics.match(/\[[^\]]+\]/g) || []).map((x) => x.slice(1, -1)))];
          record.song = {
            id: song.id, title: song.title, audio_path: audio, audio_exists: audioExists,
            duration_seconds: song.metadata?.duration_seconds ?? null, tags: gotTags,
            tags_all_present: EXPECTED_TAGS.every((tag) => gotTags.includes(tag)),
            settings_adapters: song.generation_settings?.adapters ?? null,
            settings_seed: song.generation_settings?.seed ?? null, settings_lm_seed: song.generation_settings?.lm_seed ?? null,
          };
          record.ffprobe = ffprobe; record.ffprobe_error = ffprobeError;
        }
        await page.screenshot({ path: path.join(outDir, `${pack.id}-after.png`), fullPage: true });
      } else {
        await page.screenshot({ path: path.join(outDir, `${pack.id}-fail.png`), fullPage: true });
      }
    }
    record.elapsed_ms = Date.now() - started;
    record.page_errors = [...pageErrors];
    record.finished_at = new Date().toISOString();
    appendFileSync(outFile, JSON.stringify(record) + '\n');
    console.log('DONE', pack.id, record.job?.status, 'elapsed', Math.round(record.elapsed_ms / 1000) + 's', 'dur', record.ffprobe?.duration ?? null, 'song', record.song?.id || null);
  }
  await browser.close();
}
main().catch((e) => { console.error('ERR', e.stack || e.message); process.exit(1); });
