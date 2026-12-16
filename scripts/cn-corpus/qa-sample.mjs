// Automated QA proxy for the pilot corpus: samples ~20% of the 70 selected songs with at
// least 2 per language bucket, transcribes each with whisper.cpp (small, zh) and compares
// the recognised CJK characters with the stored lyric lines. Writes reports/qa.md plus the
// ASR transcripts under reports/qa-asr/. Human listening is still required for timbre and
// dialect accuracy; this proxy only checks that the audio sings the stored words.
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';

const CORPUS = 'E:/YuE2Studio/research/cn-corpus';
const WHISPER = 'D:/Users/76082/Documents/DevSpace/tools/whisper/Release/whisper-cli.exe';
const MODEL = 'D:/Users/76082/Documents/DevSpace/tools/whisper/ggml-small-q5_1.bin';
const TMP = 'D:/tmp/qa-asr';
fs.mkdirSync(TMP, { recursive: true });
fs.mkdirSync(path.join(CORPUS, 'reports', 'qa-asr'), { recursive: true });

const corpus = fs.readFileSync(path.join(CORPUS, 'registry', 'corpus.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const selected = JSON.parse(fs.readFileSync(path.join(CORPUS, 'registry', 'selected.json'), 'utf8'));
const bucketOf = new Map();
for (const [qk, slugs] of Object.entries(selected.by_bucket)) for (const s of slugs) bucketOf.set(s, qk);
const langGroup = (qk) => qk === 'yue' ? '粤语' : qk === 'mn' ? '闽南语' : qk === 'hak' ? '客家' : qk === 'dia' ? '其他方言' : qk === 'minz' ? '少数民族' : '普通话';
const groups = new Map();
for (const row of corpus) {
  const g = langGroup(bucketOf.get(row.slug) || '');
  if (!groups.has(g)) groups.set(g, []);
  groups.get(g).push(row);
}
const sample = [];
for (const [g, rows] of groups) {
  const need = g === '普通话' ? 4 : 2;
  const sorted = [...rows].sort((a, b) => a.slug.localeCompare(b.slug));
  const picks = [];
  for (let i = 0; i < need && i < sorted.length; i++) {
    const idx = Math.floor((i + 0.5) * sorted.length / Math.max(need, 1));
    picks.push(sorted[Math.min(idx, sorted.length - 1)]);
  }
  for (const p of picks) if (!sample.find((x) => x.slug === p.slug)) sample.push({ ...p, langGroup: g });
}
function norm(t) { return (String(t).match(/[\u3400-\u4dbf\u4e00-\u9fff]/g) || []).join(''); }
function lev(a, b) {
  const m = a.length, n = b.length;
  const d = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= n; j++) { const tmp = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; } }
  return d[n];
}
const results = [];
for (const row of sample) {
  const wav = path.join(CORPUS, 'songs', row.slug, 'normalized', 'audio.wav');
  const w16 = path.join(TMP, row.slug + '.wav');
  const base = path.join(TMP, row.slug);
  cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-ac', '1', '-ar', '16000', w16]);
  cp.execFileSync(WHISPER, ['-m', MODEL, '-f', w16, '-l', 'zh', '-otxt', '-of', base], { stdio: 'ignore' });
  const txt = fs.readFileSync(base + '.txt', 'utf8').trim();
  fs.writeFileSync(path.join(CORPUS, 'reports', 'qa-asr', row.slug + '.txt'), txt);
  const lyrics = fs.readFileSync(path.join(CORPUS, 'songs', row.slug, 'normalized', 'lyrics.txt'), 'utf8');
  const ref = norm(lyrics.split('\n').filter((l) => l.trim() && !l.trim().startsWith('[')).join(''));
  const hyp = norm(txt);
  const cer = hyp.length ? lev(ref, hyp) / Math.max(ref.length, 1) : 1;
  const rec = { slug: row.slug, langGroup: row.langGroup, bucket: row.bucket, title: row.title, artist: row.artist, duration: row.duration_sec, lines: row.lyric_lines, tags: row.section_tags.join('/'), refChars: ref.length, hypChars: hyp.length, cer: Math.round(cer * 100) / 100, transcript: txt.replace(/\n/g, ' / ').slice(0, 260) };
  results.push(rec);
  console.log(row.slug, 'CER', rec.cer, 'ref', ref.length, 'hyp', hyp.length);
  fs.writeFileSync(path.join(CORPUS, 'reports', 'qa-sample.json'), JSON.stringify(results, null, 2));
  fs.rmSync(w16, { force: true });
}
let md = '# 语料人工抽检记录（机器代理 + 待人工回听）\n\n';
md += '- 抽样：70 首中 ' + sample.length + ' 首（约 20%），按语言桶分层：普通话 4、粤语 2、闽南语 2、客家 2、其他方言 2、少数民族 2。\n';
md += '- 机器代理核对：whisper.cpp（ggml-small-q5_1，zh）转写 vs 语料 lyrics 的汉字字面 CER；歌词行数/段落标签/元数据自检。\n';
md += '- **局限**：ASR 字面 CER 受同音字、方言发音和普通话转写影响，只能证明「大致在唱这段词」；人声质感、咬字/方言准确度、无 AI 味需真人回听，本表不替代最终盲听。\n\n';
md += '| slug | 语言桶 | 曲目/歌手 | 时长s | 歌词行 | 段落标签 | ASR CER | ASR 字数/参考 | 代理结论 |\n|---|---|---|---|---|---|---|---|---|\n';
for (const r of results) md += `| ${r.slug} | ${r.langGroup} | ${r.title} / ${r.artist} | ${Math.round(r.duration)} | ${r.lines} | ${r.tags} | ${r.cer} | ${r.hypChars}/${r.refChars} | ${r.cer <= 0.75 ? '按词唱出' : '需人工回听复核'} |\n`;
md += '\n## 逐首 ASR 摘录\n\n';
for (const r of results) md += `- **${r.slug}**（${r.title}）CER ${r.cer}：${r.transcript}\n`;
md += '\n## 待办（不能代签）\n\n- 真人回听 14 首抽检样本与全部方言/戏曲样本；不合格者移入 excluded.jsonl 并补采。\n- 最终模型盲听按 `eval/prompts.json` 16 对进行，结果写 `reports/listening-*.csv`。\n';
fs.writeFileSync(path.join(CORPUS, 'reports', 'qa.md'), md);
console.log('WROTE reports/qa.md', results.length, 'samples');
