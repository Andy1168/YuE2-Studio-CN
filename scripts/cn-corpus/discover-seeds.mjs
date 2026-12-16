#!/usr/bin/env node
// Finds additional seed candidates for packs below the 33-pack quota by searching
// NetEase with targeted queries (artist/风格 terms), keeping studio tracks released
// 1930-2021 with duration 60-300s that are not already in seeds.json.
//   node scripts/cn-corpus/discover-seeds.mjs [--packs A3,A4] [--per-pack 12]
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SEEDS_FILE = path.join(HERE, 'seeds.json');
const args = process.argv.slice(2);
const argVal = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const perPack = Number(argVal('--per-pack', '12'));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const norm = (s) => String(s || '').toLowerCase().replace(/[（(【\[].*?[）)】\]]/g, '').replace(/[\s\p{P}\p{S}]/gu, '');

const QUERIES = {
  A3: ['客家山歌', '林生祥', '交工乐队', '黄连煜', '陈永淘', '客家童谣', '好客乐队', '生祥乐队', '客家本色', '客语 歌'],
  A4: ['谢帝', 'GAI 重庆', '雾都 说唱', '王以太', '老子明天不上班', '川渝说唱', '重庆 说唱', '四川话 说唱', '李伯清', '谢帝 明天不上班'],
  A5: ['二手玫瑰', '雪村', '宋晓峰', '东北民谣', '东北话 歌', '翠花上酸菜', '咱们屯里的人', '东北人', '东北风 歌曲', '小沈阳'],
  B2: ['戏腔', '李玉刚', '古风 戏腔', '戏歌', '等什么君', 'HITA', '音频怪物', '银临', '国风 戏腔', '戏曲 流行 歌曲'],
  B3: ['京剧 选段', '梅兰芳', '于魁智', '李胜素', '张火丁', '裘盛戎', '孟广禄', '王珮瑜', '迟小秋', '京剧 锁麟囊', '京剧 空城计'],
  B4: ['越剧', '昆曲', '茅威涛', '徐玉兰', '王文娟', '钱惠丽', '袁雪芬', '牡丹亭 昆曲', '越剧 红楼梦', '昆曲 长生殿', '赵志刚 越剧'],
  B5: ['黄梅戏', '严凤英', '韩再芬', '吴琼 黄梅戏', '马兰 黄梅戏', '评剧', '新凤霞', '谷文月', '评剧 花为媒', '黄梅戏 女驸马', '评剧 秦香莲'],
  B6: ['豫剧', '常香玉', '马金凤', '小香玉', '秦腔', '晋剧', '河北梆子', '豫剧 花木兰', '豫剧 穆桂英挂帅', '秦腔 三滴血', '晋剧 打金枝'],
  B7: ['粤剧', '红线女', '任剑辉', '白雪仙', '潮剧', '粤曲', '盖鸣晖', '新马师曾', '粤剧 帝女花', '潮剧 陈三五娘', '粤剧 紫钗记'],
  B8: ['花鼓戏', '湖南花鼓戏', '川剧', '沪剧', '锡剧', '二人台', '采茶戏', '河南曲剧', '申凤梅 越调', '沪剧 茅善玉', '川剧 沈铁梅'],
  B9: ['京韵大鼓', '天津时调', '骆玉笙', '河南坠子', '陕北说书', '二人转', '京东大鼓', '单弦', '东北大鼓', '山东大鼓', '西河大鼓'],
  B10: ['苏州评弹', '蒋月泉', '盛小云', '徐丽仙', '朱慧珍', '余红仙', '苏州评话', '弹词', '评弹 红楼梦', '无锡景 评弹', '评弹 蝶恋花'],
  C4: ['东北民歌', '乌苏里船歌', '郭颂', '月儿明风儿静', '东北摇篮曲', '松花江上', '新货郎', '大顶子山', '鄂伦春小唱', '东北小调'],
  E6: ['中文说唱', '热狗', '蛋堡', '宋岳庭', 'GAI', 'Tizzy T', '满舒克', '艾热', '法老', '顽童MJ116', '派克特', '王以太', '中文说唱 经典'],
  E7: ['方大同', '陶喆', '王力宏', '顺子', '王若琳', '李泉', '杜德伟', '郭顶', '萧亚轩', '庾澄庆', '华语 R&B'],
};
const BAD = /(伴奏|纯音乐|卡拉\s*OK|KTV|翻唱|纯享|片段|试听|铃声|串烧|混剪|鬼畜|消音|加速版|慢速版|DJ版|\bDJ\b|Remix|\blive\b|现场|演唱会|音乐会|余音|伴唱|钢琴|古筝|二胡|笛子|古琴|萨克斯|口琴|吉他独奏|演奏|轻音乐|音乐盒|八音盒|二胡版|钢琴版|器乐|纯享版)/i;
const BAD_ALBUM = /(live|演唱会|音乐会|现场|纯音乐|钢琴|轻音乐|伴奏|演奏|卡拉OK)/i;

async function search(query) {
  const url = `https://music.163.com/api/search/get?s=${encodeURIComponent(query)}&type=1&limit=30&offset=0`;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, Referer: 'https://music.163.com/' }, signal: AbortSignal.timeout(20000) });
      const text = await res.text();
      let parsed = null;
      try { parsed = JSON.parse(text); } catch {}
      if (parsed && parsed.code === 405) { await sleep(15000 + attempt * 10000); continue; }
      if (!res.ok) { await sleep(4000); continue; }
      return parsed?.result?.songs || [];
    } catch { await sleep(3000); }
  }
  return [];
}

async function main() {
  const packs = argVal('--packs', Object.keys(QUERIES).join(',' )).split(',').filter((p) => QUERIES[p]);
  const seeds = JSON.parse(readFileSync(SEEDS_FILE, 'utf8'));
  const seen = new Set(seeds.map((s) => norm(s.expected_artist || s.expected_artist_any?.[0]) + '|' + norm(s.expected_title || s.title)));
  const addedByPack = {};
  const newIds = [];
  for (const pack of packs) {
    const template = seeds.find((s) => s.pack === pack) || {};
    const added = [];
    for (const query of QUERIES[pack]) {
      if (added.length >= perPack) break;
      const results = await search(query);
      await sleep(700);
      for (const song of results) {
        if (added.length >= perPack) break;
        const title = String(song.name || '').trim();
        const artist = (song.artists || []).map((a) => a.name).filter(Boolean).join(' / ');
        const album = song.album?.name || '';
        const year = song.album?.publishTime ? new Date(song.album.publishTime).getUTCFullYear() : null;
        if (!title || !artist || !year || year < 1930 || year > 2021) continue;
        if (!(song.duration >= 60000 && song.duration <= 300000)) continue;
        if (song.fee === 1) continue;
        if (BAD.test(title) || BAD.test(album) || BAD_ALBUM.test(album)) continue;
        const key = norm(artist) + '|' + norm(title);
        if (seen.has(key)) continue;
        seen.add(key);
        const id = `${pack.toLowerCase()}d${String(added.length + 1).padStart(2, '0')}`;
        const slug = `${pack.toLowerCase()}-d-${sha(title + '|' + artist).slice(0, 8)}`;
        const era = year < 1970 ? '1960s' : year < 1980 ? '1970s' : year < 1990 ? '1980s' : year < 2000 ? '1990s' : year < 2010 ? '2000s' : '2010s';
        const seed = {
          id, slug, title, query: `${title} ${artist}`, expected_title: title, expected_artist: artist,
          expected_artist_any: [artist], bucket: template.bucket || '其他', pack,
          language_tag: template.language_tag || 'Mandarin', dialect: template.dialect || '',
          primary_genre: template.primary_genre || '', secondary_genres: [],
          genre_phrase: String(template.genre_phrase || '').replace(/\s+(19|20)\d0s$/,'') + ' ' + era,
          vocal: 'unknown',
          instruments: template.instruments || ['strings', 'piano', 'drums'],
          mood: template.mood || ['expressive'], era, structure: 'verse-chorus', notes: `discovered: ${query}`,
        };
        seeds.push(seed);
        newIds.push(id);
        added.push({ id, title, artist, album, year, fee: song.fee });
      }
    }
    addedByPack[pack] = added;
    console.log(pack, 'added', added.length, added.map((a) => `${a.title}-${a.artist}(${a.year})`).join(' | ').slice(0, 300));
  }
  writeFileSync(SEEDS_FILE, JSON.stringify(seeds, null, 2));
  writeFileSync(path.join(HERE, 'discover-new.json'), JSON.stringify(newIds));
  console.log('discovered total', newIds.length, 'seeds now', seeds.length);
}
main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
