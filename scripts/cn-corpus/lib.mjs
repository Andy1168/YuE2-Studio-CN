// Shared helpers for the cn-corpus pipeline. Data lives in E:/YuE2Studio/research/cn-corpus
// (or CN_CORPUS); scripts stay versioned in the repo.
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import path from 'node:path';

export const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
export const SONGS = path.join(CORPUS, 'songs');
export const REGISTRY = path.join(CORPUS, 'registry');
export const REPORTS = path.join(CORPUS, 'reports');
export const PACKAGES = path.join(CORPUS, 'packages');
export const SEEDS_FILE = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), 'seeds.json');

export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';
export const NETEASE_HEADERS = { 'User-Agent': UA, Referer: 'https://music.163.com/' };
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function sha256Buffer(buf) {
  return createHash('sha256').update(buf).digest('hex');
}
export function sha256File(file) {
  return sha256Buffer(readFileSync(file));
}
export function readJson(file, fallback = null) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(readFileSync(file, 'utf8'));
}
export function slugifyText(text) {
  return String(text || '').normalize('NFKD').replace(/[^\w\u4e00-\u9fff-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toLowerCase();
}
export function cjkChars(text) {
  return (String(text || '').match(/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g) || []).length;
}
export function traditionalChars(text) {
  return (String(text || '').match(/[萬與醜專業叢東絲兩嚴喪個豐臨為麗舉麼義烏樂喬習鄉書買亂爭於虧雲亞產畝親億僅從侖倉儀們價眾優夥會傘偉傳傷倫偽傑傭儲兒兌黨蘭關興茲養獸內岡冊寫軍農馮沖衝決況凍淨涼減湊凜幾鳳憑凱擊劃劉則剛創刪別剗剝劇勸辦務勱動勵勁勞勢勳區醫華協單賣盧衛卻廠廳歷厲壓厭廁釐雙發變敘疊葉號嘆嘰嚇嗎噸聽啟吳囑囀囉團園圍國圖圓聖場壞塊堅墊塹墮牆壯聲殼壺處備復夠頭誇夾奪奮獎奧媽婁嬰嬋孫學寧寶實寵審憲宮寬賓對尋導壽將爾塵堯尷屍盡層屢屬岡峽師帳帶幀幫幣幹幾庫應廟龐廢開異棄張彌彎彈強歸當錄彥徹徑從復徵徹憶憂憐總戀懇惡惱悅懸驚懼慘懲慣慚慶應懷態慫憫憫戲戧戰戶撲執擴掃揚擾撫拋輪軟轟輕載較輔輛輩輝邊遼達遷過邁運還這進遠違連遲適選遺鄧郵鄰鄭醜釋裡鑒針釘釣鈔鐘鋼欽鉤鈕錢鉑鈴鉛銅銘銀鋁鋒鋼錦錫錯鍋鍵鍛鎮鏡鏈鐵長門閃閉問閒間閘聞閩閥閣閱闡闢隊陽陰陣階際陸陳險隨隱隸隻難霧靈靜響頁頂項順須頌預領頭題顏願類顯風飛飯飲飾飽餓館馬馳驅駁駐駕駝罵驕驗騎騙騷驅高鬥鬧魚魯鮮鳥鳴鳳鴨鴻鵝鶴鷹麥麩黃黴點黨齊齋齒齡龍龜嘅咗唔係喺哋佢冇睇講咁乜啲嚟畀咩噉嗰]/g) || []).length;
}
export function traditionalRatio(text) {
  const cjk = cjkChars(text);
  return cjk ? traditionalChars(text) / cjk : 0;
}

export function ffprobe(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  return JSON.parse(out);
}
export function wavInfo(file) {
  const probe = ffprobe(file);
  const stream = (probe.streams || []).find((s) => s.codec_type === 'audio') || {};
  const fmt = probe.format || {};
  return {
    duration: Number(fmt.duration || stream.duration || 0),
    sample_rate: Number(stream.sample_rate || 0),
    bits_per_sample: Number(stream.bits_per_sample || 0),
    codec: stream.codec_name || '',
    channels: Number(stream.channels || 0),
    bit_rate: Number(fmt.bit_rate || 0),
  };
}

const META_RE = /^\[(ti|ar|al|by|offset|re|ve|length|au|kana|id|tool|qq|total):([^\]]*)\]\s*$/i;
const CREDIT_RE = /^\s*(作词|作曲|编曲|填词|词|曲|制作人?|混音|母带|录音|监制|出品|发行|企划|统筹|宣发|和声|合声|配唱|吉他|贝斯|鼓|键盘|弦乐|管乐|钢琴|打击乐|人声编辑|音频编辑|封面|设计|策划|营销|推广|OP|SP|ISRC|版权|演唱者?|原唱|翻唱|改编|校对|翻译|注释|旁白|念白|录音师|混音师|母带师|制作助理|音乐统筹|著作权|出版|总策划|总监制|制片|导演|编导|摄像|剪辑|后期|视觉|美术|造型|化妆|发型|舞美|灯光|音响|乐队|合唱|指挥|朗诵|伴唱|领唱|独唱|演唱|声乐|词作者|曲作者|编曲者|制作公司|经纪公司|版权方|授权|声明|温馨提示|专辑)\s*[:：\s]/;
export function isCreditLine(text) {
  const t = String(text || '').trim();
  if (!t) return false;
  if (CREDIT_RE.test(t)) return true;
  // credits written as "纯音乐，请欣赏" or copyright notice, or bare instrumental markers
  if (/^(纯音乐|请欣赏|未经许可|未经授权|版权所有|本歌曲|此歌曲|该歌曲|【.*】)/.test(t) && t.length <= 40) return true;
  if (/^(music|musics|instrumental|interlude|solo|intro|outro|间奏|前奏|尾奏|伴奏|纯音乐)[\s.。!！:：\-—]*$/i.test(t)) return true;
  if (/^[\s♪♫.。…·\-—_~～]+$/.test(t)) return true;
  // lines with neither CJK nor Latin letters (symbols / stray markup) and short credit tails
  if (!/[\u3400-\u9fffA-Za-z0-9]/.test(t)) return true;
  if (/(辑词|作词|作曲|编曲|填词)\s*$/.test(t) && t.length <= 10) return true;
  return false;
}

// Parse an LRC body into timestamped events, keeping blank timestamps as paragraph breaks.
export function parseLrc(text) {
  const events = [];
  const meta = {};
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('{')) continue; // NetEase credit JSON blob
    const metaMatch = line.match(META_RE);
    if (metaMatch) { meta[metaMatch[1]] = metaMatch[2].trim(); continue; }
    const stamps = [];
    let rest = line;
    for (;;) {
      const m = rest.match(/^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/);
      if (!m) break;
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const frac = m[3] ? Number(('0.' + m[3]).slice(0, 5)) : 0;
      stamps.push(min * 60 + sec + frac);
      rest = rest.slice(m[0].length);
    }
    if (!stamps.length) continue;
    const body = rest.replace(/\s+/g, ' ').trim();
    for (const t of stamps) events.push({ t: Math.round(t * 1000) / 1000, text: body });
  }
  events.sort((a, b) => a.t - b.t);
  return { events, meta };
}

const TAG_WHITELIST = ['Intro', 'Verse 1', 'Verse 2', 'Verse 3', 'Verse 4', 'Pre-Chorus', 'Chorus', 'Chorus 1', 'Chorus 2', 'Bridge', 'Outro', 'Interlude'];

function labelSections(blocks) {
  const keys = blocks.map((lines) => lines.join('\n'));
  const counts = new Map();
  keys.forEach((key) => counts.set(key, (counts.get(key) || 0) + 1));
  const repeatedKeys = [...new Set(keys.filter((key) => counts.get(key) >= 2))];
  const sections = [];
  let verse = 0, bridge = 0, chorusSeen = false;
  const lastIndex = blocks.length - 1;
  const usedTags = {};
  const uniqueTag = (tag) => {
    const n = (usedTags[tag] || 0) + 1;
    usedTags[tag] = n;
    return n === 1 ? tag : `${tag} ${n}`;
  };
  blocks.forEach((lines, index) => {
    const key = keys[index];
    if (counts.get(key) >= 2) {
      chorusSeen = true;
      const tag = repeatedKeys.length > 1 ? `Chorus ${repeatedKeys.indexOf(key) + 1}` : 'Chorus';
      sections.push({ tag: uniqueTag(tag), lines });
    } else if (!chorusSeen) {
      verse += 1;
      sections.push({ tag: uniqueTag(`Verse ${verse}`), lines });
    } else if (index === lastIndex && lines.length <= 4) {
      sections.push({ tag: uniqueTag('Outro'), lines });
    } else if (lines.length <= 4 && bridge < 2 && counts.get(key) === 1 && index !== lastIndex) {
      bridge += 1;
      sections.push({ tag: uniqueTag('Bridge'), lines });
    } else {
      verse += 1;
      sections.push({ tag: uniqueTag(`Verse ${verse}`), lines });
    }
  });
  return sections;
}

// Turns raw LRC into timed, cleaned lyric lines, paragraph blocks, section tags and a
// dataset-ready lyrics string. Blank-timestamp LRC lines are explicit paragraph breaks;
// otherwise blocks split on long pauses.
// Segments sung lines into [Verse]/[Chorus] sections: runs of lines that repeat elsewhere in
// the song become Chorus units; the rest are split into verses on blank LRC lines or long pauses.
function segmentSung(sung, events) {
  const norm = (t) => String(t).replace(/[\\s\\p{P}\\p{S}]/gu, '');
  const keys = sung.map((x) => norm(x.text));
  const freq = new Map();
  keys.forEach((k) => freq.set(k, (freq.get(k) || 0) + 1));
  const breakBefore = sung.map(() => false);
  let seenBlank = false, si = 0, prevT = null;
  for (const ev of events) {
    if (!ev.text) { seenBlank = true; continue; }
    if (isCreditLine(ev.text)) continue;
    if (si < sung.length && sung[si].text === ev.text && sung[si].t === ev.t) {
      const gap = prevT === null ? 0 : ev.t - prevT;
      breakBefore[si] = seenBlank || gap >= 12;
      seenBlank = false;
      prevT = ev.t;
      si++;
    }
  }
  const isChorusRun = (pos) => {
    if (freq.get(keys[pos]) < 2) return 0;
    let k = pos;
    while (k < sung.length && freq.get(keys[k]) >= 2 && (k === pos || !breakBefore[k] || k - pos === 1)) k++;
    return k - pos >= 2 ? k - pos : 0;
  };
  const units = [];
  let i = 0;
  while (i < sung.length) {
    const run = isChorusRun(i);
    if (run) {
      units.push({ kind: 'chorus', lines: sung.slice(i, i + run).map((x) => x.text), key: keys.slice(i, i + run).join('|') });
      i += run;
      continue;
    }
    let j = i;
    const lines = [];
    while (j < sung.length) {
      if (j > i && breakBefore[j]) break;
      if (isChorusRun(j)) break;
      lines.push(sung[j].text);
      j++;
    }
    if (lines.length) units.push({ kind: 'verse', lines });
    i = j;
  }
  const merged = [];
  for (let u = 0; u < units.length; u++) {
    const cur = units[u];
    if (cur.kind === 'verse' && cur.lines.length === 1) {
      if (merged.length && merged[merged.length - 1].kind === 'verse') { merged[merged.length - 1].lines.push(...cur.lines); continue; }
      if (u + 1 < units.length && units[u + 1].kind === 'verse') { units[u + 1] = { kind: 'verse', lines: [...cur.lines, ...units[u + 1].lines] }; continue; }
    }
    merged.push({ ...cur });
  }
  const distinctChorus = new Set(merged.filter((x) => x.kind === 'chorus').map((x) => x.key)).size;
  const chorusTags = new Map();
  let verseNo = 0, chorusSeen = false;
  const sections = [];
  merged.forEach((u, idx) => {
    if (u.kind === 'chorus') {
      chorusSeen = true;
      if (!chorusTags.has(u.key)) chorusTags.set(u.key, distinctChorus > 1 ? 'Chorus ' + (chorusTags.size + 1) : 'Chorus');
      sections.push({ tag: chorusTags.get(u.key), lines: u.lines });
    } else {
      verseNo += 1;
      const isLast = idx === merged.length - 1;
      const tag = chorusSeen && isLast && u.lines.length <= 4 ? 'Outro' : 'Verse ' + verseNo;
      sections.push({ tag, lines: u.lines });
    }
  });
  return sections;
}

export function buildLyrics(lrcText) {
  const { events, meta } = parseLrc(lrcText);
  const warnings = [];
  const sung = [];
  let explicitBreaks = false;
  for (const ev of events) {
    if (!ev.text) { explicitBreaks = true; continue; }
    if (isCreditLine(ev.text)) continue;
    sung.push({ t: ev.t, text: ev.text });
  }
  if (!sung.length) return { sections: [], text: '', line_count: 0, section_tags: [], warnings: ['no lyric lines'] };

  const sections = segmentSung(sung, events);

  const lines = sung.map((s) => s.text);
  const text = sections.map((s) => `[${s.tag}]\n${s.lines.join('\n')}`).join('\n\n');
  const vocalStart = sung[0].t;
  // median singing rate per line: chars / seconds until next line
  const rates = [];
  for (let i = 0; i < sung.length; i++) {
    const next = sung[i + 1]?.t ?? (sung[i].t + 4);
    const span = Math.max(next - sung[i].t, 0.5);
    rates.push(cjkChars(sung[i].text) / span);
  }
  rates.sort((a, b) => a - b);
  const medianRate = rates.length ? rates[Math.floor(rates.length / 2)] : 0;
  const sectionTags = [...new Set(sections.map((s) => s.tag.replace(/ \d+$/, '')))];
  if (!['Verse', 'Chorus', 'Bridge', 'Outro'].some((t) => text.includes(`[${t}`))) warnings.push('no section-like tags');
  return {
    meta,
    sections,
    text,
    line_count: lines.length,
    section_tags: sectionTags,
    vocal_start_sec: vocalStart,
    median_chars_per_sec: Math.round(medianRate * 100) / 100,
    warnings,
  };
}

// language markers used by the coarse consistency gate
export const LANGUAGE_MARKERS = {
  Cantonese: /[嘅咗唔係喺哋佢冇睇講咁乜啲嚟畀咩噉嗰啱㗎啲]/,
  Hokkien: /[袂佇毋遮欲个佮遐阮咱恁伊逐著予咧傷袂]/,
  Hakka: /[亻厓係毋佢屋下恁个分]/,
  Sichuanese: /[啥子晓得要得莫得巴适安逸爪子啥]/,
  Northeastern: /[咋整干啥玩意儿贼拉稀罕唠嗑]/,
  Minnan: /[袂佇毋遮欲个佮遐阮咱]/,
  Tibetan: /.*/,
  Mongolian: /.*/,
  Uyghur: /.*/,
};
