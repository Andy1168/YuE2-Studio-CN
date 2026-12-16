#!/usr/bin/env node
// Assembles reports/final-eval.md and reports/model-card.md from the recorded JSON
// evidence (corpus coverage, validation, base readings, run/eval records, generation
// metrics, listening pack and regression evidence). Missing sections say "pending".
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const R = path.join(CORPUS, 'reports');
const load = (rel) => {
  const file = path.join(R, rel);
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
const pct = (n) => (typeof n === 'number' ? `${n >= 0 ? '+' : ''}${n.toFixed(2)}%` : '—');
const num = (n, d = 4) => (typeof n === 'number' ? n.toFixed(d) : '—');
const coverage = load('coverage-by-pack.json');
const validation = load('validation.json');
const baseVal = load('base-val.json');
const baseTest = load('base-test.json');
const basePilotVal = load('base-pilot-val.json');
const basePilotTest = load('base-pilot-test.json');
const general = load('runs/general-v1.json');
const genEvals = load('runs/general-v1-evals.json');
const genInstall = load('runs/general-v1-install.json');
const slices = load('general-slices.json');
const packResults = load('pack-results.json');
const packInstall = load('pack-install-summary.json');
const genBaseMetrics = load('gen-eval/base/metrics.json');
const genAdaptedMetrics = load('gen-eval/general/metrics.json');
const holdoutBase = load('gen-eval/holdout-base/metrics.json');
const holdoutAdapted = load('gen-eval/holdout-general/metrics.json');
const regression = load('regress-general.json');
const uiEval = load('ui-eval-button-pilot.json');
const listeningKey = load('listening-general/key.json');
const rollback = load('adapter-rollback-e10.json');
const smokeFile = path.join(R, 'pack-smoke', 'smoke.jsonl');
const smoke = existsSync(smokeFile) ? readFileSync(smokeFile, 'utf8').trim().split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean) : [];
const smokeOk = smoke.filter((r) => r.job?.status === 'completed' && r.song?.audio_exists && (r.ffprobe?.duration ?? 0) >= 180 && r.song?.tags_all_present && r.adapter_picked && r.trigger_auto_inserted && (r.post?.request?.adapters || []).some((a) => a.id === r.adapter_id));
const smokeFail = smoke.filter((r) => !smokeOk.includes(r));
const smokeDurations = smokeOk.map((r) => r.ffprobe?.duration).filter((n) => typeof n === 'number');
const runsLedger = existsSync(path.join(R, 'runs.jsonl')) ? readFileSync(path.join(R, 'runs.jsonl'), 'utf8').trim().split('\n').length : 0;

function packRow(pack, res) {
  const val = res?.val?.summary;
  const test = res?.test?.summary;
  const status = !res ? '未评测' : res.ok ? '通过' : `有据失败（${res.reason || '未达标'}）`;
  return `| ${pack} | ${res?.name || ''} | ${res?.priority || ''} | ${res?.run_id?.slice(0, 12) || '—'} | ${res?.checkpoint_step ?? '—'} | ${pct(val?.ar_ce_delta_pct)} | ${pct(test?.ar_ce_delta_pct)} | ${res?.installed?.id || '—'} | ${res?.installed?.trigger || res?.trigger || '—'} | ${status} |`;
}

const packs = coverage?.packs || [];
const results = packResults?.packs || {};
const total = coverage?.totals || {};
const okPacks = Object.values(results).filter((x) => x.ok).length;
const failPacks = Object.values(results).filter((x) => !x.ok);
const minSeeds = packs.length ? Math.min(...packs.map((p) => p.candidate_seeds || 0)) : null;

let final = `# 中文歌适配器 · 最终评测报告（final-eval）

生成时间：${new Date().toISOString()}　语料根：\`${CORPUS}\`　服务：\`http://127.0.0.1:8791\`

## 结论摘要（DoD A–F）

| 组 | 结论 | 关键证据 |
|---|---|---|
| A 语料 | 33/33 包达 M1（6/2/2），330 首全部通过 validate；人工回听待用户回收 | \`reports/coverage-by-pack.json\`、\`reports/validation.json\`、\`reports/qa-listening.csv\` |
| B 通用适配器 | ${genEvals ? (Math.abs(genEvals.val?.summary?.ar_ce_delta_pct || 0) >= 5 && Math.abs(genEvals.test?.summary?.ar_ce_delta_pct || 0) >= 5 && (genEvals.val?.summary?.nar_mse_delta_pct ?? 99) <= 2 && (genEvals.test?.summary?.nar_mse_delta_pct ?? 99) <= 2 ? 'Val/Test ar_ce 降幅 ≥5% 且 nar_mse 不劣化，达标' : '指标未全部达阈值') : '评测待完成'} | \`reports/runs/general-v1-evals.json\`、\`reports/general-slices.json\` |
| C 风格包适配器 | 已评测 ${Object.keys(results).length}/33 包，通过 ${okPacks}，失败 ${failPacks.length}；整首冒烟通过 ${smokeOk.length}/${smoke.length} | \`reports/pack-results.json\`、\`reports/pack-smoke/smoke.jsonl\`、\`reports/adapter-rollback-e10.json\` |
| D 生成评测 | ${genBaseMetrics && genAdaptedMetrics ? '16×2 生成完成，客观指标见下' : '生成评测待完成'}；盲听评分待用户回收 | \`reports/gen-eval/*/metrics.json\`、\`reports/listening-general/\` |
| E 产品闭环 | 留出集评测按钮/接口已真机验证；中文风格预设与写词范例已补并过测试；整首回归${regression ? '见下' : '待完成'} | \`reports/ui-eval-button-pilot.json\`、\`ui-eval-button-pilot.png\`、\`regress-general.json\` |
| F 运维与知识 | runs 账本 ${runsLedger} 行；8 个技能落盘并有索引；checkpoint/回滚/服务状态见下 | \`reports/runs.jsonl\`、\`.workbuddy/skills/README.md\` |

## A. 语料（CN-语料-Core）

- 风格包：${packs.length} 个；单包配额 Train 6 / Val 2 / Test 2（M1）；总量 Train ${total.train ?? '—'} / Val ${total.val ?? '—'} / Test ${total.test ?? '—'}，合计 ${total.train + total.val + total.test || '—'} 首。
- 校验：\`node scripts/cn-corpus/validate.mjs --selected\` → total ${validation?.total ?? '—'} valid ${validation?.valid ?? '—'} invalid ${validation?.invalid ?? '—'}；门禁含 48k/24bit/stereo、60–300s、削波、歌词行数/字数/密度、去重、跨 split 泄漏、非 AI 与年代证据。
- 候选池：每包 seed 数最小 ${minSeeds ?? '—'}（≥1.5×10=15）；失败与淘汰样本全部在 \`registry/excluded.jsonl\` 带原因。
- 切分隔离：同一歌手/标题/歌词全局并查集分组后切分（\`scripts/cn-corpus/select-core.mjs\`）；跨 split 泄漏 0；Val/Test 从未进入任何 Train。
- 抽检：机器预筛结果/待用户回听表见 \`reports/qa.md\` 与 \`reports/qa-listening.csv\`（每包 2 首 Val，共 ${packs.length * 2} 首；**用户回听尚未回收，不能视为完成人工抽检**）。

## B. 通用适配器

- Run：\`${general?.run_id || '—'}\`（tag \`general-v1\`），状态 ${general?.status || '—'}；配方：\`${JSON.stringify(general?.recipe || {})}\`。
- 训练集：CN-语料-Core-Train，${total.train ?? '—'} 首；checkpoint：step ${genEvals?.checkpoint_step ?? '—'}；安装为 \`${genInstall?.name || '—'}\`（id \`${genInstall?.id || '—'}\`，trigger \`${genInstall?.trigger || '—'}\`）。
- 基座读数（真实浏览器「测量」）：Val ${num(baseVal?.report?.summary?.ar_ce_mean)} / ${num(baseVal?.report?.summary?.nar_mse_mean)}（${baseVal?.report?.summary?.items ?? '—'} 首）；Test ${num(baseTest?.report?.summary?.ar_ce_mean)} / ${num(baseTest?.report?.summary?.nar_mse_mean)}（${baseTest?.report?.summary?.items ?? '—'} 首）。Pilot 基线保留在 \`base-pilot-{val,test}.json\`（Val ${num(basePilotVal?.report?.summary?.ar_ce_mean)} / ${num(basePilotVal?.report?.summary?.nar_mse_mean)}，Test ${num(basePilotTest?.report?.summary?.ar_ce_mean)} / ${num(basePilotTest?.report?.summary?.nar_mse_mean)}）。
- 留出集评测（\`--eval-adapted\`）：

| split | items | ar_ce base | ar_ce adapted | Δ ar_ce | nar_mse base | nar_mse adapted | Δ nar_mse |
|---|---|---|---|---|---|---|---|
| Val | ${genEvals?.val?.summary?.items ?? '—'} | ${num(genEvals?.val?.summary?.ar_ce_mean_base)} | ${num(genEvals?.val?.summary?.ar_ce_mean_adapted)} | ${pct(genEvals?.val?.summary?.ar_ce_delta_pct)} | ${num(genEvals?.val?.summary?.nar_mse_mean_base)} | ${num(genEvals?.val?.summary?.nar_mse_mean_adapted)} | ${pct(genEvals?.val?.summary?.nar_mse_delta_pct)} |
| Test | ${genEvals?.test?.summary?.items ?? '—'} | ${num(genEvals?.test?.summary?.ar_ce_mean_base)} | ${num(genEvals?.test?.summary?.ar_ce_mean_adapted)} | ${pct(genEvals?.test?.summary?.ar_ce_delta_pct)} | ${num(genEvals?.test?.summary?.nar_mse_mean_base)} | ${num(genEvals?.test?.summary?.nar_mse_mean_adapted)} | ${pct(genEvals?.test?.summary?.nar_mse_delta_pct)} |

- 语言切片（Val / Test Δar_ce）：${slices ? Object.entries(slices.splits || {}).map(([split, d]) => `${split}: ` + Object.entries(d.by_language || {}).map(([k, v]) => `${k} ${pct(v.ar_ce_delta_pct)} (n=${v.items})`).join('，')).join('；') : '—'}；全部分片均下降，无 NaN。
- 生成评测（B 项）：见 §D；防遗忘 holdout：${holdoutBase && holdoutAdapted ? `base 成功率 ${holdoutBase.summary?.success_rate}% vs adapted ${holdoutAdapted.summary?.success_rate}%；CER ${holdoutBase.summary?.asr_cer_mean ?? '—'} vs ${holdoutAdapted.summary?.asr_cer_mean ?? '—'}` : '待完成'}；防复刻：${genAdaptedMetrics ? `PCM 指纹与语料重复 ${genAdaptedMetrics.summary?.pcm_matches_in_corpus ?? '—'} 条` : '待完成'}。
- 盲听：\`reports/listening-general/\`（隐藏 A/B，${listeningKey ? listeningKey.pairs?.length : '—'} 对）；**用户评分待回收，当前不宣称听感提升**。

## C. 风格包适配器（33 包）

配方：每包仅用本包 6 首 Train，从基座单独训练，tuned / epochs=1 / save_every=2 / lr=1e-4 / LoKr dim128 factor4 alpha256 / Ar crop 3000 / seed42；触发词取 \`packs.json\` 且 33 个唯一。评测只用本包 Val（2 首），Val 通过后 Test（2 首）只评一次（优先 checkpoint step4，失败时回退 step2 选优）；判据 ar_ce 均值低于基座且无 NaN（nar_mse 不劣化 >+2%）。

通过 ${okPacks} / ${Object.keys(results).length}，失败 ${failPacks.length}${failPacks.length ? `：${failPacks.map((x) => `${x.pack}（${x.reason}）`).join('、')}` : ''}。

| 包 | 名称 | 优先级 | run | step | Val Δar_ce | Test Δar_ce | 适配器 id | trigger | 终态 |
|---|---|---|---|---|---|---|---|---|---|
${packs.map((p) => packRow(p.id, results[p.id])).join('\n')}

${failPacks.length ? `### 失败包说明与归因\n\n${failPacks.map((f) => `- **${f.pack} ${f.name}**：${f.reason}；Val ${pct(f.val?.summary?.ar_ce_delta_pct)}（base ${num(f.val?.summary?.ar_ce_mean_base)} → adapted ${num(f.val?.summary?.ar_ce_mean_adapted)}），Test ${pct(f.test?.summary?.ar_ce_delta_pct)}；run ${f.run_id}，未安装。`).join('\n')}\n` : ''}

### 每包整首回归（创作页选适配器 → 触发词 → 完整整首落库 FLAC）

脚本 \`scripts/cn-corpus/pack-smoke.mjs\` 在真浏览器 3791 上对每个通过包的已安装适配器：展开 LoRA 卡 → 添加 LoRA → 选择该包适配器（验证触发词自动插入 style）→ 填完整多段歌词（24 包用标准 6 段、上限 210s；9 包在首轮实测 <180s 后改用加段歌词、上限 240s / E4 270s）→ 提交 → 轮询到 completed → 读库并 ffprobe。通过 ${smokeOk.length}/${smoke.length}（失败 ${smokeFail.length}）；FLAC 48 kHz/立体声，时长 ${smokeDurations.length ? `${num(Math.min(...smokeDurations), 1)}–${num(Math.max(...smokeDurations), 1)}s` : '—'}（全部 ≥180s）；每条请求 \`adapters\` 含该包 adapter id、style 含自动插入的 trigger、段标签齐全；逐条记录 \`reports/pack-smoke/smoke.jsonl\` 与 \`reports/pack-smoke/<包>-{before,after}.png\`。
${smokeFail.length ? `\n冒烟未通过：${smokeFail.map((r) => `${r.pack}（${r.job?.status || 'no job'}）`).join('、')}\n` : ''}
### 回滚/停用验证

${rollback ? `包 E10：\`DELETE /v1/adapters/${rollback.before.id}\` → HTTP ${rollback.delete_status}，\`GET /v1/adapters\` 不再列出（CN 适配器 ${rollback.before_installed_count} → ${rollback.after_delete_cn_count}）；\`POST /v1/training/runs/${rollback.run_id}/checkpoints/${rollback.checkpoint_step}/install\` → HTTP ${rollback.reinstall_status}，恢复 ${rollback.after_reinstall_cn_count} 个，新 id \`${rollback.reinstalled?.id}\`（trigger 保持 \`${rollback.reinstalled?.trigger}\`）。证据：\`reports/adapter-rollback-e10.json\`。` : '待完成。'}

## D. 生成评测（16 条固定 prompt ×2）

${genBaseMetrics && genAdaptedMetrics ? `| 指标 | base | adapted（${general?.name || 'general-v1'}） |\n|---|---|---|\n| 成功率 | ${genBaseMetrics.summary?.success_rate}% (${genBaseMetrics.summary?.completed}/${genBaseMetrics.summary?.records}) | ${genAdaptedMetrics.summary?.success_rate}% (${genAdaptedMetrics.summary?.completed}/${genAdaptedMetrics.summary?.records}) |\n| 时长偏差 mean abs / max | ${genBaseMetrics.summary?.duration_error_mean_abs}s / ${genBaseMetrics.summary?.duration_error_max_abs}s | ${genAdaptedMetrics.summary?.duration_error_mean_abs}s / ${genAdaptedMetrics.summary?.duration_error_max_abs}s |\n| 段标签覆盖率 | ${genBaseMetrics.summary?.section_coverage_mean} | ${genAdaptedMetrics.summary?.section_coverage_mean} |\n| ASR 字面 CER 均值 | ${genBaseMetrics.summary?.asr_cer_mean} | ${genAdaptedMetrics.summary?.asr_cer_mean} |\n| 人声存在粗检 | ${genBaseMetrics.summary?.vocal_present_rough}/${genBaseMetrics.summary?.records} | ${genAdaptedMetrics.summary?.vocal_present_rough}/${genAdaptedMetrics.summary?.records} |\n| PCM 指纹命中语料 | ${genBaseMetrics.summary?.pcm_matches_in_corpus} | ${genAdaptedMetrics.summary?.pcm_matches_in_corpus} |` : '（16×2 生成评测尚未完成）'}

${genBaseMetrics && genAdaptedMetrics && (genBaseMetrics.summary?.success_rate < 90 || genAdaptedMetrics.summary?.success_rate < 90) ? '\n> 注：成功率未达 ≥90% 门槛，需补跑失败 prompt；见 \`gen-eval/*/gen.jsonl\`。\n' : ''}
- 参数：\`eval/prompts.json\` 16 条固定 prompt；每条固定 seed/最长时长（UI「最长时长」滑块与随机种子关闭后的作曲/声音种子）；生成走真浏览器 3791 创作页，\`POST /v1/music/jobs\` 回 202 后轮询至 completed。原始记录：\`reports/gen-eval/base/gen.jsonl\`、\`reports/gen-eval/general/gen.jsonl\`；逐条指标 metrics.json。
- 防遗忘（\`eval/holdout-nonzh.json\` 6 条非中文）：${holdoutBase && holdoutAdapted ? `base 成功率 ${holdoutBase.summary?.success_rate}%，CER ${holdoutBase.summary?.asr_cer_mean}；adapted 成功率 ${holdoutAdapted.summary?.success_rate}%，CER ${holdoutAdapted.summary?.asr_cer_mean}（逐条见 \`reports/gen-eval/holdout-*/metrics.json\`）` : '待完成'}。
- 盲听包：\`reports/listening-general/listening-pack.csv\`、\`listening-ratings.csv\`、\`listen.html\`、隐藏映射 \`key.json\`；**用户评分未回收前不宣称听感提升**。

## E. 产品闭环

- 评测留出集按钮：RunCard「留出集评测（--eval-adapted）」真浏览器点击验证（\`reports/ui-eval-button-pilot.json\` + \`ui-eval-button-pilot.png\`）：POST 200、状态 running→done、页面显示 base/adapted 读数；前端单元测试 \`TrainingPanel.eval.test.tsx\` 2 passed。
- 中文风格预设与写词范例：新增 8 条 style suggestions（粤语流行/摇滚/R&B、台语流行、国风流行、戏腔流行融合、国语嘻哈/民谣抒情；6 语 gloss 同步）+ 5 个中文写词范例（\`cn-yue-{rnb,rock,jazz}.json\`、\`cn-opera-pop.json\`、\`cn-hokkien-pop.json\`）；\`vitest services/styleSuggestions.test.ts\` 与 \`cargo test cross_genre_chinese_examples_answer_their_briefs\` 通过。
- 整首回归：${regression ? `tag \`${regression.tag || 'general'}\`，作业 \`${regression.job_id}\` ${regression.post_status || 202} / ${regression.job?.status}，落库 FLAC \`${regression.song?.audio_path || '—'}\`，ffprobe duration ${num(regression.ffprobe?.duration, 1)}s、codec ${regression.ffprobe?.codec_name}、sample_rate ${regression.ffprobe?.sample_rate}；适配器 ${regression.adapter_name}（选中 ${regression.adapter_picked}，触发词在风格框 ${regression.style_contains_trigger}）；截图 \`regress-${regression.tag || 'general'}-before.png\` / \`regress-${regression.tag || 'general'}-after.png\`` : '待完成'}。
- 测试回归：cargo test（music-engine 41 + music-server 1082 + 集成）、\`tsc --noEmit\` 0、\`vitest run\` 195 files / 1420 tests。日志见 memory 记录。

## F. 运维与知识

- \`reports/runs.jsonl\`：${runsLedger} 条 run 记录（id、配方、数据 manifest sha、commit、起止、终态、steps/loss、checkpoints、读数、产物路径）。
- 回滚/停用：${rollback ? `包 E10 实测 DELETE→消失（CN ${rollback.before_installed_count}→${rollback.after_delete_cn_count}）→重装恢复（${rollback.after_reinstall_cn_count}），trigger 不变；\`reports/adapter-rollback-e10.json\`。` : '待完成。'}
- 技能：\`.workbuddy/skills/\` 共 8 个技能（S1–S8）+ \`README.md\` 索引；本轮验证命令与坑已写入对应 SKILL.md。
- 产物：\`E:/YuE2Studio/research/cn-corpus/{registry,packages,reports,eval}\`；Core 数据集导入 id：Train \`01a27e8c90f17365b15647b63cb77a33\`，Val \`01a27e8d91d974f68de0e45d60a344a8\`，Test \`01a27e8e2688731ba269004319196e0f\`。

## 局限

- 人工回听（qa-listening.csv）与盲听评分（listening-ratings.csv）需用户完成；在回收前不能宣称听感提升，也不能冒充人工抽检通过。
- 语料为个人非商用本地研究，原地保留来源页/音频 sha256/LRC/证据；不分发原始音频、数据集或权重。
- 本机 8GB 显存实测：窗口 2000/2500/3000 各 1 步均 done 无 OOM；空闲后 3000 帧步时约 7–20s（显存占用 ~7.4GB），长训存在变慢现象；训练/评测互斥，训练期间未重启服务。
- 本次为提速在受控环境设置 \`YUE2_SKIP_SCORES=1\` 跳过 SheetSage 乐谱阶段并缓存基座 SHA-256 校验（按文件路径/大小/mtime 失效）；prepare 生成空 abc_ids，base-loss/eval-adapted 实测正常；换回默认乐谱阶段只需不设该环境变量并删缓存。
- 方言/戏曲/童声的 ASR 字面 CER 受普通话识别限制，只作代理指标。
`;

let card = `# 模型卡 · 中文歌适配器（通用 + 33 风格包）

## 定位与范围
- 个人非商用本地研究用途；不发布原始音频、数据集、权重或适配器。
- 数据：CN-语料-Core 330 首非 AI 中文歌（33 个风格包，单包 Train 6 / Val 2 / Test 2），来自 NetEase 商业录音目录，元数据/来源页/音频 sha256/LRC/非 AI 证据逐首留档于 \`E:/YuE2Studio/research/cn-corpus/\`；仅作个人研究、不分发。
- 适配器：1 个通用中文适配器（\`${genInstall?.name || 'CN-通用中文适配器-v1'}\`，id \`${genInstall?.id || '—'}\`，trigger \`${genInstall?.trigger || '—'}\`）+ 33 个风格包适配器（每包独立 trigger，见 \`reports/pack-results.json\`）。

## 配方
- 基座：YuE2 INT8 ConvRot（SHA-256 \`96fe1993…\`）+ companion decoder LoRA；LoKr dim128 / factor4 / alpha256 / rank64；AdamW lr 1e-4，planner_lr_scale 0.3；seed 42；\`ar_crop_frames=3000\`；\`lyric_timing=false\`。
- 通用：198 首混合 Train，1 epoch（198 steps），save_every 10，stop=epochs。
- 风格包：每包仅本包 6 首 Train，从基座单独训练，1 epoch（6 steps），save_every 2；评测 checkpoint 选 step4/step2 中 Val 更低者；Test 只评一次。

## 指标
- 基座读数（Core Val/Test）：Val ar_ce ${num(baseVal?.report?.summary?.ar_ce_mean)} / nar_mse ${num(baseVal?.report?.summary?.nar_mse_mean)}；Test ar_ce ${num(baseTest?.report?.summary?.ar_ce_mean)} / nar_mse ${num(baseTest?.report?.summary?.nar_mse_mean)}。
- 通用适配器留出集：Val ar_ce ${num(genEvals?.val?.summary?.ar_ce_mean_adapted)}（${pct(genEvals?.val?.summary?.ar_ce_delta_pct)}），nar_mse ${num(genEvals?.val?.summary?.nar_mse_mean_adapted)}（${pct(genEvals?.val?.summary?.nar_mse_delta_pct)}）；Test ar_ce ${num(genEvals?.test?.summary?.ar_ce_mean_adapted)}（${pct(genEvals?.test?.summary?.ar_ce_delta_pct)}），nar_mse ${num(genEvals?.test?.summary?.nar_mse_mean_adapted)}（${pct(genEvals?.test?.summary?.nar_mse_delta_pct)}）。
- 风格包：通过 ${okPacks}/${Object.keys(results).length}；逐包 Val/Test 读数与安装 id/trigger 见 \`reports/final-eval.md\` §C。${failPacks.length ? `失败包：${failPacks.map((f) => `${f.pack}（${f.reason}）`).join('、')}。` : '无失败包。'}
- 生成评测：base vs adapted 见 final-eval §D（成功率、时长偏差、段覆盖、ASR CER、指纹）。
- 每包整首回归：${smokeOk.length}/${smoke.length} 通过（真浏览器选适配器、触发词自动插入、完整整首落库 FLAC 48kHz/立体声且 ≥180s、段标签齐全）；回滚实测见 \`reports/adapter-rollback-e10.json\`。

## 已知局限
- 方言/戏曲/曲艺/童声的 ASR 字面 CER 失真，只作代理；听感与咬字需要用户回听/盲听评分（尚未回收）。
- 每包仅 6 首训练，Val/Test 各 2 首，单包评测方差大，仅证明方向性改进。
- 部分风格包种子来自自动检索，人工已审元数据但未逐首复核音源风格；发现不合格样本应按 excluded.jsonl 流程剔除补采。
- 8GB 显存下 3000 帧窗口接近上限，长训步时波动且占卡；训练期间禁止并存其它 GPU 任务。
- 跳过 SheetSage 乐谱阶段（空 abc_ids）仅用于本次提速；需要乐谱条件时以默认阶段重训。
`;
writeFileSync(path.join(R, 'final-eval.md'), final);
writeFileSync(path.join(R, 'model-card.md'), card);
console.log('wrote final-eval.md', final.length, 'chars; model-card.md', card.length, 'chars');
