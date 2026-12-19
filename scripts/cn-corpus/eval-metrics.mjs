#!/usr/bin/env node
// Objective metrics for a generation-eval run: success rate, duration deviation, section
// coverage, ASR literal CER, rough vocal presence and PCM fingerprint anti-copy check.
// Usage: node scripts/cn-corpus/eval-metrics.mjs --tag base [--prompts eval/prompts.json]
//        [--asr] [--corpus-hashes reports/corpus-pcm-hashes.json]
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';

const args = process.argv.slice(2);
const arg = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const tag = arg('--tag', 'base');
const promptFile = path.resolve(CORPUS, arg('--prompts', 'eval/prompts.json'));
const runAsr = args.includes('--asr');
const corpusHashFile = arg('--corpus-hashes', path.join(CORPUS, 'reports', 'corpus-pcm-hashes.json'));
const WHISPER = 'D:/Users/76082/Documents/DevSpace/tools/whisper/Release/whisper-cli.exe';
const MODEL = 'D:/Users/76082/Documents/DevSpace/tools/whisper/ggml-small-q5_1.bin';
const TMP = 'D:/tmp/gen-eval-asr';
mkdirSync(TMP, { recursive: true });
const dir = path.join(CORPUS, 'reports', 'gen-eval', tag);
const asrDir = path.join(dir, 'asr');
mkdirSync(asrDir, { recursive: true });
const prompts = new Map(JSON.parse(readFileSync(promptFile, 'utf8')).map((p) => [p.id, p]));
const records = [];
const genFile = path.join(dir, 'gen.jsonl');
if (existsSync(genFile)) {
  for (const line of readFileSync(genFile, 'utf8').split('\n')) if (line.trim()) { try { records.push(JSON.parse(line)); } catch {} }
}
const normZh = (t) => (String(t).match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || []).join('');
const normAny = (t) => (String(t).toLowerCase().match(/\p{L}/gu) || []).join('');
const lev = (a, b) => {
  const m = a.length, n = b.length;
  if (!m || !n) return Math.max(m, n);
  const d = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= n; j++) { const tmp = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; } }
  return d[n];
};
const body = (lyrics) => String(lyrics || '').split('\n').filter((l) => l.trim() && !l.trim().startsWith('[')).join('\n');
const tagsOf = (lyrics) => [...new Set((String(lyrics || '').match(/\[[^\]]+\]/g) || []).map((x) => x.slice(1, -1).replace(/\s*\d+$/, '').trim()))].sort();
const pcmHash = (file) => {
  try {
    const buf = execFileSync('ffmpeg', ['-v', 'error', '-i', file, '-t', '90', '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { maxBuffer: 256 * 1024 * 1024 });
    return createHash('sha256').update(buf).digest('hex');
  } catch { return null; }
};
const probe = (file) => {
  try {
    const js = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' }));
    const s = (js.streams || []).find((x) => x.codec_type === 'audio') || {};
    return { duration: Number(js.format?.duration || s.duration || 0), codec: s.codec_name || '', sample_rate: Number(s.sample_rate || 0), channels: Number(s.channels || 0), size: Number(js.format?.size || 0) };
  } catch { return null; }
};
let corpusHashes = null;
if (existsSync(corpusHashFile)) { try { corpusHashes = JSON.parse(readFileSync(corpusHashFile, 'utf8')); } catch {} }
const out = [];
for (const rec of records) {
  const prompt = prompts.get(rec.id) || {};
  const song = rec.song || null;
  const audio = song?.audio_path || rec.audio_path || null;
  const exists = Boolean(audio && existsSync(audio));
  const info = exists ? probe(audio) : null;
  const genLyrics = song?.lyrics || '';
  const expectedTags = tagsOf(prompt.lyrics || '');
  const gotTags = tagsOf(genLyrics);
  const covered = expectedTags.length ? expectedTags.filter((t) => gotTags.includes(t)).length / expectedTags.length : null;
  const durationActual = info?.duration ?? song?.duration_seconds ?? null;
  const row = {
    id: rec.id, category: prompt.category || rec.category, language: prompt.language || rec.language,
    job_status: rec.job?.status || null, post_status: rec.post?.status || null, job_id: rec.job_id || null,
    song_id: song?.id || null, audio_path: audio, audio_exists: exists,
    requested_duration: prompt.duration_seconds ?? rec.duration_seconds_requested,
    actual_duration: durationActual !== null ? Math.round(durationActual * 100) / 100 : null,
    duration_error: durationActual !== null && (prompt.duration_seconds ?? rec.duration_seconds_requested) ? Math.round((durationActual - (prompt.duration_seconds ?? rec.duration_seconds_requested)) * 100) / 100 : null,
    expected_sections: expectedTags, generated_sections: gotTags, section_coverage: covered,
    codec: info?.codec || null, sample_rate: info?.sample_rate || null, channels: info?.channels || null,
    adapters: song?.adapters || null, seed: song?.seed ?? rec.seed_requested,
  };
  if (exists) {
    row.pcm_sha256 = pcmHash(audio);
    if (corpusHashes) {
      const match = Object.entries(corpusHashes.byPcmHash || {}).find(([, list]) => Array.isArray(list) ? list.includes(row.pcm_sha256) : list === row.pcm_sha256);
      row.corpus_pcm_match = match ? match[0] : null;
    }
  }
  if (runAsr && exists) {
    const cached = path.join(asrDir, `${rec.id}.txt`);
    let text = existsSync(cached) ? readFileSync(cached, 'utf8').trim() : null;
    if (text === null) {
      const wav = path.join(TMP, `${tag}-${rec.id}.wav`);
      const base = path.join(TMP, `${tag}-${rec.id}`);
      execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', audio, '-ac', '1', '-ar', '16000', wav]);
      const langName = String(prompt.language || rec.language || '').toLowerCase();
      const whLang = /english/.test(langName) ? 'en' : /japanese/.test(langName) ? 'ja' : /spanish/.test(langName) ? 'es' : 'zh';
      execFileSync(WHISPER, ['-m', MODEL, '-f', wav, '-l', whLang, '-otxt', '-of', base], { stdio: 'ignore' });
      text = readFileSync(base + '.txt', 'utf8').trim();
      writeFileSync(cached, text);
      try { execFileSync('rm', ['-f', wav, base + '.txt']); } catch {}
    }
    row.asr_transcript = text.slice(0, 500);
    const zh = /mandarin|cantonese|hokkien|hakka|chinese/i.test(String(prompt.language || rec.language || ''));
    const norm = zh ? normZh : normAny;
    const ref = norm(body(prompt.lyrics || ''));
    const hyp = norm(text);
    row.asr_cer = ref.length ? Math.round((lev(ref, hyp) / ref.length) * 10000) / 10000 : null;
    row.asr_ref_chars = ref.length; row.asr_hyp_chars = hyp.length;
    row.vocal_present_rough = hyp.length >= 8;
  }
  out.push(row);
}
const completed = out.filter((r) => r.job_status === 'completed' && r.audio_exists);
const durations = out.map((r) => r.duration_error).filter((x) => typeof x === 'number');
const actuals = completed.map((r) => r.actual_duration).filter((x) => typeof x === 'number');
const ceilingHits = out.filter((r) => r.requested_duration && typeof r.actual_duration === 'number' && r.actual_duration >= r.requested_duration - 0.05).length;
const cers = out.map((r) => r.asr_cer).filter((x) => typeof x === 'number');
const coverages = completed.map((r) => r.section_coverage).filter((x) => typeof x === 'number');
const summary = {
  tag, prompts: prompts.size, records: out.length, completed: completed.length,
  success_rate: out.length ? Math.round((completed.length / out.length) * 1000) / 10 : 0,
  duration_error_mean_abs: durations.length ? Math.round((durations.reduce((s, x) => s + Math.abs(x), 0) / durations.length) * 100) / 100 : null,
  duration_error_max_abs: durations.length ? Math.max(...durations.map(Math.abs)) : null,
  actual_duration_mean: actuals.length ? Math.round((actuals.reduce((s, x) => s + x, 0) / actuals.length) * 100) / 100 : null,
  actual_duration_min: actuals.length ? Math.min(...actuals) : null,
  actual_duration_max: actuals.length ? Math.max(...actuals) : null,
  ceiling_hits: ceilingHits,
  section_coverage_mean: coverages.length ? Math.round((coverages.reduce((s, x) => s + x, 0) / coverages.length) * 1000) / 1000 : null,
  asr_cer_mean: cers.length ? Math.round((cers.reduce((s, x) => s + x, 0) / cers.length) * 10000) / 10000 : null,
  vocal_present_rough: out.filter((r) => r.vocal_present_rough).length,
  pcm_matches_in_corpus: out.filter((r) => r.corpus_pcm_match).length,
};
writeFileSync(path.join(dir, 'metrics.json'), JSON.stringify({ generated_at: new Date().toISOString(), summary, records: out }, null, 2));
console.log(JSON.stringify(summary, null, 2));
