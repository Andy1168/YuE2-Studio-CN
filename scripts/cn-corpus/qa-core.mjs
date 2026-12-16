#!/usr/bin/env node
// Automated QA pre-screen for the 330-song Core corpus: two Val songs per style pack
// (66 songs) transcribed with whisper.cpp (small, zh) and compared as literal CJK CER
// against the stored lyrics. Writes reports/qa-core.json, updates reports/qa.md and
// emits a human-listening sheet reports/qa-listening.csv (user verdicts left blank).
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import { fileURLToPath } from 'node:url';

const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WHISPER = 'D:/Users/76082/Documents/DevSpace/tools/whisper/Release/whisper-cli.exe';
const MODEL = 'D:/Users/76082/Documents/DevSpace/tools/whisper/ggml-small-q5_1.bin';
const TMP = 'D:/tmp/qa-core-asr';
fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(path.join(CORPUS, 'reports', 'qa-core-asr'), { recursive: true });

const selected = JSON.parse(fs.readFileSync(path.join(CORPUS, 'registry', 'selected.json'), 'utf8'));
const packsDoc = JSON.parse(fs.readFileSync(path.join(HERE, 'packs.json'), 'utf8'));
const packNames = Object.fromEntries(packsDoc.packs.map((p) => [p.id, p.name]));
const norm = (t) => (String(t).match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || []).join('');
const lev = (a, b) => {
  const m = a.length, n = b.length;
  const d = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= n; j++) { const tmp = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; } }
  return d[n];
};

const sample = [];
for (const pack of packsDoc.packs) {
  const slugs = selected.by_pack[pack.id]?.val || [];
  for (const slug of slugs.slice(0, 2)) sample.push({ pack: pack.id, slug });
}
console.log('qa samples', sample.length);

const results = [];
for (const { pack, slug } of sample) {
  const meta = JSON.parse(fs.readFileSync(path.join(CORPUS, 'songs', slug, 'normalized', 'meta.json'), 'utf8'));
  const wav = path.join(CORPUS, 'songs', slug, 'normalized', 'audio.wav');
  const w16 = path.join(TMP, `${slug}.wav`);
  const base = path.join(TMP, slug);
  if (!fs.existsSync(wav)) { console.log('MISSING WAV', slug); continue; }
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-ac', '1', '-ar', '16000', w16]);
  cp.execFileSync(WHISPER, ['-m', MODEL, '-f', w16, '-l', 'zh', '-otxt', '-of', base], { stdio: 'ignore' });
  const txt = fs.readFileSync(base + '.txt', 'utf8').trim();
  fs.writeFileSync(path.join(CORPUS, 'reports', 'qa-core-asr', `${slug}.txt`), txt);
  const lyrics = fs.readFileSync(path.join(CORPUS, 'songs', slug, 'normalized', 'lyrics.txt'), 'utf8');
  const ref = norm(lyrics.split('\n').filter((l) => l.trim() && !l.trim().startsWith('[')).join(''));
  const hyp = norm(txt);
  const cer = hyp.length ? lev(ref, hyp) / Math.max(ref.length, 1) : 1;
  const rec = {
    pack, pack_name: packNames[pack], slug, title: meta.title, artist: meta.artist,
    language_tag: meta.language_tag, duration: meta.duration_sec, lines: meta.lyric_lines,
    tags: (meta.section_tags || []).join('/'), ref_chars: ref.length, hyp_chars: hyp.length,
    cer: Math.round(cer * 100) / 100, transcript: txt.replace(/\n/g, ' / ').slice(0, 320),
    wav_path: wav, human_verdict: '', human_notes: '',
  };
  results.push(rec);
  fs.writeFileSync(path.join(CORPUS, 'reports', 'qa-core.json'), JSON.stringify(results, null, 2));
  console.log(pack, slug, 'CER', rec.cer);
  fs.rmSync(w16, { force: true });
  fs.rmSync(base + '.txt', { force: true });
}

const csv = ['pack,pack_name,slug,title,artist,language_tag,duration_sec,lyric_lines,wav_path,asr_cer,听感_咬字/语言,听感_唱腔/无AI味,结论(通过/剔除),备注'];
const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
for (const r of results) csv.push([r.pack, r.pack_name, r.slug, r.title, r.artist, r.language_tag, Math.round(r.duration), r.lines, r.wav_path, r.cer, '', '', '', ''].map(esc).join(','));
fs.writeFileSync(path.join(CORPUS, 'reports', 'qa-listening.csv'), csv.join('\n') + '\n');

let md = '# 语料抽检记录（机器代理 + 用户回听待办）\n\n';
md += `- 语料集：CN-语料-Core，33 包×10 首 = 330 首（Train 6 / Val 2 / Test 2 每包），validate 330/330 通过。\n`;
md += `- 机器代理预筛：每包 2 首 Val 歌（共 ${results.length} 首）用 whisper.cpp（ggml-small-q5_1，zh）转写，与逐行歌词的汉字字面 CER 比对；脚本 \`scripts/cn-corpus/qa-core.mjs\`。\n`;
md += `- **局限（不能代签）**：CER 只证明大致唱出这段词；咬字/语言准确度/唱腔/无 AI 味需用户回听。回听表见 \`reports/qa-listening.csv\`（每包 2 首，结论列留空待用户填写）；不合格剔除并补采后替换。\n\n`;
md += '| 包 | slug | 曲目 / 歌手 | 语言 | 时长s | 行数 | 标签 | ASR CER | 代理结论 |\n|---|---|---|---|---|---|---|---|---|\n';
for (const r of results) md += `| ${r.pack} ${r.pack_name} | ${r.slug} | ${r.title} / ${r.artist} | ${r.language_tag} | ${Math.round(r.duration)} | ${r.lines} | ${r.tags} | ${r.cer} | ${r.cer <= 0.75 ? '按词唱出（仍需人耳）' : '方言/唱腔高错字，需人耳复核'} |\n`;
md += '\n## 用户回听（进行中 / 待用户反馈）\n\n';
md += '- 表单：`reports/qa-listening.csv`（66 首：每包 2 首 Val 歌）。\n';
md += '- 判定项：咬字/语言、唱腔、无 AI 味；不合格 → `excluded.jsonl` 记录原因并补采替换。\n';
md += '- 当前状态：**机器代理预筛已完成；用户回听尚未回收**，本报告不冒充人工抽检结论。\n\n';
md += '## 逐首 ASR 摘录（节选）\n\n';
for (const r of results.slice(0, 12)) md += `- **${r.pack} ${r.slug}**（${r.title}）CER ${r.cer}：${r.transcript.slice(0, 180)}\n`;
fs.writeFileSync(path.join(CORPUS, 'reports', 'qa.md'), md);
console.log('WROTE reports/qa.md qa-core.json qa-listening.csv', results.length);
