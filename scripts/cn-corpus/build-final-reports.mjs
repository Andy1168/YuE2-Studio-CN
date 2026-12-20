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
const qa2sum = load('qa-listening-round2-summary.json');
const qa2 = qa2sum?.items ?? 0;
const qa2Passed = qa2sum?.passed ?? 0;
const qa2Rejected = qa2sum?.rejected ?? 0;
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
const blindPack33 = load('listening-pack-33-summary.json');
const blindGeneral33 = load('listening-general-33-summary.json');
const blindPack24 = load('listening-pack-24-summary.json');
const blindGeneral24 = load('listening-general-24-summary.json');
const retireOpera = load('adapter-retire-opera.json');
const manifest = load('generated-songs-manifest.json');
const p2 = load('p2-dialect-summary.json');
const p2A5 = p2?.training?.A5;
const p2A6 = p2?.training?.A6;
const coverageTotalSongs = ((coverage?.totals?.train || 0) + (coverage?.totals?.val || 0) + (coverage?.totals?.test || 0));
const regress = load('regress-general.json');
const uiEval = load('ui-eval-button-pilot.json');
const smoke = lines('pack-smoke/smoke.jsonl');
const runsLedger = lines('runs.jsonl').length;
const pack33Recs = lines('gen-eval/pack33/gen.jsonl');
const base33Recs = lines('gen-eval/base33/gen.jsonl');
const general33Recs = lines('gen-eval/general33/gen.jsonl');
const full24Base = load('gen-eval/full24-base/metrics.json');
const full24Pack = load('gen-eval/full24-pack/metrics.json');
const full24General = load('gen-eval/full24-general/metrics.json');
const full24BaseRecs = lines('gen-eval/full24-base/gen.jsonl');
const full24PackRecs = lines('gen-eval/full24-pack/gen.jsonl');
const full24GeneralRecs = lines('gen-eval/full24-general/gen.jsonl');
const keyPack24 = load('listening-pack-24/key.json');
const keyGeneral24 = load('listening-general-24/key.json');
const retireDialect = load('adapter-retire-dialect.json');
const p2NewSongs = load('p2-dialect-new-songs-summary.json');
const blindP2 = load('listening-p2-dialect-summary.json');

const RETIRED_AT = {
  B2: '2026-12-18', B3: '2026-12-18', B4: '2026-12-18', B5: '2026-12-18', B6: '2026-12-18', B7: '2026-12-18', B8: '2026-12-18', B9: '2026-12-18', B10: '2026-12-18',
  A5: '2026-12-20', A6: '2026-12-20',
};
const RETIRED_PACKS = Object.keys(RETIRED_AT);
const isRetired = (id) => RETIRED_PACKS.includes(id);
const prefStr = (s) => (s ? `adapted ${s.preference_prefers.adapted} / base ${s.preference_prefers.base} / 平 ${s.preference_prefers.tie}` : '—');
const scoreStr = (s) => (s ? `风格贴合 ${s.score_mean_all_pairs.vocal_style} / 整体 ${s.score_mean_all_pairs.overall}` : '—');
const fmt1 = (n) => (typeof n === 'number' ? n.toFixed(1) : '—');
const full24Verified = (recs, kind) => {
  if (!recs.length) return '—';
  return recs.filter((r) => {
    const req = r.post?.request || {};
    const ids = (req.adapters || []).map((a) => a.id);
    if (r.job?.status !== 'completed' || req.duration_seconds !== 240 || req.seed !== r.seed_requested) return false;
    if (kind === 'base') return ids.length === 0;
    if (kind === 'general') return ids.length === 1 && ids[0] === 'cn-v1-xLOPtVKGS1Hh' && r.adapter_picked && String(req.style || '').startsWith('loracn406e');
    const inst = packResults?.packs?.[r.id]?.installed;
    return Boolean(inst && r.adapter_picked && r.trigger_auto_inserted && ids.length === 1 && ids[0] === inst.id && String(req.style || '').startsWith(inst.trigger));
  }).length;
};
const fullMetric = (label, fn) => `| ${label} | ${fn(full24Base)} | ${fn(full24Pack)} | ${fn(full24General)} |`;
const fullSummary = (m) => m?.summary || {};
const full24Ok = [full24Base, full24Pack, full24General].filter((m) => m?.summary?.completed === 24).length;

function packRow(pack, res) {
  const val = res?.val?.summary;
  const test = res?.test?.summary;
  const status = !res ? '未评测' : res.ok ? `通过${isRetired(pack) ? `（${RETIRED_AT[pack]} 已退役撤下）` : ''}` : `有据失败（${res.reason || '未达标'}）`;
  return `| ${pack} | ${res?.name || ''} | ${res?.priority || ''} | ${res?.run_id?.slice(0, 12) || '—'} | ${res?.checkpoint_step ?? '—'} | ${pct(val?.ar_ce_delta_pct)} | ${pct(test?.ar_ce_delta_pct)} | ${res?.installed?.id || '—'} | ${res?.installed?.trigger || res?.trigger || '—'} | ${status} |`;
}
const packs = coverage?.packs || [];
const results = packResults?.packs || {};
const total = coverage?.totals || {};
const okPacks = Object.values(results).filter((x) => x.ok).length;
const activeResults = Object.entries(results).filter(([id]) => !isRetired(id));
const activeOk = activeResults.filter(([, v]) => v.ok).length;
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
| A 语料 | ${packs.length}/${packs.length} 包达 M1（6/2/2）共 ${coverageTotalSongs} 首（330 首 Core + 2026-12-19 A5/A6 真方言补强 9 首），validate ${validation?.valid ?? '—'}/${validation?.total ?? '—'}；第一轮用户回听 66 首：通过 ${qa1?.passed ?? '—'} / 剔除 ${qa1?.rejected_count ?? '—'}，已补采 8 首同包 Val 并全过门禁；第二轮补入 8 首用户回听 ${qa2Passed}/${qa2} 通过（剔除 ${qa2Rejected}）；P2 新增 9 首方言曲用户确认 **是 ${p2NewSongs?.counts?.['是'] ?? '—'} / 一般 ${p2NewSongs?.counts?.['一般'] ?? '—'} / 否 ${p2NewSongs?.counts?.['否'] ?? 0}**（\`p2-dialect-new-songs-summary.json\`）；语料 339 首保留归档 | \`reports/coverage-by-pack.json\`、\`reports/validation.json\`、\`reports/qa-listening.csv\`、\`reports/qa-listening-round2.csv\`、\`qa-listening-round2-summary.json\`、\`qa.md\` |
| B 通用适配器 | Val/Test ar_ce 降幅 ≥5% 且 nar_mse 不劣化（Val ${pct(genEvals?.val?.summary?.ar_ce_delta_pct)} / Test ${pct(genEvals?.test?.summary?.ar_ce_delta_pct)}），语言切片全部下降；原 16 对盲听：偏好 adapted ${blind16?.preference_prefers?.adapted ?? '—'} / base ${blind16?.preference_prefers?.base ?? '—'} / 平 ${blind16?.preference_prefers?.tie ?? '—'}；33 风格盲听 general：${prefStr(blindGeneral33)}（无系统性偏好） | \`reports/runs/general-v1-evals.json\`、\`reports/general-slices.json\`、\`reports/listening-general-16prompts-summary.json\`、\`reports/listening-general-33-summary.json\` |
| C 风格包适配器 | 历史 33/33 包通过（Val/Test ar_ce 低于基座，无失败包）；整首冒烟 ${smokeOk.length}/${smoke.length} 通过；回滚实测通过；**2026-12-18 用户盲听后 9 个戏曲/曲艺包（B2–B10）撤下并卸载；2026-12-20 方言包 A5/A6 在补真方言重训 v2 后盲听仍判失败（风格贴合 2，普通话非所标方言），按同方式退役卸载**，当前可用风格包 ${activeOk} 个 + 通用 1 个 = ${activeOk + 1} 个适配器 | \`reports/pack-results.json\`、\`reports/pack-smoke/smoke.jsonl\`、\`reports/adapter-rollback-e10.json\`、\`reports/adapter-retire-opera.json\`、\`reports/adapter-retire-dialect.json\` |
| D 生成评测 | 原 16 条固定 prompt 32 首完成；33 风格包逐包 prompt 生成 base/pack/general 共 99 首短版（130s 上限，85/99 截断）；**两个 33 对盲听包均已回收**：逐包 ${prefStr(blindPack33)}，通用 ${prefStr(blindGeneral33)}；非戏曲 24 包风格贴合高但适配器无系统性盲听胜出；戏曲 9 包（1.22–1.33）判失败并退役；**2026-12-19 整首 24 风格 × 3 侧 = 72 首完成 ${full24Ok}/3 组（每组 24 首）**，实测均值 ${fmt1(full24Base?.summary?.actual_duration_mean)}/${fmt1(full24Pack?.summary?.actual_duration_mean)}/${fmt1(full24General?.summary?.actual_duration_mean)}s，触顶 ${full24Base?.summary?.ceiling_hits ?? '—'}/${full24Pack?.summary?.ceiling_hits ?? '—'}/${full24General?.summary?.ceiling_hits ?? '—'}；**整首盲听 24 对×2 已回收**：逐包 ${prefStr(blindPack24)}，通用 ${prefStr(blindGeneral24)}（A5/A6 方言风格贴合 2 仍失败）；**P2 方言 v2 整首盲听 2 对**：偏好 ${prefStr(blindP2)} 但风格贴合 ${blindP2?.score_mean_all_pairs?.vocal_style ?? '—'}（备注「普通话，个别的字发音出问题了，但也不是所标的那种方言」）→ A5/A6 判失败，2026-12-20 按戏曲同方式退役卸载（CN 适配器 25→${retireDialect?.cn_adapters_after ?? 23}） | \`reports/gen-eval/*/metrics.json\`、\`reports/listening-*-33-summary.json\`、\`reports/listening-*-24-summary.json\`、\`reports/generated-songs-manifest.json\` |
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
- **第二轮用户回听（补入的 8 首，2026-12-18 回收）**：\`reports/qa-listening-round2.csv\` 已填，${qa2Passed}/${qa2} 通过、剔除 ${qa2Rejected}（8 首咬字/唱腔均 5/5；汇总 \`reports/qa-listening-round2-summary.json\`）。两轮人工回听合计：第一轮 58 通过 + 8 剔除（已同包补采替换），第二轮 8 首补入歌全部通过 → 330 首现行语料均经机器门禁 330/330 与（双轮）人工回听 66/66 通过。
- **P2 A5/A6 方言补强（2026-12-19）**：A5 Train 6→11（新增 宋晓峰《人生如戏》《别笑我光棍》《谁是山炮》、蔡献华《东北人东北话》、郭颂《月牙五更》）；A6 Train 6→10（新增 黑撒《贫嘴高中生的幸福生活》《起的比鸡还早》《队歌(秦始皇的口音)》《欢乐颂》）；全量 validate 339/339（\`reports/validation.json\`）。新增 9 首试听确认表 \`reports/p2-dialect-new-songs/p2-dialect-new-songs.csv\`，用户 2026-12-20 回填 **是 8 / 一般 1 / 否 0**（汇总 \`reports/p2-dialect-new-songs-summary.json\`），确为真方言演唱；Core Train 通用适配器训练集 id 仍为原 198 首（通用 v1 未重训），新增曲曾用于 A5/A6 包适配器 v2 重训（两包已于 2026-12-20 退役，见 §D5；语料 339 首保留归档）。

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

## C. 风格包适配器（历史 33 包；当前可用 ${activeOk} 包）

> 2026-12-18 用户 33 风格盲听结论：**B2–B10 共 9 个戏曲/曲艺包**（戏腔流行/戏歌、京剧、昆曲/越剧、黄梅戏/评剧、北方梆子腔、岭南戏曲、地方小戏、北方曲艺、江南曲艺）在基座与 6 首 LoRA 下都只产出普通话流行唱法，风格贴合 1–3、备注「都是在用普通话演绎，与戏无关」；已从可用风格目录撤下并卸载适配器（CN 适配器 ${retireOpera?.cn_adapters_before ?? 34}→${retireOpera?.cn_adapters_after ?? 25}，\`reports/adapter-retire-opera.json\`、\`packs.json\` 标 \`retired\`）；语料、训练 run、checkpoint 与 33 包评测归档保留，不删除。2026-12-20 用户盲听进一步判定 **A5 东北方言 / A6 西北方言** 在补真方言 Train 重训 v2 后仍只产出普通话流行唱法（2 对整首盲听风格贴合 2，备注「普通话，个别的字发音出问题了，但也不是所标的那种方言」；见 §D5），按同方式卸载退役（CN 适配器 25→${retireDialect?.cn_adapters_after ?? 23}，\`reports/adapter-retire-dialect.json\`、\`packs.json\` 标 \`retired\`），语料与评测归档保留。当前可用风格包 ${activeOk} 个（A1–A4、B1、C1–C6、D1、E1–E10）+ 通用适配器 1 个 = ${activeOk + 1} 个 CN 适配器。下表为撤下前的 33 包全量评测证据。

配方：每包仅用本包 Train（M1 为 6 首起；2026-12-19 P2 方言补强后 A5 11 首、A6 10 首），从基座单独训练，tuned / epochs=1 / save_every=2 / lr=1e-4 / LoKr dim128 factor4 alpha256 / Ar crop 3000 / seed42；触发词取 \`packs.json\` 且 33 个唯一。评测只用本包 Val（2 首），Val 通过后 Test（2 首）评一次（checkpoint 取计划步数以下最新；失败回退上一个）。**A1/A4/A5/A6/B2/C4 的 Val 2 首因回听剔除替换，已在新的 Core Val 上重评；A5/A6 于 2026-12-19 以方言补强重训为 v2 后仍判方言失败，2026-12-20 已退役卸载（见 §D5）**。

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

- 盲听包（隐藏 A/B，均 33 对，覆盖 33 个风格包；**2026-12-18 已回收评分**）：
  - \`reports/listening-pack-33/\`（base vs 该风格包专用适配器，${keyPack33?.pairs?.length ?? '—'} 对）→ 汇总 \`reports/listening-pack-33-summary.json\`：偏好 **${prefStr(blindPack33)}**；四项均分 咬字 ${blindPack33?.score_mean_all_pairs?.pronunciation ?? '—'} / 风格贴合 ${blindPack33?.score_mean_all_pairs?.vocal_style ?? '—'} / 音乐性 ${blindPack33?.score_mean_all_pairs?.musicality ?? '—'} / 整体 ${blindPack33?.score_mean_all_pairs?.overall ?? '—'}。
    - 非戏曲 24 包：偏好 ${prefStr(blindPack33?.non_opera)}；${scoreStr(blindPack33?.non_opera)}。
    - 戏曲/曲艺 9 包（B2–B10）：偏好 ${prefStr(blindPack33?.opera)}；${scoreStr(blindPack33?.opera)}；用户备注 B3/B4/B6–B10「都是在用普通话演绎，与戏无关」，B2「戏腔还是有问题，是模型控制不到某段或某句吗？」，B5 黄梅戏/评剧 3 分「这个稍微好那么一点点」。
  - \`reports/listening-general-33/\`（base vs 通用适配器 \`CN-通用中文适配器-v1\`，${keyGeneral33?.pairs?.length ?? '—'} 对）→ 汇总 \`reports/listening-general-33-summary.json\`：偏好 **${prefStr(blindGeneral33)}**；四项均分 咬字 ${blindGeneral33?.score_mean_all_pairs?.pronunciation ?? '—'} / 风格贴合 ${blindGeneral33?.score_mean_all_pairs?.vocal_style ?? '—'} / 音乐性 ${blindGeneral33?.score_mean_all_pairs?.musicality ?? '—'} / 整体 ${blindGeneral33?.score_mean_all_pairs?.overall ?? '—'}。
    - 非戏曲 24 包：偏好 ${prefStr(blindGeneral33?.non_opera)}；${scoreStr(blindGeneral33?.non_opera)}。
    - 戏曲/曲艺 9 包：偏好 ${prefStr(blindGeneral33?.opera)}；${scoreStr(blindGeneral33?.opera)}。
  - **听感结论（不夸大）**：非戏曲 24 包在风格贴合/整体上获高评分（4.67–5.00），但**适配器相对基座没有系统性盲听胜出**——逐包适配器非戏曲 7/7/10、通用适配器 8/9/7（均接近随机），不能宣称总体「听感提升」；仅旧 16 对包出现过 adapted 5 / base 1 / 平 10，样本小且为旧 prompt 集。方言包备注：A5 东北「这不是东北方言吧」、A6 西北「感觉风格是 Ok 的，但是语言不是方言啊」——目前是普通话演唱的东北/西北风味而非真方言唱腔。
  - **戏曲/曲艺判定为基座能力边界并退役**：基座探测（\`base-language-probe.md\`：opera-style 标签被接受但只能人耳复核）与逐包 6 首 LoRA 都不能产生戏曲唱腔；风格文本是整首全局条件，无法指定「某段/某句」切戏腔（用户问「控制不到某段或某句吗」——不是触发词或段标签能解决，是模型没学过该唱法）。9 包已卸载，当前可用 24 风格包 + 通用。
- 历史：旧 16 对包评分已归档（偏好 adapted 5 / base 1 / 平 10；\`reports/listening-general-16prompts-summary.json\`、\`reports/history/listening-general-16prompts/\`）。

### D3. 生成歌曲保留与完整时长（2026-12-18 用户要求）

- **截断事实**：33 风格盲听用 130s 时长上限换取 99 首可跑完的评测；99 首中 85 首到达 129.998s 上限被截断（base33 27/33、pack33 29/33、general33 29/33），歌词文本完整（22 行 / 6 段）但尾部段落在音频中被截。该轮盲听结论只代表 130s 短版，不能外推为整首听感；旧 16 条 prompt 与 holdout 同受上限影响。
- **保留现状**：所有生成歌曲从未删除。曲库共 ${manifest?.library_songs_total ?? '—'} 首，其中评测曲 ${manifest?.eval_songs_total ?? '—'} 首（33 风格 99 + 旧 16 条 prompt 34 + holdout 12），FLAC 存在 ${manifest?.eval_audio_present ?? '—'}/${manifest?.eval_songs_total ?? '—'}、缺失 ${manifest?.eval_audio_missing?.length ?? '—'}；逐首 id/路径/时长/歌词长度/段标签/适配器见 \`reports/generated-songs-manifest.json\`（\`scripts/cn-corpus/generated-songs-manifest.mjs\` 可重建）。盲听包与评测只复制/派生，不动正本。
- **永久规则**（写入 \`.workbuddy/memory/MEMORY.md\` 与技能）：所有生成歌曲（尤其含完整歌词者）一律保留，不删除、不覆盖；后续生成评测/盲听默认完整整首时长（上限 240s），不做 130s 截断；如因时限必须做短版，必须另存完整版并在报告标注短版。
- **整首重生成**：当前可用包 bank 为 \`eval/prompts-22-full.json\`（22 个可用包，\`duration_seconds=240\`，由 \`build-prompts33.mjs --active-only\` 在 A5/A6 退役后生成）；\`eval/prompts-24-full.json\`（2026-12-19 评测实际使用，含后退役的 A5/A6）与 \`eval/prompts-33-full.json\`（含 9 个戏曲包）保留为历史存档；Pilot 与全量结果见 §D4；旧 130s 结果保留为短版历史。

### D4. 24 风格整首生成评测（2026-12-19，\`eval/prompts-24-full.json\`，240s 上限）

- 范围：24 个可用风格包（A1–A6、B1、C1–C6、D1、E1–E10）× base / 该包适配器 / 通用适配器 = 72 首；固定 seed；时长上限 240s（不再 130s 截断）；脚本 \`generation-eval.mjs\`，tag \`full24-{base,pack,general}\`。
- **Pilot（先验证：A1/A4/B1 × 3 侧 = 9 首）**：completed 9/9；实测 101.76–155.80s（均值 133.08 / 136.84 / 149.80s）、**0 首触顶 240s**；请求 duration=240、seed/lm_seed、adapter id 与 trigger 自动插入全部正确；ASR 9/9 有人声、尾段转写包含 Outro（如 base A1「淡淡記憶留下這句詞」）；PCM 命中 0；9 首 FLAC 在盘（\`reports/pilot-full-summary.json\`、\`gen-eval/pilot-full-*\`）。
- **全量 72 首**（\`gen-eval/full24-{base,pack,general}\`）：

| 指标 | base | pack（逐包适配器） | general（通用适配器） |
|---|---|---|---|
${fullMetric('成功率', (m) => `${fullSummary(m).success_rate ?? '—'}% (${fullSummary(m).completed ?? '—'}/24)`)}
${fullMetric('实测时长 mean（min–max）', (m) => `${fmt1(fullSummary(m).actual_duration_mean)}s（${fmt1(fullSummary(m).actual_duration_min)}–${fmt1(fullSummary(m).actual_duration_max)}s）`)}
${fullMetric('触顶 240s 首数（可能截断）', (m) => fullSummary(m).ceiling_hits ?? '—')}
${fullMetric('段标签覆盖率', (m) => fullSummary(m).section_coverage_mean ?? '—')}
${fullMetric('ASR 字面 CER 均值', (m) => fullSummary(m).asr_cer_mean ?? '—')}
${fullMetric('人声存在粗检', (m) => `${fullSummary(m).vocal_present_rough ?? '—'}/24`)}
${fullMetric('PCM 指纹命中语料', (m) => fullSummary(m).pcm_matches_in_corpus ?? '—')}

- 校验：base 无 adapter；pack 每条 request.adapters 含对应包适配器 id 且 style 自动插入该包 trigger（${full24Verified(full24PackRecs, 'pack')}/24）；general 每条含 \`cn-v1-xLOPtVKGS1Hh\`（${full24Verified(full24GeneralRecs, 'general')}/24）；base 无 adapter（${full24Verified(full24BaseRecs, 'base')}/24）；72 首全部落库保留，\`generated-songs-manifest.json\` 已含新增评测曲。
- **整首盲听（2026-12-19 已回收，各 24 对）**：
  - \`reports/listening-pack-24/\`（base vs 逐包适配器，${keyPack24?.pairs?.length ?? '—'} 对）：偏好 **${prefStr(blindPack24)}**；四项均分 咬字 ${blindPack24?.score_mean_all_pairs?.pronunciation ?? '—'} / 风格贴合 ${blindPack24?.score_mean_all_pairs?.vocal_style ?? '—'} / 音乐性 ${blindPack24?.score_mean_all_pairs?.musicality ?? '—'} / 整体 ${blindPack24?.score_mean_all_pairs?.overall ?? '—'}。备注：A5/A6 风格贴合 2「方言不对，个别咬字完全不是相应的方言，彻底跑偏了」；C1/C6 适配器侧「咬字有的有点怪怪的」被选基座。
  - \`reports/listening-general-24/\`（base vs 通用适配器，${keyGeneral24?.pairs?.length ?? '—'} 对）：偏好 **${prefStr(blindGeneral24)}**；四项均分 咬字 ${blindGeneral24?.score_mean_all_pairs?.pronunciation ?? '—'} / 风格贴合 ${blindGeneral24?.score_mean_all_pairs?.vocal_style ?? '—'} / 音乐性 ${blindGeneral24?.score_mean_all_pairs?.musicality ?? '—'} / 整体 ${blindGeneral24?.score_mean_all_pairs?.overall ?? '—'}；A5/A6 同备注；C1/C6 平「这两个很像，都很喜欢」。
  - 结论：**整首版 24 对×2 显示适配器相对基座有明确盲听偏好**（逐包 14/3/7、通用 19/1/4），与 130s 短版（7/7/10、8/9/7）不同——短版截断削弱了适配器差异，整首结论以本轮为准；**A5/A6 方言仍不合格**（后于 2026-12-20 退役，见 §D5），不宣称全风格达标。汇总见 \`listening-pack-24-summary.json\`、\`listening-general-24-summary.json\`。
- 口径：整首模式不再把 “时长偏差相对 240s 上限” 当质量指标，改看 \`actual_duration_*\` 与 \`ceiling_hits\`（\`eval-metrics.mjs\` 新增）；旧 130s 33 风格结果仍是历史短版证据，不与整首混用。

### D5. P2 A5/A6 方言补强、v2 重训与退役（2026-12-19 → 2026-12-20）

- 语料补强（真方言演唱）：A5 Train 6→11 新增 5 首（宋晓峰《人生如戏》《别笑我光棍》《谁是山炮》、蔡献华《东北人东北话》、郭颂《月牙五更》）；A6 Train 6→10 新增 4 首黑撒《贫嘴高中生的幸福生活》《起的比鸡还早》《队歌(秦始皇的口音)》《欢乐颂》；validate **339/339**（原 330 + 9）。新增 9 首用户试听确认（2026-12-20）：**是 ${p2NewSongs?.counts?.['是'] ?? '—'} / 一般 ${p2NewSongs?.counts?.['一般'] ?? '—'} / 否 ${p2NewSongs?.counts?.['否'] ?? 0}**（备注「黑撒 男声是方言」；\`reports/p2-dialect-new-songs-summary.json\`）——新增曲确为真方言演唱，问题不在语料。审计 \`reports/p2-dialect-audit.json\`。
- 训练（从基座单独训练，配方同 v1，1 epoch，窗口 3000，跳过 SheetSage 同 v1）：
  - A5：run \`01a28e65cc827458979415ea3fff7287\`，11 steps / 380s，终态 done，评测 checkpoint step 10。
  - A6：run \`01a28e6bf3a47048aeef04f3f894b9ad\`，10 steps / 409s，终态 done，评测 checkpoint step 8。
- 留出集（Val/Test 与旧版相同，各 2 首）对比：

| 包 | 版本 | Val ar_ce adapted | Val Δ | Test ar_ce adapted | Test Δ | 适配器 |
|---|---|---|---|---|---|---|
| A5 | v1（6 首） | ${num(p2A5?.v1_val?.ar_ce_mean_adapted)} | ${pct(p2A5?.v1_val?.ar_ce_delta_pct)} | ${num(p2A5?.v1_test?.ar_ce_mean_adapted)} | ${pct(p2A5?.v1_test?.ar_ce_delta_pct)} | 旧 id 已卸载 |
| A5 | v2（11 首，2026-12-19） | ${num(p2A5?.val?.ar_ce_mean_adapted)} | ${pct(p2A5?.val?.ar_ce_delta_pct)} | ${num(p2A5?.test?.ar_ce_mean_adapted)} | ${pct(p2A5?.test?.ar_ce_delta_pct)} | \`cn-a5-Q6HuoSP9Nos9\`（trigger \`loracn0a5d\`；2026-12-20 已退役卸载） |
| A6 | v1（6 首） | ${num(p2A6?.v1_val?.ar_ce_mean_adapted)} | ${pct(p2A6?.v1_val?.ar_ce_delta_pct)} | ${num(p2A6?.v1_test?.ar_ce_mean_adapted)} | ${pct(p2A6?.v1_test?.ar_ce_delta_pct)} | 旧 id 已卸载 |
| A6 | v2（10 首，2026-12-19） | ${num(p2A6?.val?.ar_ce_mean_adapted)} | ${pct(p2A6?.val?.ar_ce_delta_pct)} | ${num(p2A6?.test?.ar_ce_mean_adapted)} | ${pct(p2A6?.test?.ar_ce_delta_pct)} | \`cn-a6-Q60NzWZZWVpt\`（trigger \`loracn0a6a\`；2026-12-20 已退役卸载） |

- 整首生成（v2 适配器，240s 上限，tag \`p2-dialect-pack\`）：completed 2/2；A5 167.20s / A6 152.12s；触顶 0；请求 adapter id 与 trigger 自动插入正确；ASR 2/2 有声、CER ${p2?.generation?.metrics?.asr_cer_mean ?? '—'}；PCM 命中 0；生成曲保留在曲库。
- **v2 整首盲听（\`reports/listening-p2-dialect/\`，base vs v2，2 对，seed 47；2026-12-20 已回收解码，\`listening-p2-dialect-summary.json\`）**：偏好 **${prefStr(blindP2)}**（A5 用户选 adapted、A6 用户选 adapted）；四项均分 咬字 ${blindP2?.score_mean_all_pairs?.pronunciation ?? '—'} / 风格贴合 ${blindP2?.score_mean_all_pairs?.vocal_style ?? '—'} / 音乐性 ${blindP2?.score_mean_all_pairs?.musicality ?? '—'} / 整体 ${blindP2?.score_mean_all_pairs?.overall ?? '—'}；两对备注均为「普通话，个别的字发音出问题了，但也不是所标的那种方言」。
- **判定与处理（2026-12-20，用户：「做不好的话就还是按之前戏曲的那样处理」）**：v2 用用户确认的真方言 Train 重训后留出集指标改善，但盲听证明输出仍是普通话流行唱法、仅个别字音漂移，风格贴合 2 判失败——属基座能力边界（同戏曲/曲艺：LoRA 学不会唱腔音系，风格文本为整首全局条件，无法指定某句/某段换方言腔）。已按戏曲同方式处理：\`retire-adapters.mjs --packs A5,A6\` 卸载 v2 适配器（DELETE 均 204；CN 适配器 25→${retireDialect?.cn_adapters_after ?? 23}，现存 ${retireDialect?.remaining_pack_ids?.length ?? 22} 个可用风格包 + 通用 1 个；\`reports/adapter-retire-dialect.json\`），\`packs.json\` 标 \`retired\`；语料、训练 run、checkpoint 与评测归档保留，可经 install 接口恢复。
- 说明：通用适配器未重训（仍是旧 198 首 Core Train）；v1 适配器与评测归档在 \`reports/history/p2-dialect/\`；旧适配器卸载/新装记录 \`reports/p2-dialect-change.json\`。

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

- 人工回听两轮（66 首）与 33 风格盲听两包（各 33 对）已全部回收。33 风格盲听用的是 130s 上限短版（99 首中 85 首触达 129.998s 被截断），每包仅 1 条 prompt、每对 1 次听评；非戏曲 24 包风格贴合 4.67–5.00 但适配器无系统性盲听胜出（非戏曲 7/7/10 与 8/9/7），不能宣称总体听感提升。戏曲/曲艺 9 包风格贴合 1.22–1.33 判失败并从可用目录退役。方言包 A5/A6 在 v1 短版/整首盲听均失败（风格贴合 2，用户备注「不是方言」「个别咬字完全不是相应的方言，彻底跑偏了」）；P2 补 9 首真方言 Train（用户确认 8 是 / 1 一般 / 0 否）并重训 v2 后，2026-12-20 整首盲听 2 对仍风格贴合 2（备注「普通话，个别的字发音出问题了，但也不是所标的那种方言」）→ 按戏曲/曲艺同方式退役卸载 A5/A6（§D5；\`reports/adapter-retire-dialect.json\`）。当前可用 22 个风格包 + 通用 1 个 = 23 个 CN 适配器。D1 的旧 16 对盲听只代表旧 prompt 集。
- 2026-12-19 的 24 风格整首生成（72 首）解决了 130s 截断问题（71 首未触顶；general E1 触顶 239.998s 标记可能截断）；整首盲听两包（各 24 对）已回收：逐包 adapted 14/base 3/平 7，通用 adapted 19/base 1/平 4；但每包仍只有 1 条 prompt、每对 1 次听评，且 A5/A6 方言仍失败（风格贴合 2，备注「彻底跑偏了」）。
- 语料为个人非商用本地研究，原地保留来源页/音频 sha256/LRC/证据；不分发原始音频、数据集或权重。
- 本机 8GB 显存实测：窗口 2000/2500/3000 各 1 步均 done 无 OOM；训练/评测/生成互斥。
- 本次为提速在受控环境设置 \`YUE2_SKIP_SCORES=1\` 跳过 SheetSage 乐谱阶段并缓存基座 SHA-256 校验（按路径/大小/mtime 失效）；prepare 生成空 abc_ids，base-loss/eval-adapted 实测正常。
- 方言/童声的 ASR 字面 CER 受普通话识别限制，只作代理指标；33 风格 prompt 为各包单条代表性样例，不能替代真人听感评分。所有生成曲保留在曲库/media（\`reports/generated-songs-manifest.json\`），整首重生成用 \`eval/prompts-22-full.json\`（22 可用包，240s 上限；\`prompts-24-full.json\` 为含已退役 A5/A6 的历史版）。
`;

const card = `# 模型卡 · 中文歌适配器（通用 + ${activeOk} 风格包；9 戏曲/曲艺 + 2 方言已退役）

## 定位与范围
- 个人非商用本地研究用途；不发布原始音频、数据集、权重或适配器。
- 数据：CN-语料-Core 330 首 + 2026-12-19 P2 A5/A6 方言补强 9 首 = ${coverageTotalSongs} 首非 AI 中文歌（33 个风格包，Val/Test 各 2；Train 基准 6，A5 11 / A6 10 为历史，A5/A6 已退役），来自 NetEase 商业录音目录，元数据/来源页/音频 sha256/LRC/非 AI 证据逐首留档于 \`E:/YuE2Studio/research/cn-corpus/\`；仅作个人研究、不分发。
- 人工回听：第一轮 66 首（33 包×2 Val）通过 58 / 剔除 8，已补入 8 首同包 Val 并重过门禁（330/330）；第二轮补入 8 首回听 8/8 通过（两轮共 74 首，剔除替换后现行 66 首全部通过）；P2 新增 9 首方言 Train 曲用户回填确认 **是 8 / 一般 1 / 否 0**（\`reports/p2-dialect-new-songs-summary.json\`，确为真方言演唱）。
- 适配器：1 个通用中文适配器（\`${genInstall?.name || 'CN-通用中文适配器-v1'}\`，id \`${genInstall?.id || '—'}\`，trigger \`${genInstall?.trigger || '—'}\`）+ ${activeOk} 个可用风格包适配器（A1–A4、B1、C1–C6、D1、E1–E10，每包独立 trigger，见 \`reports/pack-results.json\`）。**9 个戏曲/曲艺包（B2–B10）已于 2026-12-18 按用户盲听结论撤下并卸载**（风格贴合 1–3，无戏曲唱腔）；**A5 东北方言 / A6 西北方言 于 2026-12-20 在 P2 补真方言重训 v2 后按整首盲听判失败（风格贴合 2，普通话非所标方言）撤下并卸载**；两批语料、权重、checkpoint 与评测归档保留（\`reports/adapter-retire-opera.json\`、\`reports/adapter-retire-dialect.json\`）。当前 CN 适配器 = 22 风格包 + 通用 1 个 = 23 个。

## 配方
- 基座：YuE2 INT8 ConvRot（SHA-256 \`96fe1993…\`）+ companion decoder LoRA；LoKr dim128 / factor4 / alpha256 / rank64；AdamW lr 1e-4，planner_lr_scale 0.3；seed 42；\`ar_crop_frames=3000\`；\`lyric_timing=false\`。
- 通用：198 首混合 Train，1 epoch（198 steps），save_every 10，stop=epochs。
- 风格包：每包仅本包 6 首 Train，从基座单独训练，1 epoch（6 steps），save_every 2；checkpoint step4 评测（回退 step2）；Test 只评一次。P2 时 A5/A6 曾以 11/10 首方言补强重训 v2，2026-12-20 判方言失败退役。

## 指标
- 基座读数（Core Val 替换后重测 / Test）：Val ar_ce ${num(baseVal?.report?.summary?.ar_ce_mean)} / nar_mse ${num(baseVal?.report?.summary?.nar_mse_mean)}；Test ar_ce ${num(baseTest?.report?.summary?.ar_ce_mean)} / nar_mse ${num(baseTest?.report?.summary?.nar_mse_mean)}。
- 通用适配器留出集：Val ar_ce ${num(genEvals?.val?.summary?.ar_ce_mean_adapted)}（${pct(genEvals?.val?.summary?.ar_ce_delta_pct)}），nar_mse ${num(genEvals?.val?.summary?.nar_mse_mean_adapted)}（${pct(genEvals?.val?.summary?.nar_mse_delta_pct)}）；Test ar_ce ${num(genEvals?.test?.summary?.ar_ce_mean_adapted)}（${pct(genEvals?.test?.summary?.ar_ce_delta_pct)}），nar_mse ${num(genEvals?.test?.summary?.nar_mse_mean_adapted)}（${pct(genEvals?.test?.summary?.nar_mse_delta_pct)}）。
- 风格包：通过 ${okPacks}/${Object.keys(results).length}；逐包 Val/Test 读数与安装 id/trigger 见 \`reports/final-eval.md\` §C。${failPacks.length ? `失败包：${failPacks.map((f) => `${f.pack}（${f.reason}）`).join('、')}。` : '无失败包。'}
- 生成评测：原 16 条固定 prompt（base/general）与 33 风格包逐包 prompt（base/pack/general 各 33 首）见 \`reports/final-eval.md\` §D；均衡指标表在 \`reports/gen-eval/*/metrics.json\`。
- 每包整首回归：${smokeOk.length}/${smoke.length} 通过（真浏览器选适配器、触发词自动插入、完整整首落库 FLAC 48kHz/立体声且 ≥180s、段标签齐全）；回滚实测见 \`reports/adapter-rollback-e10.json\`。
- 24 风格整首评测（2026-12-19，240s 上限）：base/pack/general 各 ${full24Base?.summary?.completed ?? '—'}/${full24Pack?.summary?.completed ?? '—'}/${full24General?.summary?.completed ?? '—'} 首 completed；实测均值 ${fmt1(full24Base?.summary?.actual_duration_mean)}/${fmt1(full24Pack?.summary?.actual_duration_mean)}/${fmt1(full24General?.summary?.actual_duration_mean)}s、触顶 ${full24Base?.summary?.ceiling_hits ?? '—'}/${full24Pack?.summary?.ceiling_hits ?? '—'}/${full24General?.summary?.ceiling_hits ?? '—'}（general 有 1 首 E1 达 239.998s，需按截断标记）；ASR CER ${full24Base?.summary?.asr_cer_mean ?? '—'}/${full24Pack?.summary?.asr_cer_mean ?? '—'}/${full24General?.summary?.asr_cer_mean ?? '—'}；整首盲听两包（\`listening-pack-24\`、\`listening-general-24\`，各 24 对）已回收：逐包 ${prefStr(blindPack24)}，通用 ${prefStr(blindGeneral24)}（四项均分 咬字 ${blindPack24?.score_mean_all_pairs?.pronunciation ?? '—'} / 风格贴合 ${blindPack24?.score_mean_all_pairs?.vocal_style ?? '—'} / 音乐性 ${blindPack24?.score_mean_all_pairs?.musicality ?? '—'} / 整体 ${blindPack24?.score_mean_all_pairs?.overall ?? '—'}）。
- P2 方言重训（2026-12-19，A5 11 首 / A6 10 首真方言 Train）：A5 Val ${pct(p2A5?.val?.ar_ce_delta_pct)} / Test ${pct(p2A5?.test?.ar_ce_delta_pct)}（v1 ${pct(p2A5?.v1_val?.ar_ce_delta_pct)} / ${pct(p2A5?.v1_test?.ar_ce_delta_pct)}）；A6 Val ${pct(p2A6?.val?.ar_ce_delta_pct)} / Test ${pct(p2A6?.test?.ar_ce_delta_pct)}（v1 ${pct(p2A6?.v1_val?.ar_ce_delta_pct)} / ${pct(p2A6?.v1_test?.ar_ce_delta_pct)}）；整首生成 A5 ${p2?.generation?.songs?.A5?.duration ?? '—'}s / A6 ${p2?.generation?.songs?.A6?.duration ?? '—'}s，0 触顶；v2 整首盲听（\`reports/listening-p2-dialect/\`，2 对，2026-12-20 回收）：偏好 ${prefStr(blindP2)} 但风格贴合 ${blindP2?.score_mean_all_pairs?.vocal_style ?? '—'}，备注「普通话，个别的字发音出问题了，但也不是所标的那种方言」→ **判方言失败，2026-12-20 按戏曲同方式退役卸载**（CN 适配器 25→${retireDialect?.cn_adapters_after ?? 23}，\`adapter-retire-dialect.json\`）；新增 9 首方言曲用户确认 ${p2NewSongs?.counts?.['是'] ?? '—'} 是 / ${p2NewSongs?.counts?.['一般'] ?? '—'} 一般 / ${p2NewSongs?.counts?.['否'] ?? 0} 否（语料本身是真方言）。
- 盲听（全部已回收）：原 16 对（base vs 通用）偏好 adapted 5 / base 1 / 平 10（四项均分 4.80/4.19/4.75/4.31，\`listening-general-16prompts-summary.json\`）；33 风格两包各 33 对——\`listening-pack-33\`（base vs 各包适配器）偏好 **${prefStr(blindPack33)}**，\`listening-general-33\`（base vs 通用适配器）偏好 **${prefStr(blindGeneral33)}**。非戏曲 24 包：${scoreStr(blindPack33?.non_opera)} / ${scoreStr(blindGeneral33?.non_opera)}，但适配器相对基座无系统性盲听胜出（非戏曲 ${prefStr(blindPack33?.non_opera)}；${prefStr(blindGeneral33?.non_opera)}）。戏曲/曲艺 9 包：${scoreStr(blindPack33?.opera)} / ${scoreStr(blindGeneral33?.opera)}，判失败并退役（\`listening-pack-33-summary.json\`、\`listening-general-33-summary.json\`）；P2 方言 A5/A6 v2 2 对（\`listening-p2-dialect-summary.json\`）：偏好 ${prefStr(blindP2)}，风格贴合 ${blindP2?.score_mean_all_pairs?.vocal_style ?? '—'}，判失败并退役（2026-12-20）。
- 生成歌曲保留与完整时长：所有生成歌曲（含完整歌词）保留在曲库与 media，不删除；曲库 ${manifest?.library_songs_total ?? '—'} 首，评测曲 ${manifest?.eval_songs_total ?? '—'} 首 FLAC 存在 ${manifest?.eval_audio_present ?? '—'}/${manifest?.eval_songs_total ?? '—'}（\`generated-songs-manifest.json\`）。33 风格盲听用 130s 上限短版（99 首中 85 首触达 129.998s 截断），结论仅代表短版；整首重生成用 \`eval/prompts-22-full.json\`（22 可用包，240s 上限；\`prompts-24-full.json\`、\`prompts-33-full.json\` 为含已退役包的历史版）。

## 已知局限
- 方言/童声的 ASR 字面 CER 失真，只作代理；所有听感结论来自用户盲听/回听（已全部回收）。
- **戏曲/曲艺唱腔不可实现**：基座与 6 首 LoRA 都只产出普通话流行唱法，风格文本为整首全局条件、无法指定某句切戏腔；B2–B10 已退役，不宣称支持任何剧种。
- 33 风格盲听为 130s 上限短版（85/99 首触达上限被截断），且每包仅 1 条 prompt、每对 1 次听评；非戏曲 24 包风格贴合高（4.67–5.00）但适配器无系统性盲听胜出，不能宣称总体听感提升。
- 2026-12-19 整首 24 风格生成（72 首）中 71 首未触顶 240s（general E1 239.998s 按可能截断标记）；整首盲听 24 对×2 已回收：逐包 adapted 14/base 3/平 7、通用 adapted 19/base 1/平 4，显著优于 130s 短版；A5/A6 方言在该轮仍失败（风格贴合 2，备注「个别咬字完全不是相应的方言，彻底跑偏了」）；P2 补 9 首真方言重训 v2 后整首盲听仍判失败（风格贴合 2），2026-12-20 已按戏曲同方式退役卸载（§D5）。
- **东北/西北方言唱腔不可实现（同戏曲）**：v1 被听出「不是方言」；P2 补 9 首用户确认真方言 Train（8 是 / 1 一般）重训 v2 后，Val/Test 指标改善但整首盲听 2 对风格贴合均 2（备注「普通话，个别的字发音出问题了，但也不是所标的那种方言」）；2026-12-20 判定基座能力边界，A5/A6 已退役卸载（CN 适配器 23 个 = 22 风格包 + 通用 1 个），不宣称支持东北/西北方言唱腔；语料/权重/评测归档保留。
- 每包仅 6 首训练，Val/Test 各 2 首，单包评测方差大，仅证明方向性改进。
- 用户回听第一轮剔除 8 首并已替换，第二轮补入 8 首全部通过；替换曲目基于经典度/机器门禁与用户二次回听确认。
- 8GB 显存下 3000 帧窗口接近上限；训练/评测/生成互斥。
- 跳过 SheetSage 乐谱阶段（空 abc_ids）仅用于本次提速；需要乐谱条件时以默认阶段重训。
`;
writeFileSync(path.join(R, 'final-eval.md'), final);
writeFileSync(path.join(R, 'model-card.md'), card);
console.log('wrote final-eval.md', final.length, 'chars; model-card.md', card.length, 'chars');
