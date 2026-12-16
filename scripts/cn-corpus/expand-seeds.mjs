#!/usr/bin/env node
// Assigns every existing seed to one of the 33 packs (packs.json) and appends curated
// candidates per pack so each pack has >=1.5x the M1 quota in the candidate pool.
// Existing seeds are kept, only `pack` is added; titles already present (same artist) are skipped.
//   node scripts/cn-corpus/expand-seeds.mjs [--dry]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SEEDS_FILE = path.join(HERE, 'seeds.json');
const dry = process.argv.includes('--dry');

const PACK_BY_SEED = {
  yue: 'A1', mn: 'A2', hak: 'A3', minz: 'C6', sd: 'D1', ch: 'E10', kid: 'E9', gt: 'E1',
  mlp: 'E2', rk: 'E5', my: 'E4', rap: 'E6', rb: 'E7', gf: 'B1', qy: 'B9', flk: 'C1',
};
const SLUG_PACK = {
  'xiedi-laozi-mingtian-bushangban-2010s': 'A4', 'xuecun-dongbeiren-doushi-huoleifeng-2000s': 'A5',
  'wutiaoren-daoshanliangzai-2000s': 'A2', 'zhongguo-minge-taiyangchulai-xiyangyang': 'C3',
  'dongbei-minge-yueerming-fengerjing': 'C4', 'heisa-mingfanzhixiang-2010s': 'A6',
  'daojiao-daomafajinjiao-2020s': 'A2', 'ershoumeigui-yueyawugeng-2020s': 'A5',
  'wutiaoren-wentichuxian-2009': 'A2', 'limo-basichuanhuafayang-2020s': 'A4',
  'op001': 'B3', 'op002': 'B3', 'op003': 'B3', 'op004': 'B5', 'op005': 'B5', 'op006': 'B6',
  'op007': 'B6', 'op008': 'B5', 'op009': 'B4', 'op010': 'B4', 'op011': 'B4', 'op012': 'B7',
  'op013': 'B8', 'op014': 'B6', 'op015': 'B3', 'op016': 'B4', 'op017': 'B5', 'op018': 'B6',
  'op019': 'B6', 'op020': 'B8', 'op021': 'B8', 'op022': 'B5', 'op023': 'B6',
  'flk002': 'C4', 'flk003': 'C6', 'flk004': 'C2', 'flk005': 'C5', 'flk006': 'C5', 'flk007': 'C3',
  'flk008': 'C3', 'flk009': 'C2', 'flk010': 'C5', 'flk011': 'C2', 'flk012': 'C1', 'flk013': 'C6',
  'flk014': 'C6', 'flk015': 'C1', 'flk016': 'C5', 'flk017': 'C5', 'flk018': 'C5', 'flk019': 'C3',
  'flk020': 'C2', 'flk021': 'C2', 'flk022': 'C2', 'flk001': 'C1',
  'qy001': 'B9', 'qy002': 'B9', 'qy003': 'B10', 'qy004': 'B10', 'qy005': 'B9', 'qy006': 'B10', 'qy007': 'B9',
  'gf001': 'B1', 'gf002': 'B2', 'gf003': 'B1', 'gf004': 'B1', 'gf005': 'B1', 'gf006': 'B1', 'gf007': 'B1',
  'gf008': 'B1', 'gf009': 'B2', 'gf010': 'B2',
  'rb001': 'E7', 'rb002': 'E7', 'rb003': 'E7', 'rb004': 'E7', 'rb005': 'E8', 'rb006': 'E8',
};
function existingPack(seed) {
  if (SLUG_PACK[seed.id]) return SLUG_PACK[seed.id];
  if (SLUG_PACK[seed.slug]) return SLUG_PACK[seed.slug];
  const prefix = (seed.id.match(/^[a-z]+/) || [''])[0];
  return PACK_BY_SEED[prefix] || seed.pack || null;
}

const PACK_META = {
  A1: { language_tag: 'Cantonese', dialect: 'Cantonese', primary_genre: 'Cantopop', genre_phrase: '1980s Cantopop classic', bucket: '粤语' },
  A2: { language_tag: 'Hokkien', dialect: 'Hokkien', primary_genre: 'Taiwanese pop', genre_phrase: 'Taiwanese Hokkien pop song', bucket: '闽南语' },
  A3: { language_tag: 'Hakka', dialect: 'Hakka', primary_genre: 'Hakka folk', genre_phrase: 'Hakka folk song', bucket: '客家' },
  A4: { language_tag: 'Mandarin', dialect: 'Sichuanese', primary_genre: 'Chinese hip hop', genre_phrase: 'Sichuanese dialect rap', bucket: '其他方言' },
  A5: { language_tag: 'Mandarin', dialect: 'Northeastern', primary_genre: 'Chinese folk pop', genre_phrase: 'Northeastern Chinese folk rock song', bucket: '其他方言' },
  A6: { language_tag: 'Mandarin', dialect: 'Northwestern', primary_genre: 'Chinese folk rock', genre_phrase: 'Northwestern Chinese dialect rock song', bucket: '其他方言' },
  B1: { language_tag: 'Mandarin', primary_genre: 'Guofeng pop', genre_phrase: 'Chinese traditional-style guofeng pop', bucket: '国风' },
  B2: { language_tag: 'Mandarin', primary_genre: 'Chinese opera pop', genre_phrase: 'Chinese opera-style pop song', bucket: '戏曲流行' },
  B3: { language_tag: 'Mandarin', primary_genre: 'Chinese opera', genre_phrase: 'Peking opera excerpt', bucket: '戏曲' },
  B4: { language_tag: 'Mandarin', primary_genre: 'Chinese opera', genre_phrase: 'Kunqu and Yue opera excerpt', bucket: '戏曲' },
  B5: { language_tag: 'Mandarin', primary_genre: 'Chinese opera', genre_phrase: 'Huangmei opera and Pingju excerpt', bucket: '戏曲' },
  B6: { language_tag: 'Mandarin', primary_genre: 'Chinese opera', genre_phrase: 'Northern bangzi opera excerpt', bucket: '戏曲' },
  B7: { language_tag: 'Cantonese', dialect: 'Cantonese', primary_genre: 'Chinese opera', genre_phrase: 'Cantonese opera excerpt', bucket: '戏曲' },
  B8: { language_tag: 'Mandarin', primary_genre: 'Chinese opera', genre_phrase: 'Local Chinese opera excerpt', bucket: '戏曲' },
  B9: { language_tag: 'Mandarin', primary_genre: 'Chinese narrative singing', genre_phrase: 'Northern Chinese narrative singing', bucket: '曲艺' },
  B10: { language_tag: 'Mandarin', primary_genre: 'Chinese narrative singing', genre_phrase: 'Jiangnan pingtan narrative singing', bucket: '曲艺' },
  C1: { language_tag: 'Mandarin', primary_genre: 'Chinese folk song', genre_phrase: 'Northwestern Chinese folk song', bucket: '民歌' },
  C2: { language_tag: 'Mandarin', primary_genre: 'Chinese folk song', genre_phrase: 'Jiangnan Chinese folk song', bucket: '民歌' },
  C3: { language_tag: 'Mandarin', primary_genre: 'Chinese folk song', genre_phrase: 'Southwestern Chinese folk song', bucket: '民歌' },
  C4: { language_tag: 'Mandarin', primary_genre: 'Chinese folk song', genre_phrase: 'Northeastern Chinese folk song', bucket: '民歌' },
  C5: { language_tag: 'Mandarin', primary_genre: 'Chinese folk song', genre_phrase: 'Xinjiang Chinese folk song', bucket: '民歌' },
  C6: { language_tag: 'Mandarin', primary_genre: 'Chinese ethnic style song', genre_phrase: 'Mongolian and Tibetan style Chinese song', bucket: '少数民族' },
  D1: { language_tag: 'Mandarin', primary_genre: 'Shanghai era pop', genre_phrase: '1930s-1940s Shanghai era pop', bucket: '时代曲' },
  E1: { language_tag: 'Mandarin', primary_genre: 'Taiwan and Hong Kong pop', genre_phrase: '1980s Taiwan and Hong Kong pop', bucket: '港台流行' },
  E2: { language_tag: 'Mandarin', primary_genre: 'Mainland Chinese pop', genre_phrase: '1980s-1990s Mainland Chinese pop', bucket: '内地流行' },
  E3: { language_tag: 'Mandarin', primary_genre: 'Mandarin pop', genre_phrase: 'contemporary Mandarin pop song', bucket: '当代流行' },
  E4: { language_tag: 'Mandarin', primary_genre: 'Chinese folk pop', genre_phrase: 'Chinese campus folk pop', bucket: '民谣' },
  E5: { language_tag: 'Mandarin', primary_genre: 'Chinese rock', genre_phrase: 'Chinese rock song', bucket: '摇滚' },
  E6: { language_tag: 'Mandarin', primary_genre: 'Chinese hip hop', genre_phrase: 'Mandarin hip hop', bucket: '说唱' },
  E7: { language_tag: 'Mandarin', primary_genre: 'Mandarin R&B', genre_phrase: 'Mandarin R&B soul song', bucket: 'R&B/爵士/电子' },
  E8: { language_tag: 'Mandarin', primary_genre: 'Chinese dance pop', genre_phrase: 'Chinese disco dance pop', bucket: '其他方言' },
  E9: { language_tag: 'Mandarin', primary_genre: 'Chinese children song', genre_phrase: 'Chinese children song', bucket: '儿歌' },
  E10: { language_tag: 'Mandarin', primary_genre: 'Chinese choral music', genre_phrase: 'Chinese choral song', bucket: '合唱/艺术' },
};

// title | artist | vocal (m/f/choir/opera/child) | era
const LISTS = {
  A1: [
    '光辉岁月|Beyond|m|1990s', '真的爱你|Beyond|m|1980s', '喜欢你|Beyond|m|1980s', '大地|Beyond|m|1990s',
    '月半小夜曲|李克勤|m|1980s', '护花使者|李克勤|m|1990s', '偏偏喜欢你|陈百强|m|1980s', '今宵多珍重|陈百强|m|1980s',
    '爱在深秋|谭咏麟|m|1980s', '朋友|谭咏麟|m|1980s', '讲不出再见|谭咏麟|m|1990s', '风继续吹|张国荣|m|1980s',
    '当年情|张国荣|m|1980s', '倩女幽魂|张国荣|m|1980s', '女人花|梅艳芳|f|1990s', '似是故人来|梅艳芳|f|1990s',
    '容易受伤的女人|王菲|f|1990s', '浪子心声|许冠杰|m|1970s', '男儿当自强|林子祥|m|1990s', '一起走过的日子|刘德华|m|1990s',
    '只想一生跟你走|张学友|m|1990s', '难得有情人|关淑怡|f|1990s', '谁明浪子心|王杰|m|1980s', '富士山下|陈奕迅|m|2000s',
    '浮夸|陈奕迅|m|2000s', '少女的祈祷|杨千嬅|f|2000s', '飘雪|陈慧娴|f|1990s', '我的骄傲|容祖儿|f|2000s',
  ],
  A2: [
    '浪子的心情|叶启田|m|1980s', '决心|叶启田|m|1980s', '酒后的心声|江蕙|f|1990s', '落雨声|江蕙|f|1990s',
    '惜别的海岸|江蕙|f|1980s', '风真透|陈雷|m|1990s', '无字的情批|黄乙玲|f|1990s', '金包银|蔡秋凤|f|1980s',
    '迺夜市|蔡秋凤|f|1980s', '向前走|林强|m|1990s', '大家免着惊|林强|m|1990s', '树枝孤鸟|伍佰|m|1990s',
    '世界第一等|伍佰|m|1990s', '海海人生|陈盈洁|f|1980s', '练舞功|谢金燕|f|2000s', '车站|张秀卿|f|1990s',
    '心事谁人知|沈文程|m|1980s', '一支小雨伞|洪荣宏|m|1980s', '舞女|陈小云|f|1980s', '无言的结局|罗时丰|m|1980s',
    '行船人的纯情曲|陈一郎|m|1980s', '绝情雨|谢金燕|f|1990s', '叫阮的名|伍佰|m|1990s', '鼓声若响|伍佰|m|1990s',
  ],
  A3: [
    '种树|林生祥|m|1990s', '南方|林生祥|m|1990s', '菊花夜行军|交工乐队|m|2000s', '风神125|交工乐队|m|2000s',
    '工人囝仔歌|交工乐队|m|2000s', '客家本色|黄连煜|m|2000s', '借问|黄连煜|m|2000s', '月光光秀才郎|客家童谣|child|2000s',
    '落水天|客家童谣|child|2000s', '客家山歌特出名|客家山歌|f|1990s', '我是客家人|邹锦龙|m|2010s', '客家人|邹锦龙|m|2010s',
    '头摆个你|陈永淘|m|1990s', '加了阿淘|陈永淘|m|1990s', '请说客语|罗文裕|m|2010s', '阿舅话崖|郑荣新|f|2010s',
    '山歌好唱口难开|客家山歌|f|1980s', '采茶歌|客家山歌|f|1980s', '送郎歌|客家山歌|f|1980s', '月光光|客家童谣|child|2000s',
    '细妹按靓|颜志文|m|2000s', '客家妹子|客家山歌|f|1990s', '硬颈客家人|山狗大乐团|m|2000s', '山歌对唱|客家山歌|f|1990s',
  ],
  A4: [
    '明天不上班|谢帝|m|2010s', '火锅底料|谢帝|m|2010s', '咋个想|谢帝|m|2010s', '闹啥子嘛闹|谢帝|m|2010s',
    '天干物燥|GAI|m|2010s', '苦行僧|GAI|m|2010s', '夜色|GAI|m|2010s', '川渝分舵|GAI|m|2010s',
    '目不转睛|王以太|m|2010s', '抬起头来|王以太|m|2010s', '时间是金|王以太|m|2010s', '星球坠落|李佳隆|m|2010s',
    '雾都夜话|雾都|m|2010s', '重庆魂|雾都|m|2010s', '走起|周延|m|2010s', '巴适|谢帝|m|2010s',
    '老子今天不上班|谢帝|m|2010s', '蜀道难|张杰|m|2010s', '川江号子|川江号子|choir|1960s', '太阳出来喜洋洋|薛良|m|1950s',
    '槐花几时开|四川民歌|f|1950s', '康定情歌|四川民歌|f|1950s', '川剧变脸|川剧|opera|2000s', '春熙路|川渝说唱|m|2010s',
  ],
  A5: [
    '仙儿|二手玫瑰|m|2010s', '伎俩|二手玫瑰|m|2000s', '火车快开|二手玫瑰|m|2000s', '采花|二手玫瑰|m|2000s',
    '上高价|二手玫瑰|m|2000s', '东北人都是活雷锋|雪村|m|2000s', '翠花上酸菜|雪村|m|2000s', '东北人|宋晓峰|m|2010s',
    '我的老家在农村|宋晓峰|m|2010s', '咱们屯里的人|赵本山|m|2000s', '月牙五更|东北民歌|f|1980s', '小拜年|东北民歌|f|1980s',
    '看秧歌|东北民歌|f|1980s', '小看戏|东北民歌|f|1980s', '丢戒指|东北民歌|f|1980s', '大姑娘美大姑娘浪|东北民歌|f|1980s',
    '谁是我的新郎|衡越|f|2000s', '活出个样来给自己看|衡越|f|2000s', '宁舍一顿饭不舍二人转|东北民歌|f|1990s', '东北二人转|东北民歌|m|1990s',
    '咱们工人有力量|东北民歌|choir|1960s', '松花江上|东北民歌|m|1960s', '新货郎|郭颂|m|1970s', '瞧情郎|郭颂|m|1970s',
  ],
  A6: [
    '西安女娃|黑撒|m|2000s', '陕西美食|黑撒|m|2000s', '流川枫与苍井空|黑撒|m|2010s', '城市夜生活|黑撒|m|2000s',
    '命犯相思|黑撒|m|2010s', '长安夜|马飞|m|2010s', '李导演|马飞|m|2010s', '从长安到西安|马飞|m|2010s',
    '神仙挡不住人想人|贺国丰|m|2000s', '平凡的世界|贺国丰|m|2000s', '兰花花|贺国丰|m|2000s', '谈不成恋爱交朋友|贺国丰|m|2000s',
    '陕北说书|张俊功|m|1980s', '刘巧儿|陕北说书|m|1980s', '泪蛋蛋抛在沙蒿蒿林|王向荣|m|1990s', '哪达达也不如咱山沟沟|王向荣|m|1990s',
    '三十里铺|王二妮|f|2000s', '赶牲灵|王二妮|f|2000s', '兰花花|王二妮|f|2000s', '羊肚子手巾三道道蓝|王向荣|m|1990s',
    '秦腔乱弹|陕西秦腔|opera|1990s', '西安人的歌|黑撒|m|2010s', '陕西愣娃|黑撒|m|2010s', '长安县|黑撒|m|2000s',
  ],
  B1: [
    '青花瓷|周杰伦|m|2000s', '发如雪|周杰伦|m|2000s', '千里之外|周杰伦|m|2000s', '兰亭序|周杰伦|m|2000s',
    '菊花台|周杰伦|m|2000s', '清明雨上|许嵩|m|2000s', '庐州月|许嵩|m|2000s', '断桥残雪|许嵩|m|2000s',
    '寒衣调|河图|m|2000s', '如花|河图|m|2000s', '为龙|河图|m|2000s', '锦鲤抄|银临|f|2010s',
    '芒种|音阙诗听|f|2010s', '半壶纱|刘珂矣|f|2010s', '相思引|董贞|f|2000s', '仙剑赋|董贞|f|2000s',
    '历史的天空|毛阿敏|f|1990s', '几多愁|邓丽君|f|1980s', '月满西楼|邓丽君|f|1980s', '滚滚长江东逝水|杨洪基|m|1990s',
    '枉凝眉|陈力|f|1980s', '聪明累|陈力|f|1980s', '葬花吟|陈力|f|1980s', '水调歌头|王菲|f|2000s', '知否知否|胡夏|m|2010s',
    '九张机|叶炫清|f|2010s', '广寒宫|丸子呦|f|2010s', '琵琶行|奇然|m|2010s',
  ],
  B2: [
    '新贵妃醉酒|李玉刚|m|2010s', '刚好遇见你|李玉刚|m|2010s', '莲花|李玉刚|m|2010s', '清明上河图|李玉刚|m|2010s',
    '牵丝戏|银临|f|2010s', '赤伶|HITA|f|2010s', '赤伶|李玉刚|m|2020s', '关山酒|等什么君|f|2010s',
    '山河永寂|音频怪物|m|2010s', '琴师|音频怪物|m|2000s', '典狱司|音频怪物|m|2010s', '二拜天地|汐音社|f|2010s',
    '大风吹|王赫野|m|2020s', '探窗|汐音社|f|2010s', '小城谣|泥鳅Niko|m|2010s', '人间不值得|黄诗扶|f|2010s',
    '九张机|叶炫清|f|2010s', '戏子多秋|排骨教主|m|2010s', '爱殇|小时姑娘|f|2010s', '左手指月|萨顶顶|f|2010s',
    '锦鲤抄|银临|f|2010s', '苏幕遮|汐音社|f|2010s', '半城烟沙|许嵩|m|2000s', '如果当时|许嵩|m|2000s',
  ],
  B3: [
    '霸王别姬|梅兰芳|opera|1920s', '宇宙锋|梅兰芳|opera|1920s', '空城计|于魁智|opera|1990s', '甘露寺|于魁智|opera|1990s',
    '四郎探母|于魁智|opera|1990s', '锁麟囊|程砚秋|opera|1940s', '荒山泪|程砚秋|opera|1940s', '春闺梦|程砚秋|opera|1940s',
    '铡美案|裘盛戎|opera|1960s', '赤桑镇|裘盛戎|opera|1960s', '野猪林|袁世海|opera|1960s', '锁麟囊|张火丁|opera|2000s',
    '春闺梦|张火丁|opera|2000s', '贵妃醉酒|李胜素|opera|2000s', '凤还巢|李胜素|opera|2000s', '野猪林|李胜素|opera|2000s',
    '铡美案|孟广禄|opera|2000s', '空城计|王珮瑜|opera|2000s', '搜孤救孤|王珮瑜|opera|2000s', '锁麟囊|迟小秋|opera|2000s',
    '曹操与杨修|尚长荣|opera|1990s', '红娘|荀慧生|opera|1950s', '苏武牧羊|马连良|opera|1950s', '借东风|马连良|opera|1950s',
  ],
  B4: [
    '牡丹亭 游园|张继青|opera|1980s', '牡丹亭 惊梦|魏春荣|opera|2000s', '牡丹亭 拾画叫画|石小梅|opera|2000s', '牡丹亭 劝农|沈丰英|opera|2000s',
    '长生殿 惊变|王芳|opera|2000s', '长生殿 哭像|蔡正仁|opera|2000s', '玉簪记 琴挑|岳美缇|opera|1990s', '牧丹亭 寻梦|单雯|opera|2010s',
    '红楼梦 天上掉下个林妹妹|徐玉兰|opera|1960s', '红楼梦 金玉良缘|钱惠丽|opera|2000s', '梁山伯与祝英台|袁雪芬|opera|1950s',
    '陆游与唐琬|茅威涛|opera|2000s', '西厢记|茅威涛|opera|1990s', '五女拜寿|何赛飞|opera|1980s', '红楼梦 葬花|王志萍|opera|2000s',
    '沙漠王子|赵志刚|opera|1990s', '红楼梦 问紫鹃|单仰萍|opera|2000s', '梁祝 十八相送|范瑞娟|opera|1950s', '追鱼|王文娟|opera|1960s',
    '牡丹亭 寻梦|张继青|opera|1990s', '长生殿 弹词|计镇华|opera|2000s', '西厢记 佳期|方亚芬|opera|2000s',
  ],
  B5: [
    '天仙配|严凤英|opera|1950s', '女驸马|严凤英|opera|1950s', '打猪草|严凤英|opera|1950s', '夫妻双双把家还|严凤英|opera|1950s',
    '女驸马 洞房|马兰|opera|1980s', '天仙配 路遇|马兰|opera|1980s', '赞人间|马兰|opera|1980s', '女驸马|韩再芬|opera|2000s',
    '徽州女人|韩再芬|opera|2000s', '天仙配|吴琼|opera|2000s', '女驸马|吴琼|opera|2000s', '花为媒|新凤霞|opera|1960s',
    '刘巧儿|新凤霞|opera|1950s', '杨三姐告状|新凤霞|opera|1950s', '秦香莲|小白玉霜|opera|1950s', '花为媒|谷文月|opera|1980s',
    '花为媒|冯玉萍|opera|2000s', '评剧 杨三姐告状|谷文月|opera|1990s', '天仙配 分别|黄新德|opera|1990s', '牛郎织女|韩再芬|opera|2000s',
    '女驸马 谁料皇榜中状元|韩再芬|opera|2000s', '小辞店|吴琼|opera|2000s', '天仙配 满工对唱|马兰|opera|1980s',
  ],
  B6: [
    '花木兰|常香玉|opera|1950s', '拷红|常香玉|opera|1950s', '大祭桩|常香玉|opera|1950s', '穆桂英挂帅|马金凤|opera|1950s',
    '花打朝|马金凤|opera|1950s', '对花枪|马金凤|opera|1950s', '谁说女子不如男|小香玉|opera|1990s', '打金枝|孙红丽|opera|2000s',
    '三滴血|秦腔|opera|1950s', '火焰驹|秦腔|opera|1950s', '周仁回府|秦腔|opera|1950s', '三娘教子|秦腔|opera|1990s',
    '打金枝|晋剧|opera|1950s', '算粮|晋剧|opera|1950s', '傅山进京|谢涛|opera|2000s', '宝莲灯|河北梆子|opera|1950s',
    '钟馗|裴艳玲|opera|1980s', '王宝钏|河北梆子|opera|1980s', '大登殿|河北梆子|opera|1990s', '穆桂英挂帅|谢涛|opera|2000s',
    '花木兰 刘大哥讲话理太偏|常香玉|opera|1950s', '朝阳沟|魏云|opera|1960s', '秦香莲|秦腔|opera|1980s', '下河东|晋剧|opera|1980s',
  ],
  B7: [
    '昭君出塞|红线女|opera|1950s', '荔枝颂|红线女|opera|1950s', '搜书院|红线女|opera|1950s', '关汉卿|红线女|opera|1950s',
    '帝女花|任剑辉|opera|1950s', '紫钗记|任剑辉|opera|1950s', '蝶影红梨记|任剑辉|opera|1950s', '白蛇传|白雪仙|opera|1950s',
    '万恶淫为首|新马师曾|opera|1950s', '紫钗记|盖鸣晖|opera|2000s', '帝女花|盖鸣晖|opera|2000s', '粤剧 红楼梦|陈笑风|opera|1980s',
    '苏六娘|潮剧|opera|1950s', '陈三五娘|潮剧|opera|1950s', '辞郎洲|潮剧|opera|1950s', '春香传|潮剧|opera|1950s',
    '张春郎削发|潮剧|opera|1980s', '荔镜记|潮剧|opera|1950s', '粤曲 彩云追月|红线女|opera|1960s', '粤剧 白龙关|罗家英|opera|1990s',
    '帝女花 香夭|任剑辉|opera|1950s', '紫钗记 剑合钗圆|任剑辉|opera|1950s', '粤剧 花田错会|汪明荃|opera|1990s', '潮剧 金花女|潮剧|opera|1980s',
  ],
  B8: [
    '刘海砍樵|李谷一|opera|1980s', '补锅|湖南花鼓戏|opera|1960s', '打铜锣|湖南花鼓戏|opera|1960s', '刘海砍樵|湖南花鼓戏|opera|1950s',
    '变脸|川剧|opera|1990s', '白蛇传|川剧|opera|1980s', '金子|沈铁梅|opera|1990s', '李亚仙|沈铁梅|opera|2000s',
    '燕燕做媒|茅善玉|opera|2000s', '罗汉钱|丁是娥|opera|1950s', '一个明星的遭遇|茅善玉|opera|1980s', '罗汉钱|茅善玉|opera|2000s',
    '珍珠塔|锡剧|opera|1950s', '双推磨|锡剧|opera|1950s', '珍珠塔|王彬彬|opera|1950s', '红花曲|倪同芳|opera|1970s',
    '采茶舞曲|浙江采茶戏|opera|1970s', '走西口|二人台|opera|1980s', '五哥放羊|二人台|opera|1980s', '卷席筒|河南曲剧|opera|1980s',
    '诸葛亮吊孝|申凤梅|opera|1980s', '花鼓戏 补锅|湖南花鼓戏|opera|1970s', '沪剧 芦荡火种|茅善玉|opera|2000s', '川剧 秋江|川剧|opera|1980s',
  ],
  B9: [
    '重整河山待后生|骆玉笙|opera|1980s', '丑末寅初|骆玉笙|opera|1980s', '击鼓骂曹|骆玉笙|opera|1980s', '剑阁闻铃|骆玉笙|opera|1980s',
    '秋景|天津时调|opera|1980s', '小拜年|二人转|opera|1980s', '西厢观画|二人转|opera|1980s', '马前泼水|二人转|opera|1980s',
    '送女上大学|董湘昆|opera|1970s', '种玉杰 京韵大鼓|种玉杰|opera|2000s', '剑阁闻铃|种玉杰|opera|2000s', '河南坠子|河南坠子|opera|1980s',
    '陕北说书|陕北说书|opera|1980s', '东北大鼓|东北大鼓|opera|1980s', '单弦 岔曲|单弦|opera|1980s', '山东大鼓|山东大鼓|opera|1970s',
    '京韵大鼓 百山图|骆玉笙|opera|1980s', '天津时调 军民鱼水情|天津时调|opera|1980s', '二人转 猪八戒背媳妇|二人转|opera|1990s', '京东大鼓 送女上大学|董湘昆|opera|1970s',
    '河南坠子 偷石榴|河南坠子|opera|1980s', '陕北说书 刘巧团圆|陕北说书|opera|1980s',
  ],
  B10: [
    '蝶恋花 答李淑一|余红仙|opera|1960s', '玉蜻蜓|蒋月泉|opera|1980s', '玉蜻蜓 庵堂认母|蒋月泉|opera|1980s', '宝玉夜探|蒋月泉|opera|1980s',
    '战长沙|蒋月泉|opera|1980s', '情探|徐丽仙|opera|1980s', '黛玉焚稿|徐丽仙|opera|1980s', '新木兰辞|盛小云|opera|2000s',
    '宫怨|朱慧珍|opera|1980s', '金陵塔|黄永生|opera|1980s', '苏州评弹 蝶恋花|盛小云|opera|2000s', '玉蜻蜓 厅堂夺子|蒋月泉|opera|1980s',
    '长生殿|徐丽仙|opera|1980s', '双珠凤|蒋月泉|opera|1980s', '白蛇传 断桥|盛小云|opera|2000s', '评弹 声声慢|盛小云|opera|2000s',
    '珍珠塔 方卿见娘|蒋月泉|opera|1980s', '王孝和|蒋月泉|opera|1980s', '梅竹|朱慧珍|opera|1980s', '苏州评弹 枫桥夜泊|盛小云|opera|2000s',
    '江苏民歌 茉莉花|程桂兰|f|1990s', '无锡景|程桂兰|f|1990s',
  ],
  C1: [
    '兰花花|王二妮|f|2000s', '赶牲灵|王二妮|f|2000s', '三十里铺|王二妮|f|2000s', '泪蛋蛋抛在沙蒿蒿林|王向荣|m|1990s',
    '哪达达也不如咱山沟沟|王向荣|m|1990s', '上去高山望平川|朱仲禄|m|1950s', '花儿与少年|西北民歌|f|1960s', '黄河船夫曲|李思命|m|1950s',
    '走西口|西北民歌|f|1960s', '五哥放羊|西北民歌|f|1960s', '想亲亲|西北民歌|f|1960s', '羊肚子手巾三道道蓝|王向荣|m|1990s',
    '黄土高坡|范琳琳|f|1980s', '我热恋的故乡|范琳琳|f|1980s', '信天游|程琳|f|1980s', '山丹丹开花红艳艳|王二妮|f|2000s',
    '推小车|西北民歌|m|1960s', '东方红|西北民歌|choir|1960s', '绣金匾|郭兰英|f|1960s', '翻身道情|郭兰英|f|1960s',
    '一道道水来一道道山|郭兰英|f|1960s', '清凌凌的水蓝莹莹的天|郭兰英|f|1960s', '北风吹|郭兰英|f|1960s', '横山里下来些游击队|西北民歌|m|1960s',
  ],
  C2: [
    '茉莉花|江苏民歌|f|1950s', '凤阳花鼓|安徽民歌|f|1950s', '编花篮|河南民歌|f|1950s', '龙船调|宋祖英|f|2000s',
    '采茶舞曲|浙江民歌|f|1970s', '孟姜女|江苏民歌|f|1950s', '太湖美|程桂兰|f|1980s', '拔根芦柴花|江苏民歌|f|1960s',
    '杨柳青|江苏民歌|f|1960s', '紫竹调|上海民歌|f|1960s', '小放牛|河北民歌|f|1960s', '沂蒙山小调|王音旋|f|1960s',
    '包楞调|山东民歌|f|1960s', '幸福歌|湖北民歌|f|1960s', '浏阳河|湖南民歌|f|1960s', '挑担茶叶上北京|湖南民歌|m|1960s',
    '放马山歌|云南民歌|f|1950s', '绣荷包|江苏民歌|f|1960s', '数鸭蛋|江苏民歌|f|1960s', '鲜花调|江苏民歌|f|1950s',
    '大九连环|江苏民歌|f|1950s', '姑苏风光|江苏民歌|f|1950s', '月儿弯弯照九州|江苏民歌|f|1950s', '无锡景|江苏民歌|f|1950s',
  ],
  C3: [
    '小河淌水|黄虹|f|1950s', '康定情歌|喻宜萱|f|1950s', '太阳出来喜洋洋|四川民歌|f|1950s', '槐花几时开|四川民歌|f|1950s',
    '采茶调|云南民歌|f|1950s', '蝴蝶泉边|赵履珠|f|1960s', '弥渡山歌|云南民歌|f|1950s', '十大姐|云南民歌|f|1950s',
    '猜调|云南民歌|f|1950s', '放马山歌|云南民歌|f|1950s', '远方的客人请你留下来|合唱|choir|1950s', '川江号子|四川民歌|m|1950s',
    '船工号子|四川民歌|m|1950s', '阿佤人民唱新歌|云南民歌|f|1960s', '月光下的凤尾竹|于淑珍|f|1970s', '有一个美丽的地方|云南民歌|f|1960s',
    '马铃儿响来玉鸟儿唱|云南民歌|f|1960s', '婚誓|云南民歌|f|1960s', '缅桂花开十里香|云南民歌|f|1960s', '采蘑菇的小姑娘|儿歌|child|1980s',
    '歌唱二小放牛郎|合唱|choir|1950s', '幸福山歌|云南民歌|f|1960s', '彝族舞曲|云南民歌|f|1970s', '杵歌|云南民歌|f|1960s',
  ],
  C4: [
    '乌苏里船歌|郭颂|m|1960s', '月儿明风儿静|东北民歌|f|1950s', '松花江上|东北民歌|m|1950s', '新货郎|郭颂|m|1960s',
    '瞧情郎|郭颂|m|1960s', '丢戒指|郭颂|m|1960s', '大顶子山高又高|郭颂|m|1960s', '走上这高高的兴安岭|吕文科|m|1960s',
    '鄂伦春小唱|东北民歌|m|1950s', '小看戏|东北民歌|f|1950s', '看秧歌|东北民歌|f|1950s', '生产忙|东北民歌|f|1950s',
    '东北民歌 摇篮曲|东北民歌|f|1950s', '长春谣|东北民歌|m|1960s', '东北风|东北民歌|f|1960s', '小拜年|东北民歌|f|1960s',
    '乌苏里江|东北民歌|f|1970s', '雪花飘飘|东北民歌|f|1960s', '北国的雪|东北民歌|m|1970s', '兴安岭上雪花飘|东北民歌|f|1960s',
    '我爱黑龙江|东北民歌|f|1970s', '东北好地方|东北民歌|m|1960s', '小寒大寒又一年|东北民歌|f|1980s', '关东情|东北民歌|m|1980s',
  ],
  C5: [
    '达坂城的姑娘|王洛宾|m|1940s', '青春舞曲|王洛宾|m|1940s', '半个月亮爬上来|新疆民歌|f|1950s', '花儿为什么这样红|于淑珍|f|1970s',
    '阿拉木汗|新疆民歌|m|1950s', '掀起你的盖头来|新疆民歌|m|1950s', '玛依拉|新疆民歌|f|1950s', '在银色的月光下|新疆民歌|f|1950s',
    '可爱的一朵玫瑰花|新疆民歌|f|1950s', '塔里木河|新疆民歌|f|1970s', '吐鲁番的葡萄熟了|关牧村|f|1980s', '曲蔓地|新疆民歌|f|1950s',
    '我们新疆好地方|新疆民歌|f|1950s', '新疆好|新疆民歌|choir|1950s', '阿娜尔汗|新疆民歌|f|1950s', '黑眼睛|新疆民歌|f|1950s',
    '沙枣花儿香|新疆民歌|f|1970s', ' buddy 新疆|新疆民歌|m|1950s', '达坂城|克里木|m|1980s', '亚克西|新疆民歌|m|1950s',
    '古丽|新疆民歌|f|1980s', '天山青松根连根|新疆民歌|f|1970s', '伊犁河|新疆民歌|f|1970s', '喀什噶尔女郎|新疆民歌|f|1980s',
  ],
  C6: [
    '北京的金山上|才旦卓玛|f|1960s', '美丽的草原我的家|德德玛|f|1980s', '蒙古人|腾格尔|m|1990s', '鸿雁|呼斯楞|m|2010s',
    '敖包相会|张振富|m|1970s', '青藏高原|李娜|f|1990s', '走进西藏|李娜|f|1990s', '珠穆朗玛|彭丽媛|f|1990s',
    '走出喜马拉雅|李娜|f|1990s', '故乡|腾格尔|m|1990s', '天堂|腾格尔|m|1990s', '牧歌|腾格尔|m|1990s',
    '赞歌|胡松华|m|1960s', '翻身农奴把歌唱|才旦卓玛|f|1960s', '洗衣歌|才旦卓玛|f|1960s', '北京有个金太阳|才旦卓玛|f|1960s',
    '草原上升起不落的太阳|胡松华|m|1950s', '嘎达梅林|腾格尔|m|1990s', '森吉德玛|德德玛|f|1980s', '这片草原|齐峰|m|2000s',
    '天路|巴桑|f|2000s', '蒙古长调|德德玛|f|1980s', '天上的风|德德玛|f|1980s', '格桑花开|阿兰|f|2010s',
  ],
  D1: [
    '天涯歌女|周璇|f|1940s', '夜上海|周璇|f|1940s', '何日君再来|周璇|f|1940s', '四季歌|周璇|f|1940s',
    '月圆花好|周璇|f|1940s', '凤凰于飞|周璇|f|1940s', '夜来香|李香兰|f|1940s', '恨不相逢未嫁时|李香兰|f|1940s',
    '如果没有你|白光|f|1940s', '魂萦旧梦|白光|f|1940s', '等着你回来|白光|f|1940s', '我有一段情|吴莺音|f|1940s',
    '岷江夜曲|吴莺音|f|1940s', '南屏晚钟|崔萍|f|1950s', '玫瑰玫瑰我爱你|姚莉|f|1940s', '得不到的爱情|姚莉|f|1940s',
    '春风吻上我的脸|姚莉|f|1950s', '蔷薇处处开|龚秋霞|f|1940s', '花样的年华|周璇|f|1940s', '采槟榔|周璇|f|1940s',
    '黄叶舞秋风|周璇|f|1940s', '五月的风|周璇|f|1940s', '小小洞房|周璇|f|1940s', '真善美|姚莉|f|1940s',
  ],
  E1: [
    '小城故事|邓丽君|f|1970s', '我只在乎你|邓丽君|f|1980s', '渡口|蔡琴|f|1980s', '你的眼神|蔡琴|f|1980s',
    '欢颜|齐豫|f|1970s', '船歌|齐豫|f|1980s', '跟着感觉走|苏芮|f|1980s', '一样的月光|苏芮|f|1980s',
    '滚滚红尘|陈淑桦|f|1990s', '问|陈淑桦|f|1990s', '大海|张雨生|m|1990s', '天天想你|张雨生|m|1980s',
    '追梦人|凤飞飞|f|1990s', '鲁冰花|甄妮|f|1980s', '谁的眼泪在飞|孟庭苇|f|1990s', '冬季到台北来看雨|孟庭苇|f|1990s',
    '领悟|辛晓琪|f|1990s', '我是不是你最疼爱的人|潘越云|f|1980s', '童年|罗大佑|m|1980s', '恋曲1990|罗大佑|m|1990s',
    '凡人歌|李宗盛|m|1990s', '一场游戏一场梦|王杰|m|1980s', '其实你不懂我的心|童安格|m|1980s', '花心|周华健|m|1990s',
    '爱如潮水|张信哲|m|1990s', '听海|张惠妹|f|1990s', '至少还有你|林忆莲|f|2000s', '橄榄树|齐豫|f|1970s',
  ],
  E2: [
    '难忘今宵|李谷一|f|1980s', '故乡的云|费翔|m|1980s', '小螺号|程琳|f|1980s', '我热恋的故乡|范琳琳|f|1980s',
    '思念|毛阿敏|f|1980s', '绿叶对根的情意|毛阿敏|f|1980s', '晚秋|毛宁|m|1990s', '我不想说|杨钰莹|f|1990s',
    '白天不懂夜的黑|那英|f|1990s', '征服|那英|f|1990s', '最炫民族风|凤凰传奇|m|2000s', '风雨彩虹铿锵玫瑰|田震|f|1990s',
    '执着|田震|f|1990s', '爱的奉献|韦唯|f|1980s', '弯弯的月亮|刘欢|m|1990s', '好汉歌|刘欢|m|1990s',
    '祝你平安|孙悦|f|1990s', '懂你|满文军|m|1990s', '好人一生平安|李娜|f|1990s', '精忠报国|屠洪刚|m|1990s',
    '快乐老家|陈明|f|1990s', '大中国|高枫|m|1990s', '涛声依旧|毛宁|m|1990s', '雾里看花|那英|f|1990s',
  ],
  E3: [
    '七里香|周杰伦|m|2000s', '晴天|周杰伦|m|2000s', '十年|陈奕迅|m|2000s', '江南|林俊杰|m|2000s',
    '红豆|王菲|f|1990s', '流年|王菲|f|2000s', '天黑黑|孙燕姿|f|2000s', '遇见|孙燕姿|f|2000s',
    '倒带|蔡依林|f|2000s', '恋人未满|S.H.E|f|2000s', '突然好想你|五月天|m|2000s', '倔强|五月天|m|2000s',
    '2002年的第一场雪|刀郎|m|2000s', '两只蝴蝶|庞龙|m|2000s', '老鼠爱大米|杨臣刚|m|2000s', '隐形的翅膀|张韶涵|f|2000s',
    '模特|李荣浩|m|2010s', '演员|薛之谦|m|2010s', '泡沫|邓紫棋|f|2010s', '凉凉|张碧晨|f|2010s',
    '消愁|毛不易|m|2010s', '大鱼|周深|m|2010s', '时间煮雨|郁可唯|f|2010s', '不染|毛不易|m|2010s',
    '体面|于文文|f|2010s', '小幸运|田馥甄|f|2010s', '那些年|胡夏|m|2010s', '平凡之路|朴树|m|2010s',
  ],
  E4: [
    '睡在我上铺的兄弟|老狼|m|1990s', '恋恋风尘|老狼|m|1990s', '青春无悔|高晓松|m|1990s', '纯真年代|叶蓓|f|1990s',
    '斑马斑马|宋冬野|m|2010s', '安和桥|宋冬野|m|2010s', '南方姑娘|赵雷|m|2010s', '画|赵雷|m|2010s',
    '傲寒|马頔|m|2010s', '九月|周云蓬|m|2000s', '不会说话的爱情|周云蓬|m|2000s', '关于郑州的记忆|李志|m|2000s',
    '狐狸|万晓利|m|2000s', '北方女王|尧十三|m|2010s', '理想三旬|陈鸿宇|m|2010s', '奇妙能力歌|陈粒|f|2010s',
    '旅行的意义|陈绮贞|f|2000s', '宝贝|张悬|f|2000s', '董小姐|宋冬野|m|2010s', '成都|赵雷|m|2010s',
    '南山南|马頔|m|2010s', '同桌的你|老狼|m|1990s', '白衣飘飘的年代|叶蓓|f|1990s', '光阴的故事|罗大佑|m|1980s',
  ],
  E5: [
    '新长征路上的摇滚|崔健|m|1980s', '假行僧|崔健|m|1980s', '一无所有|崔健|m|1980s', '花房姑娘|崔健|m|1980s',
    '无地自容|黑豹|m|1990s', 'Don\'t Break My Heart|黑豹|m|1990s', '光芒之神|黑豹|m|1990s', '梦回唐朝|唐朝|m|1990s',
    '国际歌|唐朝|m|1990s', '回到拉萨|郑钧|m|1990s', '赤裸裸|郑钧|m|1990s', '灰姑娘|郑钧|m|1990s',
    '蓝莲花|许巍|m|2000s', '曾经的你|许巍|m|2000s', '故乡|许巍|m|2000s', '蚂蚁蚂蚁|张楚|m|1990s',
    '姐姐|张楚|m|1990s', '孤独的人是可耻的|张楚|m|1990s', '公路之歌|痛仰|m|2000s', '再见杰克|痛仰|m|2000s',
    '西湖|痛仰|m|2000s', '挪威的森林|伍佰|m|1990s', '浪人情歌|伍佰|m|1990s', '垃圾场|何勇|m|1990s',
    '钟鼓楼|何勇|m|1990s', '爱不爱我|零点乐队|m|1990s', '怒放的生命|汪峰|m|2000s', '飞得更高|汪峰|m|2000s',
  ],
  E6: [
    '贫民百万歌星|热狗|m|2000s', '我的生活|热狗|m|2000s', '关于小熊|蛋堡|m|2000s', '收敛水|蛋堡|m|2000s',
    '踩脚踏车|蛋堡|m|2000s', '天干物燥|GAI|m|2010s', '沧海一声笑|GAI|m|2010s', '星球坠落|李佳隆|m|2010s',
    '昔日余光|Tizzy T|m|2010s', '派对|Tizzy T|m|2010s', '满舒克|满舒克|m|2010s', '艾热|艾热|m|2010s',
    '那吾克热|那吾克热|m|2010s', '派克特|派克特|m|2010s', '亲密爱人2017|法老|m|2010s', '老师好|阴三儿|m|2000s',
    '干大事|顽童MJ116|m|2010s', '走位|顽童MJ116|m|2010s', 'Life\'s a Struggle|宋岳庭|m|2000s', '差不多先生|热狗|m|2000s',
    '空城计|GAI|m|2010s', '明天不上班|谢帝|m|2010s', '目不转睛|王以太|m|2010s', '时间是金|王以太|m|2010s',
  ],
  E7: [
    '普通朋友|陶喆|m|1990s', '飞机场的10:30|陶喆|m|1990s', '黑色柳丁|陶喆|m|2000s', '小镇姑娘|陶喆|m|1990s',
    '唯一|王力宏|m|2000s', '公转自转|王力宏|m|1990s', '爱你等于爱自己|王力宏|m|1990s', '三人游|方大同|m|2000s',
    '特别的人|方大同|m|2010s', '春风吹|方大同|m|2000s', '写一首歌|顺子|f|1990s', '有你的快乐|王若琳|f|2000s',
    '走钢索的人|李泉|m|2000s', '我要我们在一起|李泉|m|2000s', '情人|杜德伟|m|2000s', '夜太黑|林忆莲|f|1990s',
    '最熟悉的陌生人|萧亚轩|f|1990s', '让我一次爱个够|庾澄庆|m|1990s', '水星记|郭顶|m|2010s', '凄美地|郭顶|m|2010s',
    '爱很简单|陶喆|m|1990s', '爱爱爱|方大同|m|2000s', '回家|顺子|f|1990s', '迷宫|王若琳|f|2000s',
  ],
  E8: [
    '爱你在心口难开|张蔷|f|1980s', '星期六|张蔷|f|1980s', '月光DISCO|张蔷|f|1980s', '冬天里的一把火|张蔷|f|1980s',
    '你要跳舞吗|新裤子|m|2010s', '没有理想的人不伤心|新裤子|m|2010s', '你要跳舞吗|新裤子|m|2010s', '失恋阵线联盟|草蜢|m|1990s',
    '宝贝对不起|草蜢|m|1990s', '半点心|草蜢|m|1990s', '青苹果乐园|小虎队|m|1980s', '爱|小虎队|m|1990s',
    '狂野之城|郭富城|m|1990s', '对你爱不完|郭富城|m|1990s', '眉飞色舞|郑秀文|f|2000s', '不如跳舞|陈慧琳|f|2000s',
    '日不落|蔡依林|f|2000s', '爱你|王心凌|f|2000s', '路灯下的小姑娘|张蔷|f|1980s', '阿里巴巴|张蔷|f|1980s',
    '恼人的秋风|费翔|m|1980s', '冬天里的一把火|费翔|m|1980s', '舞女|张蔷|f|1980s', '迪斯科皇后|张蔷|f|1980s',
  ],
  E9: [
    '采蘑菇的小姑娘|儿歌|child|1980s', '小螺号|儿歌|child|1980s', '娃哈哈|儿歌|child|1980s', '两只老虎|儿歌|child|1980s',
    '找朋友|儿歌|child|1980s', '丢手绢|儿歌|child|1980s', '拔萝卜|儿歌|child|1980s', '小兔子乖乖|儿歌|child|1980s',
    '世上只有妈妈好|儿歌|child|1980s', '春天在哪里|儿歌|child|1980s', '种太阳|儿歌|child|1980s', '歌声与微笑|儿歌|child|1980s',
    '聪明的一休|儿歌|child|1980s', '黑猫警长|儿歌|child|1980s', '葫芦娃|儿歌|child|1980s', '蓝精灵|儿歌|child|1980s',
    '小星星|儿歌|child|1980s', '我在马路边捡到一分钱|儿歌|child|1980s', '鲁冰花|儿歌|child|1980s', '虫儿飞|儿歌|child|1990s',
    '让我们荡起双桨|儿歌|child|1950s', '小燕子|儿歌|child|1950s', '数鸭子|儿歌|child|1980s', '卖报歌|儿歌|child|1930s',
  ],
  E10: [
    '保卫黄河|合唱|choir|1930s', '团结就是力量|合唱|choir|1940s', '义勇军进行曲|合唱|choir|1930s', '我的祖国|合唱|choir|1950s',
    '唱支山歌给党听|合唱|choir|1960s', '没有共产党就没有新中国|合唱|choir|1940s', '咱们工人有力量|合唱|choir|1940s', '在希望的田野上|合唱|choir|1980s',
    '走进新时代|合唱|choir|1990s', '春天的故事|合唱|choir|1990s', '爱我中华|合唱|choir|1990s', '十送红军|合唱|choir|1960s',
    '四渡赤水出奇兵|合唱|choir|1960s', '过雪山草地|合唱|choir|1960s', '游击队歌|合唱|choir|1930s', '我是一个兵|合唱|choir|1950s',
    '打靶归来|合唱|choir|1960s', '学习雷锋好榜样|合唱|choir|1960s', '军中绿花|合唱|choir|1990s', '当兵的人|合唱|choir|1990s',
    '我的中国心|张明敏|m|1980s', '鼓浪屿之波|合唱|choir|1980s', '祖国不会忘记|合唱|choir|1990s', '我爱你中国|叶佩英|f|1970s',
  ],
};

const sha = (s) => createHash('sha256').update(s).digest('hex');
const normKey = (s) => String(s || '').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '');

function main() {
  const seeds = JSON.parse(readFileSync(SEEDS_FILE, 'utf8'));
  const packsDoc = JSON.parse(readFileSync(path.join(HERE, 'packs.json'), 'utf8'));
  const packIds = new Set(packsDoc.packs.map((p) => p.id));

  const seen = new Set();
  for (const s of seeds) {
    const pack = existingPack(s);
    if (!pack || !packIds.has(pack)) console.log('UNASSIGNED existing', s.id, s.slug);
    else s.pack = pack;
    seen.add(normKey(s.expected_artist || s.expected_artist_any?.[0]) + '|' + normKey(s.expected_title || s.title));
  }
  // dedupe identical existing seeds (same title+artist) by dropping later ones from generation only (keep data)
  let added = 0;
  for (const pack of packsDoc.packs) {
    const meta = PACK_META[pack.id];
    const list = LISTS[pack.id] || [];
    let seq = 1;
    for (const row of list) {
      const [title, artist, vocal = 'female', eraHint = '1980s'] = row.split('|');
      const key = normKey(artist) + '|' + normKey(title);
      if (seen.has(key)) continue;
      seen.add(key);
      const id = `${pack.id.toLowerCase()}n${String(seq).padStart(2, '0')}`;
      seq++;
      const slug = `${pack.id.toLowerCase()}-${sha(title + '|' + artist).slice(0, 8)}`;
      const s = {
        id, slug, title, query: `${title} ${artist}`, expected_title: title, expected_artist: artist,
        expected_artist_any: [artist],
        bucket: meta.bucket, pack: pack.id,
        language_tag: meta.language_tag, dialect: meta.dialect || '',
        primary_genre: meta.primary_genre, secondary_genres: [],
        genre_phrase: meta.genre_phrase + (eraHint ? ` ${eraHint}` : ''),
        vocal,
        instruments: vocal === 'opera' ? ['erhu', 'pipa', 'drums'] : vocal === 'choir' ? ['strings', 'brass', 'drums'] : ['strings', 'piano', 'drums'],
        mood: ['expressive', 'traditional'],
        era: eraHint, structure: 'verse-chorus', notes: '',
      };
      seeds.push(s);
      added++;
    }
  }
  const counts = {};
  for (const s of seeds) counts[s.pack] = (counts[s.pack] || 0) + 1;
  const short = packsDoc.packs.map((p) => [p.id, counts[p.id] || 0]).filter(([, n]) => n < 15);
  console.log(`seeds total=${seeds.length} added=${added} packs=${packsDoc.packs.length}`);
  console.log('packs below 15 candidates:', short.map(([id, n]) => `${id}:${n}`).join(', ') || 'none');
  if (!dry) writeFileSync(SEEDS_FILE, JSON.stringify(seeds, null, 2));
  console.log(dry ? 'dry run' : `wrote ${SEEDS_FILE}`);
}
main();
