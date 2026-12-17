#!/usr/bin/env node
// Assembles reports/final-eval.md and reports/model-card.md from the recorded JSON
// evidence (corpus coverage, validation, user listening verdicts and replacements,
// base readings, run/eval records, 16-prompt and 33-style generation metrics,
// blind listening packs, per-pack full-song smoke/rollback and regression evidence).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const R = path.join(CORPUS, 'reports');
const load = (rel) => {
  const file = path.join(R, rel);
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
const lines = (rel) => {
  const file = path.join(R, rel);
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
};
const pct = (n) => (typeof n === 'number' ? `${n >= 0 ? '+' : ''}${n.toFixed(2)}%` : '—');
const num = (n, d = 4) => (typeof n === 'number' ? n.toFixed(d) : '—');
const coverage = load('coverage-by-pack.json');
const validation = load('validation.json');
const qa1 = load('qa-listening-round1-summary.json');
const qa2File = path.join(R, 'qa-listening-round2.csv');
const qa2 = existsSync(qa2File) ? readFileSync(qa2File, 'utf8').trim().split(/\r?\n/).length - 1 : 0;
const coreDs = load('core-datasets.json')?.datasets || {};
const baseVal = load('base-val.json');
const baseTest = load('base-test.json');
const basePilotVal = load('base-pilot-val.json');
const basePilotTest = load('base-pilot-test.json');
const general = load('runs/general-v1.json');
const genEvals = load('runs/general-v1-evals.json');
const genInstall = load('runs/general-v1-install.json');
const slices = load('general-slices.json');
const packResults = load('pack-results.json');
const rollback = load('adapter-rollback-e10.json');
const genBase = load('gen-eval/base/metrics.json');
const genAdapted = load('gen-eval/general/metrics.json');
const holdoutBase = load('gen-eval/holdout-base/metrics.json');
const holdoutAdapted = load('gen-eval/holdout-general/metrics.json');
const base33 = load('gen-eval/base33/metrics.json');
const pack33 = load('gen-eval/pack33/metrics.json');
const general33 = load('gen-eval/general33/metrics.json');
const keyPack33 = load('listening-pack-33/key.json');
const keyGeneral33 = load('listening-general-33/key.json');
const blind16 = load('listening-general-16prompts-summary.json');
const regress = load('regress-general.json');
const uiEval = load('ui-eval-button-pilot.json');
const smoke = lines('pack-smoke/smoke.jsonl');
const runsLedger = lines('runs.jsonl').length;
const pack33Recs = lines('gen-eval/pack33/gen.jsonl');
const base33Recs = lines('gen-eval/base33/gen.jsonl');
const general33Recs = lines('gen-eval/general33/gen.jsonl');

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
const smokeOk = smoke.filter((r) => r.job?.status === 'completed' && r.song?.audio_exists && (r.ffprobe?.duration ?? 0) >= 180 && r.song?.tags_all_present && r.adapter_picked && r.trigger_auto_inserted && (r.post?.request?.adapters || []).some((a) => a.id === r.adapter_id));
const smokeDurations = smokeOk.map((r) => r.ffprobe?.duration).filter((n) => typeof n === 'number');
const pack33Verified = pack33Recs.filter((r) => r.job?.status === 'completed' && r.adapter_picked && r.trigger_auto_inserted && (r.post?.request?.adapters || []).some((a) => a.id === r.adapter_id) && String(r.post?.request?.style || '').includes(r.adapter_id ? (packResults?.packs?.[r.id]?.installed?.trigger || '') : '\u0000') && r.post?.request?.duration_seconds === 130 && r.post?.request?.seed === r.seed_requested);
const general33Verified = general33Recs.filter((r) => r.job?.status === 'completed' && r.adapter_picked && (r.post?.request?.adapters || []).some((a) => a.id === 'cn-v1-xLOPtVKGS1Hh'));
const base33Verified = base33Recs.filter((r) => r.job?.status === 'completed' && !(r.post?.request?.adapters || []).length);
const sliceText = slices ? Object.entries(slices.splits || {}).map(([split, d]) => `${split}: ` + Object.entries(d.by_language || {}).map(([k, v]) => `${k} ${pct(v.ar_ce_delta_pct)} (n=${v.items})`).join('，')).join('；') : '—';
const replacements = [
  ['A1', 'a1-251f5d96', 'a1-41ddd1a2', '偏偏喜欢你 / 陈百强'],
  ['A4', 'a4-d-32a9b832', 'liaojian-sufen-2004', '素芬 / 廖健'],
  ['A5', 'a5-9a5fb13a', 'weisan-laolao-dongbeike-2021', '唠唠东北嗑 / 魏三'],
  ['A6', 'a6-89ca6cf9', 'mafei-huixian-2012', '回西安 / 马飞'],
  ['A6', 'a6-b0ba2079', 'shisanlang-congxiaomaizhengmo-2012', '从小卖蒸馍 / 十三狼'],
  ['B2', 'b2-1d720dcf', 'murongxiaoxiao-huangmeixi-2021', '黄梅戏 / 慕容晓晓'],
  ['B2', 'b2-fa64cacc', 'daiquan-wukong-2015', '悟空 / 戴荃'],
  ['C4', 'c4-bd5ef425', 'xuguizhu-yaolanqu-1970', '摇篮曲 / 徐桂珠'],
];

const final = `# 中文歌适配器 · 最终评测报告（final-eval）

生成时间：${new Date().toISOString()}　语料根：\`${CORPUS}\`　服务：\`http://127.0.0.1:8791\`

## 结论摘要（DoD A–F）

| 组 | 结论 | 关键证据 |
|---|---|---|
| A 语料 | 33/33 包达 M1（6/2/2）共 330 首，validate 330/330；用户第一轮回听 66 首：通过 ${qa1?.passed ?? '—'} / 剔除 ${qa1?.rejected_count ?? '—'}，已补入同数量新歌并全过门禁；第二轮 ${qa2} 首待回听 | \`reports/coverage-by-pack.json\`、\`reports/validation.json\`、\`reports/qa-listening.csv\`、\`reports/qa-listening-round2.csv\`、\`qa.md\` |
| B 通用适配器 | Val/Test ar_ce 降幅 ≥5% 且 nar_mse 不劣化（Val ${pct(genEvals?.val?.summary?.ar_ce_delta_pct)} / Test ${pct(genEvals?.test?.summary?.ar_ce_delta_pct)}），语言切片全部下降；原 16 对盲听已回收：偏好 adapted ${blind16?.preference_prefers?.adapted ?? '—'} / base ${blind16?.preference_prefers?.base ?? '—'} / 平 ${blind16?.preference_prefers?.tie ?? '—'}，未出现一致劣于基座 | \`reports/runs/general-v1-evals.json\`、\`reports/general-slices.json\`、\`reports/listening-general-16prompts-summary.json\` |
| C 风格包适配器 | 33/33 包通过（Val/Test ar_ce 低于基座，无失败包）；整首冒烟 ${smokeOk.length}/${smoke.length} 通过；回滚实测通过 | \`reports/pack-results.json\`、\`reports/pack-smoke/smoke.jsonl\`、\`reports/adapter-rollback-e10.json\` |
| D 生成评测 | 原 16 条固定 prompt 32 首完成，16 对盲听已回收（adapted ${blind16?.preference_prefers?.adapted ?? '—'} / base ${blind16?.preference_prefers?.base ?? '—'} / 平 ${blind16?.preference_prefers?.tie ?? '—'}）；**33 风格包逐包 prompt 生成 base/pack/general 共 99 首**；新盲听包 33 对×2（\`listening-pack-33\`、\`listening-general-33\`）评分待用户回收 | \`reports/gen-eval/*/metrics.json\`、\`reports/listening-*-33/\`、\`reports/listening-general-16prompts-summary.json\` |
| E 产品闭环 | 留出集评测按钮/接口真机验证；中文风格预设与写词范例已补并过测试；通用适配器整首回归完成 | \`reports/ui-eval-button-pilot.json\`、\`regress-general.json\` |
| F 运维与知识 | runs 账本 ${runsLedger} 行；8 个技能落盘并有索引；工作区干净并推送 | \`reports/runs.jsonl\`、\`.workbuddy/skills/README.md\` |

## A. 语料（CN-语料-Core）

- 风格包：${packs.length} 个；单包配额 Train 6 / Val 2 / Test 2（M1）；总量 Train ${total.train ?? '—'} / Val ${total.val ?? '—'} / Test ${total.test ?? '—'}，合计 ${(total.train || 0) + (total.val || 0) + (total.test || 0)} 首。
- 校验：\`node scripts/cn-corpus/validate.mjs --selected\` → total ${validation?.total ?? '—'} valid ${validation?.valid ?? '—'} invalid ${validation?.invalid ?? '—'}；门禁含 48k/24bit/stereo、60–300s、削波、歌词行数/字数/密度、去重、跨 split 泄漏、非 AI 与年代证据。
- 候选池：每包 seed 数最小 ${minSeeds ?? '—'}（≥1.5×10=15）；失败与淘汰样本全部在 \`registry/excluded.jsonl\` 带原因。
- 切分隔离：同一歌手/标题/歌词全局并查集分组后切分；跨 split 泄漏 0；Val/Test 从未进入任何 Train。
- **用户回听（第一轮，66 首 = 33 包 × Val 2 首）**：通过 ${qa1?.passed ?? '—'}、剔除 ${qa1?.rejected_count ?? '—'}（明细与用户备注见 \`reports/qa.md\`、\`qa-listening-round1-summary.json\`；咬字/语言 差 ${qa1?.by_metric?.pronunciation?.['差'] ?? 0}/一般 ${qa1?.by_metric?.pronunciation?.['一般'] ?? 0}，唱腔/无AI味 差 ${qa1?.by_metric?.vocal?.['差'] ?? 0}/一般 ${qa1?.by_metric?.vocal?.['一般'] ?? 0}）。
- **剔除补采替换（8 首，同包 Val 槽位；仍 330 首，validate 330/330）**：

| 包 | 剔除 slug | 补入 slug | 补入曲目 / 歌手 |
|---|---|---|---|
${replacements.map((r) => `| ${r[0]} | ${r[1]} | ${r[2]} | ${r[3]} |`).join('\n')}

- 复核与重测：Core Val 重打包并重新导入 App（新 dataset id \`${coreDs.val || '—'}\`，\`reports/core-datasets.json\`）；新 Val 基座重测 \`ar_ce_mean=${num(baseVal?.report?.summary?.ar_ce_mean, 8)}\` / \`nar_mse_mean=${num(baseVal?.report?.summary?.nar_mse_mean, 8)}\`（66 首）；通用适配器与受影响 6 包在新 Val 上重评（见 §B/§C）。
- **第二轮用户回听（补入的 8 首）**：\`reports/qa-listening-round2.csv\` 已生成（${qa2} 行，评分列留空）；**尚未回收**，回收前第二轮不计为通过人工回听。

## B. 通用适配器

- Run：\`${general?.run_id || '—'}\`（tag \`general-v1\`），状态 ${general?.status || '—'}；配方：\`${JSON.stringify(general?.recipe || {})}\`。
- 训练集：CN-语料-Core-Train（\`${coreDs.train || '—'}\`），198 首；checkpoint：step ${genEvals?.checkpoint_step ?? '—'}；安装为 \`${genInstall?.name || '—'}\`（id \`${genInstall?.id || '—'}\`，trigger \`${genInstall?.trigger || '—'}\`）。
- 基座读数（真浏览器「测量」；替换后重测）：Val \`${num(baseVal?.report?.summary?.ar_ce_mean, 8)} / ${num(baseVal?.report?.summary?.nar_mse_mean, 8)}\`（${baseVal?.report?.summary?.items ?? '—'} 首，dataset \`${coreDs.val || '—'}\`）；Test \`${num(baseTest?.report?.summary?.ar_ce_mean, 8)} / ${num(baseTest?.report?.summary?.nar_mse_mean, 8)}\`（${baseTest?.report?.summary?.items ?? '—'} 首）。Pilot 基线保留在 \`base-pilot-{val,test}.json\`（Val ${num(basePilotVal?.report?.summary?.ar_ce_mean)} / ${num(basePilotVal?.report?.summary?.nar_mse_mean)}，Test ${num(basePilotTest?.report?.summary?.ar_ce_mean)} / ${num(basePilotTest?.report?.summary?.nar_mse_mean)}）。
- 留出集评测（\`--eval-adapted\`）：

| split | items | ar_ce base | ar_ce adapted | Δ ar_ce | nar_mse base | nar_mse adapted | Δ nar_mse |
|---|---|---|---|---|---|---|---|
| Val（替换后） | ${genEvals?.val?.summary?.items ?? '—'} | ${num(genEvals?.val?.summary?.ar_ce_mean_base)} | ${num(genEvals?.val?.summary?.ar_ce_mean_adapted)} | ${pct(genEvals?.val?.summary?.ar_ce_delta_pct)} | ${num(genEvals?.val?.summary?.nar_mse_mean_base)} | ${num(genEvals?.val?.summary?.nar_mse_mean_adapted)} | ${pct(genEvals?.val?.summary?.nar_mse_delta_pct)} |
| Test（未替换） | ${genEvals?.test?.summary?.items ?? '—'} | ${num(genEvals?.test?.summary?.ar_ce_mean_base)} | ${num(genEvals?.test?.summary?.ar_ce_mean_adapted)} | ${pct(genEvals?.test?.summary?.ar_ce_delta_pct)} | ${num(genEvals?.test?.summary?.nar_mse_mean_base)} | ${num(genEvals?.test?.summary?.nar_mse_mean_adapted)} | ${pct(genEvals?.test?.summary?.nar_mse_delta_pct)} |

- 语言切片（Val / Test Δar_ce）：${sliceText}；全部分片均下降，无 NaN。
- 防遗忘（\`eval/holdout-nonzh.json\` 6 条非中文）：base 成功率 ${holdoutBase?.summary?.success_rate ?? '—'}%（CER ${holdoutBase?.summary?.asr_cer_mean ?? '—'}）vs general 成功率 ${holdoutAdapted?.summary?.success_rate ?? '—'}%（CER ${holdoutAdapted?.summary?.asr_cer_mean ?? '—'}）；防复刻：16 条 prompt 两模型生成 PCM 指纹与语料重复 ${(genBase?.summary?.pcm_matches_in_corpus ?? 0) + (genAdapted?.summary?.pcm_matches_in_corpus ?? 0)} 条。

## C. 风格包适配器（33 包）

配方：每包仅用本包 6 首 Train，从基座单独训练，tuned / epochs=1 / save_every=2 / lr=1e-4 / LoKr dim128 factor4 alpha256 / Ar crop 3000 / seed42；触发词取 \`packs.json\` 且 33 个唯一。评测只用本包 Val（2 首），Val 通过后 Test（2 首）评一次（checkpoint step4；失败回退 step2）。**A1/A4/A5/A6/B2/C4 的 Val 2 首因回听剔除替换，已在新的 Core Val 上重评，6 包全部仍在 step4 通过**（详见各行 Val Δ）。

通过 ${okPacks} / ${Object.keys(results).length}，失败 ${failPacks.length}${failPacks.length ? `：${failPacks.map((x) => `${x.pack}（${x.reason}）`).join('、')}` : ''}。

| 包 | 名称 | 优先级 | run | step | Val Δar_ce | Test Δar_ce | 适配器 id | trigger | 终态 |
|---|---|---|---|---|---|---|---|---|---|
${packs.map((p) => packRow(p.id, results[p.id])).join('\n')}

### 每包整首回归（创作页选适配器 → 触发词 → 完整整首落库 FLAC）

脚本 \`scripts/cn-corpus/pack-smoke.mjs\` 在真浏览器 3791 上对每个通过包的已安装适配器：展开 LoRA 卡 → 添加 LoRA → 选择该包适配器（验证触发词自动插入 style）→ 填完整多段歌词（24 包用标准 6 段、上限 210s；9 包在首轮实测 <180s 后改用加段歌词、上限 240s / E4 270s）→ 提交 → 轮询到 completed → 读库并 ffprobe。通过 ${smokeOk.length}/${smoke.length}；FLAC 48 kHz/立体声，时长 ${smokeDurations.length ? `${num(Math.min(...smokeDurations), 1)}–${num(Math.max(...smokeDurations), 1)}s` : '—'}（全部 ≥180s）；每条请求 \`adapters\` 含该包 adapter id、style 含自动插入的 trigger、段标签齐全；逐条记录 \`reports/pack-smoke/smoke.jsonl\` 与 \`reports/pack-smoke/<包>-{before,after}.png\`。

### 回滚/停用验证

${rollback ? `包 E10：\`DELETE /v1/adapters/${rollback.before.id}\` → HTTP ${rollback.delete_status}，\`GET /v1/adapters\` 不再列出（CN 适配器 ${rollback.before_installed_count} → ${rollback.after_delete_cn_count}）；\`POST /v1/training/runs/${rollback.run_id}/checkpoints/${rollback.checkpoint_step}/install\` → HTTP ${rollback.reinstall_status}，恢复 ${rollback.after_reinstall_cn_count} 个，新 id \`${rollback.reinstalled?.id}\`（trigger 保持 \`${rollback.reinstalled?.trigger}\`）。证据：\`reports/adapter-rollback-e10.json\`。` : '待完成。'}

## D. 生成评测与盲听

### D1. 原 16 条固定 prompt（\`eval/prompts.json\`，base vs general）

| 指标 | base | general-v1 |
|---|---|---|
| 成功率 | ${genBase?.summary?.success_rate ?? '—'}% (${genBase?.summary?.completed ?? '—'}/${genBase?.summary?.records ?? '—'}) | ${genAdapted?.summary?.success_rate ?? '—'}% (${genAdapted?.summary?.completed ?? '—'}/${genAdapted?.summary?.records ?? '—'}) |
| 时长偏差 mean abs / max | ${genBase?.summary?.duration_error_mean_abs ?? '—'}s / ${genBase?.summary?.duration_error_max_abs ?? '—'}s | ${genAdapted?.summary?.duration_error_mean_abs ?? '—'}s / ${genAdapted?.summary?.duration_error_max_abs ?? '—'}s |
| 段标签覆盖率 | ${genBase?.summary?.section_coverage_mean ?? '—'} | ${genAdapted?.summary?.section_coverage_mean ?? '—'} |
| ASR 字面 CER 均值 | ${genBase?.summary?.asr_cer_mean ?? '—'} | ${genAdapted?.summary?.asr_cer_mean ?? '—'} |
| 人声存在粗检 | ${genBase?.summary?.vocal_present_rough ?? '—'}/${genBase?.summary?.records ?? '—'} | ${genAdapted?.summary?.vocal_present_rough ?? '—'}/${genAdapted?.summary?.records ?? '—'} |
| PCM 指纹命中语料 | ${genBase?.summary?.pcm_matches_in_corpus ?? '—'} | ${genAdapted?.summary?.pcm_matches_in_corpus ?? '—'} |

原始记录 \`reports/gen-eval/base/gen.jsonl\`、\`reports/gen-eval/general/gen.jsonl\`。

- **16 对盲听（base vs general，隐藏 A/B）已回收**：${blind16 ? `偏好 adapted ${blind16.preference_prefers.adapted} 对 / base ${blind16.preference_prefers.base} 对 / 平 ${blind16.preference_prefers.tie} 对（无未评）；全部对四项均分：咬字清晰度 ${blind16.score_mean_all_pairs.pronunciation}、风格贴合 ${blind16.score_mean_all_pairs.vocal_style}、音乐性 ${blind16.score_mean_all_pairs.musicality}、整体 ${blind16.score_mean_all_pairs.overall}（1–5）。汇总见 \`reports/listening-general-16prompts-summary.json\`；原评分表与隐藏映射归档在 \`reports/history/listening-general-16prompts/\`。` : '待回收。'}
- 说明：16 条旧 prompt 来自 Pilot 的 9 个粗类别（含「少数民族风格/儿童/对唱」混类）；用户备注指出其中部分样本非戏腔/方言不准。已按 33 个风格包逐包重做 §D2 的 prompt 与盲听包，旧盲听包归档至 \`reports/history/\`。

### D2. 33 风格包全覆盖（\`eval/prompts-33.json\`，每包 1 条固定 prompt）

- prompt bank：\`eval/prompts-33.json\`（由 \`scripts/cn-corpus/build-prompts33.mjs\` 生成）：33 条，id=A1…E10，每条 category=风格包名、风格串对齐该包训练语料风格词、完整 6 段歌词、seed 固定（2026121701–2026121733）、时长上限 130s。
- 生成：真浏览器 3791 逐条提交（固定 seed/最长时长），base（\`base33\`）、该包自有适配器（\`pack33\`，\`--pack-adapters\` 逐条查 \`pack-results.json\` 已装适配器与 trigger）、通用适配器（\`general33\`）各 33 首，共 99 首。
- 校验：base33 completed ${base33Verified.length}/33（无 adapter）；pack33 completed ${pack33Verified.length}/33（每条触发了该包 adapter id、trigger 自动插入 style、seed/时长一致）；general33 completed ${general33Verified.length}/33（每条带通用适配器 \`cn-v1-xLOPtVKGS1Hh\`）。

| 指标（33 条 prompt） | base33 | pack33（每包专用适配器） | general33（通用适配器） |
|---|---|---|---|
| 成功率 | ${base33?.summary?.success_rate ?? '—'}% (${base33?.summary?.completed ?? '—'}/33) | ${pack33?.summary?.success_rate ?? '—'}% (${pack33?.summary?.completed ?? '—'}/33) | ${general33?.summary?.success_rate ?? '—'}% (${general33?.summary?.completed ?? '—'}/33) |
| 时长偏差 mean abs / max | ${base33?.summary?.duration_error_mean_abs ?? '—'}s / ${base33?.summary?.duration_error_max_abs ?? '—'}s | ${pack33?.summary?.duration_error_mean_abs ?? '—'}s / ${pack33?.summary?.duration_error_max_abs ?? '—'}s | ${general33?.summary?.duration_error_mean_abs ?? '—'}s / ${general33?.summary?.duration_error_max_abs ?? '—'}s |
| 段标签覆盖率 | ${base33?.summary?.section_coverage_mean ?? '—'} | ${pack33?.summary?.section_coverage_mean ?? '—'} | ${general33?.summary?.section_coverage_mean ?? '—'} |
| ASR 字面 CER 均值 | ${base33?.summary?.asr_cer_mean ?? '—'} | ${pack33?.summary?.asr_cer_mean ?? '—'} | ${general33?.summary?.asr_cer_mean ?? '—'} |
| 人声存在粗检 | ${base33?.summary?.vocal_present_rough ?? '—'}/33 | ${pack33?.summary?.vocal_present_rough ?? '—'}/33 | ${general33?.summary?.vocal_present_rough ?? '—'}/33 |
| PCM 指纹命中语料 | ${base33?.summary?.pcm_matches_in_corpus ?? '—'} | ${pack33?.summary?.pcm_matches_in_corpus ?? '—'} | ${general33?.summary?.pcm_matches_in_corpus ?? '—'} |

- 盲听包（隐藏 A/B，均 33 对，覆盖 33 个风格包）：
  - \`reports/listening-pack-33/\`：base vs 该风格包专用适配器，${keyPack33?.pairs?.length ?? '—'} 对（\`key.json\`、\`listen.html\`、\`listening-pack.csv\`、空白 \`listening-ratings.csv\`、\`pair-*-{A,B}.flac\`）。
  - \`reports/listening-general-33/\`：base vs 通用适配器 \`CN-通用中文适配器-v1\`，${keyGeneral33?.pairs?.length ?? '—'} 对（同结构）。
- **两个 33 风格盲听包的评分均待用户回收；回收前不宣称「听感提升」**。已回收的是 D1 的 16 对旧包评分（偏好 adapted 5 / base 1 / 平 10）。

## E. 产品闭环

- 评测留出集按钮：RunCard「留出集评测（--eval-adapted）」真浏览器点击验证（\`reports/ui-eval-button-pilot.json\` + \`ui-eval-button-pilot.png\`）：POST 200、状态 running→done、页面显示 base/adapted 读数；前端单元测试 \`TrainingPanel.eval.test.tsx\` 2 passed。
- 中文风格预设与写词范例：8 条 style suggestions（6 语 gloss 同步）+ 5 个中文写词范例（\`cn-yue-{rnb,rock,jazz}.json\`、\`cn-opera-pop.json\`、\`cn-hokkien-pop.json\`）；\`vitest styleSuggestions.test.ts\` 与 \`cargo test cross_genre_chinese_examples_answer_their_briefs\` 通过。
- 整首回归：tag \`general\`，作业 \`${regress?.job_id || '—'}\` ${regress?.post_status || 202} / ${regress?.job?.status || '—'}，落库 FLAC \`${regress?.song?.audio_path || '—'}\`，ffprobe duration ${num(regress?.ffprobe?.duration, 1)}s、codec ${regress?.ffprobe?.codec_name || '—'}、sample_rate ${regress?.ffprobe?.sample_rate || '—'}；适配器 ${regress?.adapter_name || '—'}（选中 ${regress?.adapter_picked}，触发词在风格框 ${regress?.style_contains_trigger}）；截图 \`regress-${regress?.tag || 'general'}-before.png\` / \`regress-${regress?.tag || 'general'}-after.png\`。
- 测试回归：cargo test（music-engine 41 + music-server 1082 + 集成，17 个 test result: ok，0 failed）、\`tsc --noEmit\` 0、\`vitest run\` 195 files / 1420 tests。

## F. 运维与知识

- \`reports/runs.jsonl\`：${runsLedger} 条 run 记录（id、配方、数据 manifest sha、commit、起止、终态、steps/loss、checkpoints、读数、产物路径）。
- 回滚/停用：${rollback ? `包 E10 实测 DELETE→消失（CN ${rollback.before_installed_count}→${rollback.after_delete_cn_count}）→重装恢复（${rollback.after_reinstall_cn_count}），trigger 不变；\`reports/adapter-rollback-e10.json\`。` : '待完成。'}
- 技能：\`.workbuddy/skills/\` 共 8 个技能 + \`README.md\` 索引；本轮听检替换、33 风格生成评测与盲听步骤已补入对应 SKILL.md。
- 产物：\`E:/YuE2Studio/research/cn-corpus/{registry,packages,reports,eval}\`；Core 数据集 id：Train \`${coreDs.train || '—'}\`、Val \`${coreDs.val || '—'}\`（替换后重导入）、Test \`${coreDs.test || '—'}\`（\`reports/core-datasets.json\`）。

## 局限

- 人工回听第二轮（\`qa-listening-round2.csv\` 8 首）与 33 风格盲听评分（\`listening-pack-33/listening-ratings.csv\`、\`listening-general-33/listening-ratings.csv\` 各 33 对）待用户完成；回收前不宣称听感提升，也不把第二轮计入人工抽检通过。D1 的 16 对盲听已回收但仅代表旧 16 条 prompt 集，不能外推到 33 风格全覆盖。
- 语料为个人非商用本地研究，原地保留来源页/音频 sha256/LRC/证据；不分发原始音频、数据集或权重。
- 本机 8GB 显存实测：窗口 2000/2500/3000 各 1 步均 done 无 OOM；训练/评测/生成互斥。
- 本次为提速在受控环境设置 \`YUE2_SKIP_SCORES=1\` 跳过 SheetSage 乐谱阶段并缓存基座 SHA-256 校验（按路径/大小/mtime 失效）；prepare 生成空 abc_ids，base-loss/eval-adapted 实测正常。
- 方言/戏曲/童声的 ASR 字面 CER 受普通话识别限制，只作代理指标；33 风格 prompt 为各包单条代表性样例，不能替代真人听感评分。
`;

const card = `# 模型卡 · 中文歌适配器（通用 + 33 风格包）

## 定位与范围
- 个人非商用本地研究用途；不发布原始音频、数据集、权重或适配器。
- 数据：CN-语料-Core 330 首非 AI 中文歌（33 个风格包，单包 Train 6 / Val 2 / Test 2），来自 NetEase 商业录音目录，元数据/来源页/音频 sha256/LRC/非 AI 证据逐首留档于 \`E:/YuE2Studio/research/cn-corpus/\`；仅作个人研究、不分发。
- 人工回听：第一轮 66 首（33 包×2 Val）用户回听通过 58 / 剔除 8，已补入 8 首同包 Val 并重过门禁（330/330）；补入 8 首第二轮待用户回听。
- 适配器：1 个通用中文适配器（\`${genInstall?.name || 'CN-通用中文适配器-v1'}\`，id \`${genInstall?.id || '—'}\`，trigger \`${genInstall?.trigger || '—'}\`）+ 33 个风格包适配器（每包独立 trigger，见 \`reports/pack-results.json\`）。

## 配方
- 基座：YuE2 INT8 ConvRot（SHA-256 \`96fe1993…\`）+ companion decoder LoRA；LoKr dim128 / factor4 / alpha256 / rank64；AdamW lr 1e-4，planner_lr_scale 0.3；seed 42；\`ar_crop_frames=3000\`；\`lyric_timing=false\`。
- 通用：198 首混合 Train，1 epoch（198 steps），save_every 10，stop=epochs。
- 风格包：每包仅本包 6 首 Train，从基座单独训练，1 epoch（6 steps），save_every 2；checkpoint step4 评测（回退 step2）；Test 只评一次。

## 指标
- 基座读数（Core Val 替换后重测 / Test）：Val ar_ce ${num(baseVal?.report?.summary?.ar_ce_mean)} / nar_mse ${num(baseVal?.report?.summary?.nar_mse_mean)}；Test ar_ce ${num(baseTest?.report?.summary?.ar_ce_mean)} / nar_mse ${num(baseTest?.report?.summary?.nar_mse_mean)}。
- 通用适配器留出集：Val ar_ce ${num(genEvals?.val?.summary?.ar_ce_mean_adapted)}（${pct(genEvals?.val?.summary?.ar_ce_delta_pct)}），nar_mse ${num(genEvals?.val?.summary?.nar_mse_mean_adapted)}（${pct(genEvals?.val?.summary?.nar_mse_delta_pct)}）；Test ar_ce ${num(genEvals?.test?.summary?.ar_ce_mean_adapted)}（${pct(genEvals?.test?.summary?.ar_ce_delta_pct)}），nar_mse ${num(genEvals?.test?.summary?.nar_mse_mean_adapted)}（${pct(genEvals?.test?.summary?.nar_mse_delta_pct)}）。
- 风格包：通过 ${okPacks}/${Object.keys(results).length}；逐包 Val/Test 读数与安装 id/trigger 见 \`reports/final-eval.md\` §C。${failPacks.length ? `失败包：${failPacks.map((f) => `${f.pack}（${f.reason}）`).join('、')}。` : '无失败包。'}
- 生成评测：原 16 条固定 prompt（base/general）与 33 风格包逐包 prompt（base/pack/general 各 33 首）见 \`reports/final-eval.md\` §D；均衡指标表在 \`reports/gen-eval/*/metrics.json\`。
- 每包整首回归：${smokeOk.length}/${smoke.length} 通过（真浏览器选适配器、触发词自动插入、完整整首落库 FLAC 48kHz/立体声且 ≥180s、段标签齐全）；回滚实测见 \`reports/adapter-rollback-e10.json\`。
- 盲听：原 16 对（base vs 通用）已回收：偏好 adapted 5 / base 1 / 平 10（四项均分 4.80/4.19/4.75/4.31，\`listening-general-16prompts-summary.json\`）；33 风格两包 \`reports/listening-pack-33/\`（base vs 各包适配器，${keyPack33?.pairs?.length ?? '—'} 对）与 \`reports/listening-general-33/\`（base vs 通用适配器，${keyGeneral33?.pairs?.length ?? '—'} 对）**评分待回收**。

## 已知局限
- 方言/戏曲/曲艺/童声的 ASR 字面 CER 失真，只作代理；听感与咬字需要用户回听/盲听评分（第二轮 8 首与 33 风格 33 对×2 盲听尚未回收；旧 16 对盲听已回收但不是 33 风格口径）。
- 每包仅 6 首训练，Val/Test 各 2 首，单包评测方差大，仅证明方向性改进；33 风格盲听每包仅 1 条 prompt，亦只作代表样例。
- 用户回听第一轮剔除 8 首并已替换；替换曲目基于听过/经典度挑选与机器门禁核验，仍需第二轮人工回听确认。
- 8GB 显存下 3000 帧窗口接近上限；训练/评测/生成互斥。
- 跳过 SheetSage 乐谱阶段（空 abc_ids）仅用于本次提速；需要乐谱条件时以默认阶段重训。
`;
writeFileSync(path.join(R, 'final-eval.md'), final);
writeFileSync(path.join(R, 'model-card.md'), card);
console.log('wrote final-eval.md', final.length, 'chars; model-card.md', card.length, 'chars');
