#!/usr/bin/env node
// Full-song regression in the real Web UI (3791) with the final (general) adapter:
// selects the adapter through the LoRA card, checks the trigger word lands in the
// style, sets a ~3.5 min ceiling, submits the complete multi-section song, waits
// for the job, verifies the FLAC landed in the library and probes it.
// Usage: node scripts/cn-corpus/full-regression.mjs --adapter "CN-通用中文适配器-v1" --trigger loracn406e --tag general
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/Users/76082/.workbuddy/binaries/node/workspace/node_modules/playwright');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const API = 'http://127.0.0.1:8791';
const WEB = 'http://127.0.0.1:3791/';
const CHROME = 'C:/Users/76082/AppData/Local/ms-playwright/chromium-1255/chrome-win64/chrome.exe';
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const args = process.argv.slice(2);
const arg = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const adapterName = arg('--adapter', 'CN-通用中文适配器-v1');
const trigger = arg('--trigger', 'loracn406e');
const tag = arg('--tag', 'general');
const DURATION = Number(arg('--duration', '210'));
const title = `整首回归-${tag}`;
const styleBase = 'Mandarin, guofeng pop ballad, expressive female vocal, guzheng and dizi, Chinese pentatonic melody, poetic and warm, 84 BPM';
const lyrics = `[Verse 1]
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
const expectedTags = [...new Set((lyrics.match(/\[[^\]]+\]/g) || []).map((x) => x.slice(1, -1)))];
async function unfoldCard(page, titleText) {
  const header = page.locator('button[aria-expanded]').filter({ hasText: new RegExp(`^\\s*${titleText}\\s*$`, 'i') }).first();
  if (await header.count()) {
    if ((await header.getAttribute('aria-expanded')) === 'false') { await header.click(); await sleep(450); }
    return true;
  }
  return false;
}
(async () => {
  const out = { tag, adapter_name: adapterName, trigger, title, duration_requested: DURATION, expected_tags: expectedTags, started_at: new Date().toISOString() };
  const browser = await chromium.launch({ headless: false, executablePath: CHROME });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const posts = [];
  page.on('response', async (res) => {
    if (res.url().includes('/v1/music/jobs') && res.request().method() === 'POST') {
      const text = await res.text().catch(() => '');
      let body = null; try { body = JSON.parse(text); } catch (_) {}
      let request = null; try { request = JSON.parse(res.request().postData() || 'null'); } catch (_) {}
      posts.push({ status: res.status(), body: body ? { id: body.id ?? null, error: body.error || null } : text.slice(0, 300), request: request ? { duration_seconds: request.duration_seconds, seed: request.seed, lm_seed: request.lm_seed, style: request.style, adapters: request.adapters, lyrics_chars: String(request.lyrics || '').length } : null });
    }
  });
  await page.goto(WEB, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sleep(3200);
  const simple = page.locator('button', { hasText: /^简易$/ }).first();
  if (await simple.count()) { await simple.click(); await sleep(600); }
  await page.locator('input[placeholder="未命名"]').fill(title);
  await page.locator('[data-create-field="style"]').fill(styleBase);
  await page.locator('[data-create-field="lyrics"]').fill(lyrics);
  await sleep(400);
  await unfoldCard(page, '质量');
  const autoBtn = page.locator('button[aria-pressed="true"]').filter({ hasText: /自动/ }).first();
  if (await autoBtn.count()) { await autoBtn.click(); await sleep(350); }
  const range = page.locator('input[type="range"][aria-label="最长时长"]').first();
  if (await range.count()) {
    await range.evaluate((el, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(value));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, DURATION);
    await sleep(350);
    out.duration_field = await range.inputValue();
  } else out.duration_field = null;
  // select the installed adapter via the LoRA card picker
  await unfoldCard(page, 'LoRA');
  let picked = false;
  const add = page.locator('button[aria-haspopup="menu"]').filter({ hasText: /添加 LoRA/ }).first();
  if (await add.count()) {
    await add.click();
    await sleep(600);
    const option = page.locator('[role="menuitemradio"], [role="menuitem"]').filter({ hasText: adapterName }).first();
    if (await option.count()) { await option.click(); picked = true; await sleep(800); }
  }
  out.adapter_picked = picked;
  const styleAfterPick = await page.locator('[data-create-field="style"]').inputValue();
  out.style_after_pick = styleAfterPick;
  out.trigger_auto_inserted = styleAfterPick.includes(trigger);
  if (!out.trigger_auto_inserted) {
    await page.locator('[data-create-field="style"]').fill(`${trigger}, ${styleAfterPick}`);
    await sleep(300);
    out.trigger_added_manually = true;
  }
  out.style_contains_trigger = (await page.locator('[data-create-field="style"]').inputValue()).includes(trigger);
  await page.screenshot({ path: path.join(CORPUS, 'reports', `regress-${tag}-before.png`), fullPage: true });
  const startBtn = page.locator('button').filter({ hasText: /^创作$/ });
  let clicked = false;
  const count = await startBtn.count();
  for (let i = 0; i < count; i++) {
    const box = await startBtn.nth(i).boundingBox().catch(() => null);
    if (box && box.width > 300) { await startBtn.nth(i).click(); clicked = true; break; }
  }
  out.clicked = clicked;
  for (let i = 0; i < 30 && posts.length === 0; i++) await sleep(1000);
  out.post = posts[posts.length - 1] || null;
  if (!out.post) throw new Error('no POST /v1/music/jobs captured');
  out.job_id = out.post.body.id;
  out.post_status = out.post.status;
  console.log('POST', out.post_status, out.job_id, JSON.stringify(out.post.request));
  let job = null;
  const deadline = Date.now() + 15 * 60 * 1000;
  while (Date.now() < deadline) {
    const r = await fetch(`${API}/v1/music/jobs/${out.job_id}`).then((x) => x.json()).catch(() => null);
    job = r;
    if (job && ['completed', 'failed', 'error', 'cancelled'].includes(job.status)) break;
    await sleep(3000);
  }
  out.job = job ? { status: job.status, error: job.error || job.message || null, song_id: job.song?.id || job.songs?.[0] || job.song_id || job.songId || null, duration_seconds: job.duration_seconds ?? null, phase: job.phase || null } : null;
  console.log('JOB', JSON.stringify(out.job));
  await sleep(1500);
  if (job && job.status === 'completed') {
    const lib = await fetch(`${API}/v1/library/songs`).then((r) => r.json()).catch(() => []);
    const songs = Array.isArray(lib) ? lib : lib.songs || [];
    const song = songs.find((s) => s.id === out.job.song_id) || songs.find((s) => s.title === title) || null;
    if (song) {
      const audio = song.audio_path;
      out.song = {
        id: song.id, title: song.title, audio_path: audio, audio_exists: Boolean(audio && existsSync(audio)),
        duration_seconds: song.metadata?.duration_seconds ?? null, source: song.source ?? null,
        adapters: song.generation_settings?.adapters ?? song.adapters ?? null,
        generation_settings: { seed: song.generation_settings?.seed, lm_seed: song.generation_settings?.lm_seed, style: song.generation_settings?.style, output_format: song.generation_settings?.output_format },
        tags: [...new Set((song.lyrics || '').match(/\[[^\]]+\]/g) || [])].map((x) => x.slice(1, -1)),
      };
      if (out.song.audio_exists) {
        try {
          const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', audio], { encoding: 'utf8' }));
          const s = (probe.streams || []).find((x) => x.codec_type === 'audio') || {};
          out.ffprobe = { codec_name: s.codec_name, sample_rate: Number(s.sample_rate), channels: Number(s.channels), duration: Number(probe.format?.duration || s.duration || 0), size: Number(probe.format?.size || 0) };
        } catch (e) { out.ffprobe_error = String(e.message); }
      }
      out.section_tags_in_prompt = expectedTags;
    }
  }
  await page.screenshot({ path: path.join(CORPUS, 'reports', `regress-${tag}-after.png`), fullPage: true });
  out.page_errors = errors;
  out.finished_at = new Date().toISOString();
  writeFileSync(path.join(CORPUS, 'reports', `regress-${tag}.json`), JSON.stringify(out, null, 2));
  console.log(JSON.stringify({ status: out.job?.status, duration: out.ffprobe?.duration, codec: out.ffprobe?.codec_name, audio: out.song?.audio_path, tags: out.song?.tags, errors }));
  await browser.close();
})().catch((e) => { console.error('ERR', e.stack || e.message); process.exit(1); });
