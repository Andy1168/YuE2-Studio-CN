#!/usr/bin/env node
// P4 M2 seed expansion for the 9 active packs still short of Train quota after the
// existing valid-pool harvest. Appends curated studio-recording candidates to seeds.json,
// filtering candidates that already exist (same title+artist) or collide with Val/Test keys.
//   node scripts/cn-corpus/expand-seeds-m2.mjs [--dry]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SEEDS_FILE = path.join(HERE, 'seeds.json');
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const dry = process.argv.includes('--dry');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const normKey = (s) => String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');

// title | artist | vocal | eraHint (studio originals, released <= 2021)
const LISTS = {
  C1: [
    '泪蛋蛋抛在沙蒿蒿林|王向荣|m|1990s', '哪达达也不如咱山沟沟|王向荣|m|1990s', '羊肚子手巾三道道蓝|王向荣|m|1990s',
    '神仙挡不住人想人|贺国丰|m|2000s', '平凡的世界|贺国丰|m|2000s', '兰花花|王二妮|f|2000s', '赶牲灵|王二妮|f|2000s',
    '三十里铺|王二妮|f|2000s', '一对对鸳鸯水上漂|王二妮|f|2000s', '拉手手亲口口|王二妮|f|2000s', '信天游|程琳|f|1980s',
    '黄土高坡|范琳琳|f|1980s', '桃花红杏花白|石占明|m|2000s', '下四川|朱仲禄|m|1950s', '走西口|王二妮|f|2000s',
    '想亲亲|阿宝|m|2000s', '会哥哥|石占明|m|2000s', '横山里下来些游击队|王二妮|f|2000s',
    '南泥湾|郭兰英|f|1960s', '军民大生产|合唱|choir|1960s', '高楼万丈平地起|王二妮|f|2000s', '翻身道情|王二妮|f|2000s',
    '绣金匾|王二妮|f|2000s', '东方红|王二妮|f|2000s', '叫一声哥哥你快回来|王二妮|f|2000s', '这么好的妹子见不上面|王二妮|f|2000s',
    '祈雨调|贺国丰|m|2000s', '走西口|贺国丰|m|2000s',
  ],
  C3: [
    '黄杨扁担|李双江|m|1970s', '槐花几时开|李双江|m|1970s', '放马山歌|黄虹|f|1950s', '猜调|黄虹|f|1950s',
    '桂花开放幸福来|贵州民歌|f|1950s', '好花红|贵州民歌|f|1950s', '久不唱歌忘记歌|贵州民歌|f|1960s', '蝴蝶泉边|宋祖英|f|2000s',
    '小河淌水|宋祖英|f|2000s', '远方的客人请你留下来|宋祖英|f|2000s', '耍山调|云南民歌|f|1950s', '跳月歌|云南民歌|f|1960s',
    '阿诗玛|云南民歌|f|1960s', '船工号子|李双江|m|1970s', '川江号子|李双江|m|1970s', '太阳出来喜洋洋|李双江|m|1970s',
    '康定情歌|容中尔甲|m|2000s', '月光下的凤尾竹|关牧村|f|1980s', '有一个美丽的地方|宋祖英|f|2000s', '十大姐|黄虹|f|1950s',
    '康定情歌|李双江|m|1970s', '婚誓|宋祖英|f|2000s', '马铃儿响来玉鸟儿唱|宋祖英|f|2000s', '绣荷包|云南民歌|f|1950s',
    '赶马调|云南民歌|f|1950s', '耍山调|黄虹|f|1950s', '大河涨水沙浪沙|云南民歌|f|1950s', '三峡情|李双江|m|1980s',
    '采花|黄虹|f|1950s', '槐花几时开|黄虹|f|1950s',
  ],
  C5: [
    '阿拉木汗|王洛宾|m|1940s', '玛依拉|王洛宾|m|1940s', '掀起你的盖头来|王洛宾|m|1940s', '在银色的月光下|王洛宾|m|1940s',
    '可爱的一朵玫瑰花|王洛宾|m|1940s', '哪里来的骆驼队|王洛宾|m|1940s', '黑力其汗|王洛宾|m|1940s', '黄昏里的炊烟|王洛宾|m|1940s',
    '达坂城的姑娘|刀郎|m|2000s', '花儿为什么这样红|刀郎|m|2000s', '塔里木河|关牧村|f|1980s', '新疆好|克里木|m|1970s',
    '我们新疆好地方|克里木|m|1970s', '亚克西|克里木|m|1970s', '阿瓦日古丽|新疆民歌|f|1960s', '牡丹汗|新疆民歌|f|1960s',
    '萨拉姆毛主席|克里木|m|1970s', '青春舞曲|关牧村|f|1980s', '半个月亮爬上来|关牧村|f|1980s', '米拉吉汗|新疆民歌|f|1960s',
  ],
  C6: [
    '套马杆|乌兰图雅|f|2010s', '我要去西藏|乌兰托娅|f|2000s', '高原蓝|乌兰托娅|f|2000s', '火红的萨日朗|乌兰托娅|f|2010s',
    '陪你一起看草原|乌兰托娅|f|2000s', '呼伦贝尔大草原|降央卓玛|f|2010s', '走天涯|降央卓玛|f|2010s', '天边|布仁巴雅尔|m|2000s',
    '父亲的草原母亲的河|布仁巴雅尔|m|2000s', '吉祥三宝|布仁巴雅尔|m|2000s', '蒙古马|齐峰|m|2000s', '蓝色的蒙古高原|齐峰|m|2000s',
    '草原恋|齐峰|m|2000s', '我和草原有个约定|齐峰|m|2000s', '天路|韩红|f|2000s', '青藏高原|韩红|f|2000s',
    '青藏高原|索朗旺姆|f|2000s', '卓玛|亚东|m|2000s', '神奇的九寨|容中尔甲|m|2000s', '高原红|容中尔甲|m|2000s',
    '香格里拉|容中尔甲|m|2000s', '向往神鹰|亚东|m|1990s', '姑娘走过的地方|亚东|m|2000s', '妈妈的羊皮袄|亚东|m|2000s',
    '一个妈妈的女儿|才旦卓玛|f|1960s', '唱支山歌给党听|才旦卓玛|f|1960s',
  ],
  E3: [
    '后来|刘若英|f|1990s', '很爱很爱你|刘若英|f|1990s', '童话|光良|m|2000s', '第一次|光良|m|2000s',
    '挥着翅膀的女孩|容祖儿|f|2000s', 'Super Star|S.H.E|f|2000s', '波斯猫|S.H.E|f|2000s', '中国话|S.H.E|f|2000s',
    '欧若拉|张韶涵|f|2000s', '亲爱的那不是爱情|张韶涵|f|2000s', '遗失的美好|张韶涵|f|2000s', '睫毛弯弯|王心凌|f|2000s',
    '第一次爱的人|王心凌|f|2000s', '简单爱|周杰伦|m|2000s', '夜曲|周杰伦|m|2000s', '稻香|周杰伦|m|2000s',
    '说爱你|蔡依林|f|2000s', '爱情三十六计|蔡依林|f|2000s', '勇气|梁静茹|f|2000s', '可惜不是你|梁静茹|f|2000s',
    '宁夏|梁静茹|f|2000s', '暖暖|梁静茹|f|2000s', '会呼吸的痛|梁静茹|f|2000s', '传奇|王菲|f|2010s', '匆匆那年|王菲|f|2010s',
  ],
  E5: [
    '春天里|汪峰|m|2000s', '存在|汪峰|m|2000s', '北京北京|汪峰|m|2000s', '勇敢的心|汪峰|m|2000s', '一起摇摆|汪峰|m|2010s',
    '再见青春|汪峰|m|2000s', '完美生活|许巍|m|2000s', '旅行|许巍|m|2000s', '像风一样自由|许巍|m|2000s',
    '生活不止眼前的苟且|许巍|m|2010s', '故事|许巍|m|2000s', '一块红布|崔健|m|1990s', '红旗下的蛋|崔健|m|1990s',
    '最后一枪|崔健|m|1990s', '私奔|郑钧|m|2000s', '长安长安|郑钧|m|2000s', '别来纠缠我|黑豹|m|1990s', '脸谱|黑豹|m|1990s',
    '怕你为自己流泪|黑豹|m|1990s', '向阳花|谢天笑|m|2000s', '冷血动物|谢天笑|m|2000s', '别误会|零点乐队|m|1990s',
    '相信自己|零点乐队|m|1990s', '高级动物|窦唯|m|1990s', '黑梦|窦唯|m|1990s', '月梦|唐朝|m|1990s', '太阳|唐朝|m|1990s',
  ],
  E6: [
    '天干物燥|GAI|m|2010s', '重庆魂|GAI|m|2010s', '苦行僧|GAI|m|2010s', '一百零八|GAI|m|2010s',
    '青春|艾热|m|2010s', '乌云中|艾热|m|2010s', '回到未来|艾福杰尼|m|2010s', '不谓侠|艾福杰尼|m|2010s',
    '做我的猫|满舒克|m|2010s', '陪你过冬天|满舒克|m|2010s', 'Open it|顽童MJ116|m|2010s', 'Just Believe|顽童MJ116|m|2010s',
    'Bad Girl|Tizzy T|m|2010s', '头文字T|Tizzy T|m|2010s', '虚构|法老|m|2010s', '采访|法老|m|2010s',
    '上学威龙|法老|m|2010s', '野狼disco|宝石Gem|m|2010s',
  ],
  E7: [
    '爱我还是他|陶喆|m|2000s', '就是爱你|陶喆|m|2000s', '苏三说|陶喆|m|2000s', '寂寞的季节|陶喆|m|2000s',
    'Melody|陶喆|m|2000s', '流沙|陶喆|m|1990s', '天天|陶喆|m|1990s', '你不在|王力宏|m|2000s',
    '大城小爱|王力宏|m|2000s', '心中的日月|王力宏|m|2000s', '花田错|王力宏|m|2000s', '改变自己|王力宏|m|2000s',
    '一首简单的歌|王力宏|m|2000s', 'Forever Love|王力宏|m|2000s', 'Kiss Goodbye|王力宏|m|2000s', '爱错|王力宏|m|2000s',
    '红豆|方大同|m|2000s', '爱在|方大同|m|2000s', '麦恩莉|方大同|m|2010s', '复刻回忆|方大同|m|2000s',
    '说散就散|袁娅维|f|2010s', '阿楚姑娘|袁娅维|f|2010s',
  ],
  E8: [
    '野狼disco|宝石Gem|m|2010s', '自由飞翔|凤凰传奇|f|2000s', '最炫民族风|凤凰传奇|f|2000s', '月亮之上|凤凰传奇|f|2000s',
    '快乐崇拜|潘玮柏|m|2000s', '不得不爱|潘玮柏|m|2000s', '我的麦克风|潘玮柏|m|2000s', '反转地球|潘玮柏|m|2000s',
    '看我72变|蔡依林|f|2000s', '舞娘|蔡依林|f|2000s', '爱情三十六计|蔡依林|f|2000s', '粉红色的回忆|韩宝仪|f|1980s',
    '吉米来吧|张蔷|f|1980s', '拍手迪斯科|张蔷|f|1980s', '无价之姐|李宇春|f|2010s', '下个路口见|李宇春|f|2000s',
    'Di Da Di|李玟|f|1990s', '真情人|李玟|f|2000s', '绿光|孙燕姿|f|2000s', '超快感|孙燕姿|f|2000s',
    '嘻唰唰|花儿乐队|m|2000s', '穷开心|花儿乐队|m|2000s',
  ],
  // 2026-12-21 round 2: top up A2/B1/E9 to Train=12
  A2: [
    '流浪到淡水|李炳辉|m|1990s', '黄昏的故乡|文夏|m|1960s', '妈妈请你也保重|文夏|m|1960s', '烧肉粽|郭金发|m|1960s',
    '想厝的心情|张秀卿|f|1990s', '艺界人生|江蕙|f|2000s', '伤心酒店|江蕙|f|1990s', '博杯|江蕙|f|2000s',
    '甲你揽牢牢|江蕙|f|2000s', '无言花|江蕙|f|2000s', '人生的歌|黄乙玲|f|2000s', '雨水我问你|蔡秋凤|f|2000s',
    '有影无|陈雷|m|1990s', '心爱的甭哭|陈雷|m|1990s', '男性的本领|叶启田|m|1980s', '忍|叶启田|m|1980s',
    '再会啦心爱的无缘的人|施文彬|m|1990s',
  ],
  B1: [
    '烟花易冷|周杰伦|m|2010s', '天涯过客|周杰伦|m|2010s', '牵丝戏|银临|f|2010s', '赤伶|HITA|f|2010s',
    '左手指月|萨顶顶|f|2010s', '典狱司|音频怪物|m|2010s', '爱殇|小时姑娘|f|2010s', '人间不值得|黄诗扶|f|2010s',
    '是风动|银临|f|2010s', '棠梨煎雪|银临|f|2010s', '半城烟沙|许嵩|m|2000s', '如果当时|许嵩|m|2000s',
    '宿敌|许嵩|m|2000s', '南山忆|许嵩|m|2000s', '庐州月|许嵩|m|2000s',
  ],
  C4: [
    '月牙五更|东北民歌|f|1960s', '正对花|东北民歌|f|1950s', '反对花|东北民歌|f|1950s', '回娘家|东北民歌|f|1950s',
    '我爱你塞北的雪|殷秀梅|f|1980s', '北大荒人的歌|殷秀梅|f|1980s', '小拜年|郭颂|m|1970s', '乌苏里船歌|降央卓玛|f|2010s',
  ],
  E9: [
    '别看我只是一只羊|儿歌|child|2000s', '大头儿子小头爸爸|儿歌|child|2000s', '小小少年|儿歌|child|1980s', '蜗牛与黄鹂鸟|儿歌|child|1980s',
    '健康歌|范晓萱|f|1990s', '小毛驴|儿歌|child|1990s', '洋娃娃和小熊跳舞|儿歌|child|1980s', '快乐的节日|儿歌|child|1960s',
    '我们的田野|儿歌|child|1960s', '七色光之歌|儿歌|child|1990s', '小鸟小鸟|儿歌|child|1980s', '上学歌|儿歌|child|1960s',
    '幸福拍手歌|儿歌|child|1980s', '三只小熊|儿歌|child|2000s', '劳动最光荣|儿歌|child|1960s', '小蜜蜂|儿歌|child|1980s',
  ],
};

function main() {
  const seeds = JSON.parse(readFileSync(SEEDS_FILE, 'utf8'));
  const corpus = readFileSync(path.join(CORPUS, 'registry', 'corpus.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const selected = new Set(corpus.map((r) => r.slug));
  const pairSeen = new Set(seeds.map((s) => normKey(s.expected_artist || s.title) + '|' + normKey(s.expected_title || s.title)));
  const existingPairs = new Set();
  for (const r of corpus) existingPairs.add(normKey(r.artist) + '|' + normKey(r.title));
  const vtArtists = new Set(), vtTitles = new Set();
  for (const r of corpus) {
    if (r.split !== 'val' && r.split !== 'test') continue;
    const meta = JSON.parse(readFileSync(path.join(CORPUS, 'songs', r.slug, 'normalized', 'meta.json'), 'utf8'));
    vtArtists.add(normKey(meta.artist));
    vtTitles.add(normKey(meta.title));
  }
  const added = [], newIds = [], skipped = {};
  for (const [pack, list] of Object.entries(LISTS)) {
    const template = seeds.find((s) => s.pack === pack);
    if (!template) throw new Error(`no seed template for ${pack}`);
    let seq = 1;
    for (const row of list) {
      const [title, artist, vocal = 'm', eraHint = '2000s'] = row.split('|');
      const pair = normKey(artist) + '|' + normKey(title);
      if (pairSeen.has(pair) || existingPairs.has(pair)) { skipped.dup = (skipped.dup || 0) + 1; continue; }
      if (vtArtists.has(normKey(artist)) || vtTitles.has(normKey(title))) { skipped.vtLeak = (skipped.vtLeak || 0) + 1; continue; }
      pairSeen.add(pair);
      const id = `${pack.toLowerCase()}m2${String(seq).padStart(2, '0')}`;
      seq++;
      const slug = `m2-${pack.toLowerCase()}-${sha(title + '|' + artist).slice(0, 8)}`;
      const basePhrase = String(template.genre_phrase || '').replace(/\s+(19|20)\d0s$/i, '');
      const seed = {
        id, slug, title, query: `${title} ${artist}`, expected_title: title, expected_artist: artist,
        expected_artist_any: [artist], bucket: template.bucket, pack,
        language_tag: template.language_tag || 'Mandarin', dialect: template.dialect || '',
        primary_genre: template.primary_genre || '', secondary_genres: [],
        genre_phrase: `${basePhrase} ${eraHint}`.trim(), vocal,
        instruments: template.instruments || ['strings', 'piano', 'drums'],
        mood: template.mood || ['expressive', 'traditional'], era: eraHint,
        structure: 'verse-chorus', notes: 'm2 expansion',
      };
      seeds.push(seed); added.push(seed); newIds.push(id);
    }
  }
  console.log(`expand-seeds-m2 added=${added.length} newIds=${newIds.length} skipped=${JSON.stringify(skipped)} seeds now=${seeds.length}`);
  for (const p of Object.keys(LISTS)) console.log(` ${p}: +${added.filter((s) => s.pack === p).length}`);
  if (!dry) {
    writeFileSync(SEEDS_FILE, JSON.stringify(seeds, null, 2));
    writeFileSync(path.join(CORPUS, 'reports', 'm2-discovered-seeds.json'), JSON.stringify(newIds, null, 2));
    console.log('wrote seeds.json + reports/m2-discovered-seeds.json');
  }
}
main();
