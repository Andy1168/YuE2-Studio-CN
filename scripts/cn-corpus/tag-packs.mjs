#!/usr/bin/env node
// Tags selected corpus songs with one primary_pack from scripts/cn-corpus/packs.json,
// writes meta.json + registry/corpus.jsonl, and emits reports/coverage-by-pack.json
// (33 packs x train/val/test counts and gaps against the M1 6/2/2 quota).
//   node scripts/cn-corpus/tag-packs.mjs [--all-normalized]
import {
  CORPUS, SONGS, REGISTRY, REPORTS, readJson, cjkChars,
} from './lib.mjs';
import { readFileSync, existsSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const packsFile = path.join(HERE, 'packs.json');

// Explicit primary pack for the 70-song Pilot set (one song -> one primary pack;
// secondary_genres keep cross-style labels that do not participate in quota).
const PACK_BY_SLUG = {
  'beyond-haikuokong-1993': 'A1',
  'chenbaiqiang-yishengheqiu-1989': 'A1',
  'likeqin-hongri-1992': 'A1',
  'luowen-shizishanxia-1979': 'A1',
  'luowen-xiaolifeidao-1978': 'A1',
  'xuguanjie-banjinbaliang-1976': 'A1',
  'huangfei-zhuizhuizhui-2000': 'A2',
  'jianghui-jiahou-2003': 'A2',
  'yeqitian-aipincaihuiying-1988': 'A2',
  'wutiaoren-wentichuxian-2009': 'A2',
  'chenyongtao-toubaigeni-1990s': 'A3',
  'zhengrongxin-ajiuhuaya-2010s': 'A3',
  'xiedi-laozi-mingtian-bushangban-2010s': 'A4',
  'ershoumeigui-yueyawugeng-2020s': 'A5',
  'xuecun-dongbeiren-doushi-huoleifeng-2000s': 'A5',
  'heisa-mingfanzhixiang-2010s': 'A6',
  'denglijun-danyuanrenchangjiu': 'B1',
  'hetu-qingjintianxia': 'B1',
  'huozun-juanzhulian': 'B1',
  'yanghongji-gungun-changjiang-dongshishui': 'B1',
  'liyugang-chiling-2020': 'B2',
  'yinlin-qiansixi-2015': 'B2',
  'meilanfang-guifeiyuijiu': 'B3',
  'meilanfang-susanqijie-1950s': 'B3',
  'wangwenjuan-xuyulan-duxixiang-1960s': 'B4',
  'malan-zanrenjian-1980s': 'B5',
  'xinfengxia-huaweimei': 'B5',
  'xiaoxiangyu-shuoshui-nvziburunans-1990s': 'B6',
  'liguyi-liuhaikanqiao-1980s': 'B8',
  'maoshanyu-yanyanzuomei-2000s': 'B8',
  'tianjin-shidiao-qiujing-1980s': 'B9',
  'jiangyuequan-yuzhuting-antangrenmu-1980s': 'B10',
  'yuhongxian-dielianhua-dalishuyi': 'B10',
  'yanwenwen-nairen-yuandelifang-1990s': 'C1',
  'chenglin-xintianyou': 'C1',
  'songzuying-longchuandiao': 'C2',
  'yushuqin-bianhualan-1980s': 'C2',
  'jiangdawei-kangdingqingge-1990s': 'C3',
  'zhongguo-minge-taiyangchulai-xiyangyang': 'C3',
  'guosong-wusulichuange': 'C4',
  'pengliyuan-bangeyueliang-1990s': 'C5',
  'xinshidai-mingeyuedui-qingchunwuqu-1990s': 'C5',
  'caidan-zhuomao-beijingdejinshan': 'C6',
  'dedema-meilidecaoyuan-1990s': 'C6',
  'yaoli-meigui-meigui-woaini': 'D1',
  'zhouxuan-yeshanghai': 'D1',
  'caiqin-beiyiwang-de-shiguang-1980s': 'E1',
  'caiqin-qiasi-nidewenrou': 'E1',
  'denglijun-tianmimi-1979': 'E1',
  'denglijun-yueliang-daibiaowodexin-1977': 'E1',
  'surui-jiugan-tangmainu': 'E1',
  'feixiang-dongtianli-deyibahuo': 'E2',
  'honghong-tianlu': 'E2',
  'liguyi-xianglian-1980s': 'E2',
  'naying-wulikanhua': 'E2',
  'laolang-tongzhuodeni': 'E4',
  'songdongye-dongxiaojie': 'E4',
  'yebei-baiyipiaopiao-de-niandai': 'E4',
  'cuijian-huafangguniang-1989': 'E5',
  'tongyang-gongluzhige-2008': 'E5',
  'zhangchu-mayimayi-1994': 'E5',
  'gai-kongchengji': 'E6',
  'regou-chabuduo-xiansheng': 'E6',
  'fangdatong-aiaiai': 'E7',
  'wangruolin-migong': 'E7',
  'zhangqiang-ludengxia-de-xiaoguniang': 'E8',
  'rangwomen-dangshuangjiang-tongsheng': 'E9',
  'xiaoyanzi-ertongge': 'E9',
  'changjiang-zhige-yinxiumei': 'E10',
  'gechang-zuguo-dahchang': 'E10',
};

const args = process.argv.slice(2);
const allNormalized = args.includes('--all-normalized');

function main() {
  const packsDoc = readJson(packsFile);
  if (!packsDoc?.packs?.length) throw new Error('packs.json missing');
  const packs = packsDoc.packs;
  if (packs.length !== 33) throw new Error(`expected 33 packs, got ${packs.length}`);
  const ids = new Set(packs.map((p) => p.id));
  const triggers = new Set(packs.map((p) => p.trigger));
  if (ids.size !== packs.length) throw new Error('duplicate pack id');
  if (triggers.size !== packs.length) throw new Error('duplicate trigger');

  const seedsFile = path.join(HERE, 'seeds.json');
  const seeds = existsSync(seedsFile) ? JSON.parse(readFileSync(seedsFile, 'utf8')) : [];
  const seedBySlug = new Map(seeds.map((s) => [s.slug, s]));
  const selected = readJson(path.join(REGISTRY, 'selected.json'));
  const selectedSet = new Set(selected?.selected || []);

  const slugs = existsSync(SONGS) ? readdirSync(SONGS).filter((s) => existsSync(path.join(SONGS, s, 'normalized', 'meta.json'))) : [];
  const targetSlugs = slugs.filter((s) => {
    if (!allNormalized && selectedSet.size && !selectedSet.has(s)) return false;
    return Boolean(PACK_BY_SLUG[s] || seedBySlug.get(s)?.pack);
  });

  let tagged = 0;
  const missing = [];
  for (const slug of targetSlugs) {
    const metaFile = path.join(SONGS, slug, 'normalized', 'meta.json');
    const meta = readJson(metaFile);
    const pack = PACK_BY_SLUG[slug] || seedBySlug.get(slug)?.pack;
    if (!pack || !ids.has(pack)) { missing.push(slug); continue; }
    meta.primary_pack = pack;
    if (!Array.isArray(meta.secondary_genres)) meta.secondary_genres = [];
    if (!Array.isArray(meta.secondary_packs)) meta.secondary_packs = [];
    writeFileSync(metaFile, JSON.stringify(meta, null, 2));
    tagged++;
  }
  if (missing.length) console.log('UNTAGGED', missing.join(', '));

  // rebuild registry/corpus.jsonl from tagged songs only (selected set when present)
  const rows = [];
  for (const slug of slugs) {
    if (!allNormalized && selectedSet.size && !selectedSet.has(slug)) continue;
    const meta = readJson(path.join(SONGS, slug, 'normalized', 'meta.json'));
    if (!meta || !meta.primary_pack) continue;
    rows.push({
      slug, id: meta.id, title: meta.title, artist: meta.artist, album: meta.album,
      release_year: meta.release_year, bucket: meta.bucket, language_tag: meta.language_tag,
      primary_genre: meta.primary_genre, primary_pack: meta.primary_pack,
      secondary_packs: meta.secondary_packs || [],
      duration_sec: meta.duration_sec, vocal_start_sec: meta.vocal_start_sec,
      lyric_lines: meta.lyric_lines, section_tags: meta.section_tags, split: meta.split,
      bpm: meta.bpm, audio_sha256: meta.audio_sha256, style: meta.style,
      flags: meta.quality_flags || [],
    });
  }
  writeFileSync(path.join(REGISTRY, 'corpus.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : ''));

  const quota = packsDoc.quota;
  const counts = Object.fromEntries(packs.map((p) => [p.id, { train: 0, val: 0, test: 0 }]));
  for (const r of rows) {
    if (!counts[r.primary_pack]) counts[r.primary_pack] = { train: 0, val: 0, test: 0 };
    counts[r.primary_pack][r.split] = (counts[r.primary_pack][r.split] || 0) + 1;
  }
  const packReports = packs.map((p) => {
    const c = counts[p.id] || { train: 0, val: 0, test: 0 };
    const need = quota.m1;
    const gap = {
      train: Math.max(0, need.train - c.train),
      val: Math.max(0, need.val - c.val),
      test: Math.max(0, need.test - c.test),
    };
    const meetsM1 = gap.train === 0 && gap.val === 0 && gap.test === 0;
    const meetsM2 = c.train >= quota.m2.train && c.val >= quota.m2.val && c.test >= quota.m2.test;
    const candidateSeeds = seeds.filter((s) => s.pack === p.id).length;
    return {
      id: p.id, name: p.name, group: p.group, priority: p.priority, trigger: p.trigger,
      language_tag: p.language_tag, quota_m1: need, quota_m2: quota.m2,
      counts: { ...c, total: c.train + c.val + c.test },
      gap, meets_m1: meetsM1, meets_m2: meetsM2,
      candidate_seeds: candidateSeeds,
    };
  });
  const totals = packReports.reduce((t, p) => {
    t.train += p.counts.train; t.val += p.counts.val; t.test += p.counts.test;
    t.gap_train += p.gap.train; t.gap_val += p.gap.val; t.gap_test += p.gap.test;
    return t;
  }, { train: 0, val: 0, test: 0, gap_train: 0, gap_val: 0, gap_test: 0 });
  const report = {
    generated_at: new Date().toISOString(),
    source: 'registry/corpus.jsonl + packs.json',
    quota_m1: quota.m1,
    quota_m2: quota.m2,
    total_tagged: rows.length,
    packs_meeting_m1: packReports.filter((p) => p.meets_m1).length,
    packs_total: packs.length,
    totals,
    packs: packReports,
  };
  mkdirSync(REPORTS, { recursive: true });
  writeFileSync(path.join(REPORTS, 'coverage-by-pack.json'), JSON.stringify(report, null, 2));
  console.log(`tagged=${tagged} corpus_rows=${rows.length} packs=${packs.length} meets_m1=${report.packs_meeting_m1}/${packs.length}`);
  console.log(`totals train=${totals.train} val=${totals.val} test=${totals.test} gap train=${totals.gap_train} val=${totals.gap_val} test=${totals.gap_test}`);
  for (const p of packReports) {
    console.log(`${p.id.padEnd(4)} ${String(p.priority).padEnd(3)} ${p.name.padEnd(16)} T=${p.counts.train} V=${p.counts.val} Te=${p.counts.test} gap=${p.gap.train}/${p.gap.val}/${p.gap.test} ${p.meets_m1 ? 'OK' : 'SHORT'} seeds=${p.candidate_seeds}`);
  }
}
main();
