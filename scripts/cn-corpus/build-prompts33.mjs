#!/usr/bin/env node
// Builds eval/prompts-33.json: one fixed generation prompt per style pack (33),
// each with a style string aligned to the pack's training style vocabulary and
// a complete multi-section lyric in the pack's language/dialect, so generation
// evaluation and blind listening cover all 33 corpus styles instead of the old
// 9 coarse prompt categories.
//   node scripts/cn-corpus/build-prompts33.mjs
//   node scripts/cn-corpus/build-prompts33.mjs --duration 240 --out eval/prompts-33-full.json
// Default duration ceiling is 240s (full song, no 130s cut); the committed
// eval/prompts-33.json is the historical 130s-ceiling bank used for the
// 2026-12-17 33-style evaluation and must not be overwritten.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const allPacks = JSON.parse(readFileSync(path.join(HERE, 'packs.json'), 'utf8')).packs;
const args = process.argv.slice(2);
const arg = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const activeOnly = args.includes('--active-only');
const packs = activeOnly ? allPacks.filter((p) => !p.retired) : allPacks;
const DURATION = Number(arg('--duration', '240'));
const OUT_FILE = path.resolve(CORPUS, arg('--out', 'eval/prompts-33.json'));
if (!Number.isFinite(DURATION) || DURATION < 60 || DURATION > 600) throw new Error(`invalid --duration ${DURATION}`);

const DEFS = {
  A1: {
    language: 'Cantonese',
    style: 'Cantonese, 1980s Cantopop classic, expressive female vocal, strings and piano and drums, nostalgic, 76 BPM',
    lyrics: `[Verse 1]
維港嘅風 吹過舊碼頭
霓虹倒影 照進我眼眸
細個拖你手 行過這長街
收音機裡面 播住那舊歌

[Pre-Chorus]
時間似水流 轉眼幾多秋
你嘅笑聲 仍在我心頭

[Chorus]
如若再見 請你講聲好
舊日嘅夢 仲未走得冇
無論世界 點樣變幻飄搖
有這首歌 陪住我等到老

[Verse 2]
茶餐廳嘅窗 滿是水蒸氣
兩杯鴛鴦 飲到夜已深
巴士窗外 燈火往後退
我哋嘅故事 藏喺歌詞裡

[Bridge]
唔知你今日 過得幾好
會唔會偶然 哼返這段路

[Chorus]
如若再見 請你講聲好
舊日嘅夢 仲未走得冇
無論世界 點樣變幻飄搖
有這首歌 陪住我等到老

[Outro]
維港嘅風 仍然咁溫柔
淡淡記憶 留低這句詩`,
  },
  A2: {
    language: 'Hokkien',
    style: 'Hokkien, Taiwanese Hokkien pop song, warm male vocal, strings and piano and drums, expressive, nostalgic, 80 BPM',
    lyrics: `[Verse 1]
海風吹過阮的窗
想起彼年離開的彼工
阿母的目屎 滴落門縫
講一聲出外 凡事著保重

[Pre-Chorus]
月娘照著故鄉的路
想起厝內的燈火

[Chorus]
故鄉的雨 落袂停
我佇異鄉 數著天星
一句思念 講予誰來聽
望你平安 望你逐工好命

[Verse 2]
街仔路的霓虹 閃閃爍爍
親像細漢時 咱的眠夢
若有一工 我會轉去
用雙手抱你 講我毋甘

[Bridge]
火車過站 一聲一聲
我叫著你的名

[Chorus]
故鄉的雨 落袂停
我佇異鄉 數著天星
一句思念 講予誰來聽
望你平安 望你逐工好命

[Outro]
故鄉的雨 猶原落袂停
我會轉去 佮你講一聲 我轉來矣`,
  },
  A3: {
    language: 'Hakka',
    style: 'Hakka, Hakka folk ballad, female vocal, acoustic guitar, gentle, nostalgic, 66 BPM',
    lyrics: `[Verse 1]
山風吹過滿山个茶園
阿公戴等笠麻行到田邊
細時个山路 還印在眼前
一轉眼 已過幾十年

[Pre-Chorus]
亻厓係客家人 毋敢忘本
一句山歌 唱到天光

[Chorus]
歸來吧 歸來吧
屋下个燈火 還為你留等
山歌一唱 心就定下來
無論行到幾遠 故鄉在等你

[Verse 2]
阿婆在灶下 煮一鑊擂茶
香氣飄過 屋前个禾埕
細人仔在禾坪 逐等雞仔跑
笑聲同花香 滿滿个屋家

[Bridge]
月光光 照地堂
阿妹在等 外出的阿哥轉屋下

[Chorus]
歸來吧 歸來吧
屋下个燈火 還為你留等
山歌一唱 心就定下來
無論行到幾遠 故鄉在等你

[Outro]
山歌一唱 心就定下來
故鄉在等你 轉屋下`,
  },
  A4: {
    language: 'Mandarin',
    style: 'Mandarin, Sichuanese hip hop, male vocal, drum machine and synth, humorous, confident, 96 BPM',
    lyrics: `[Verse 1]
成都的夜 巴適得板
火鍋冒煙 擺起龍門陣
兄弟喊我 快點出來耍
街沿邊邊 坐到半夜三更

[Pre-Chorus]
莫得啥子 過不去的坎
雄起雄起 笑眯眯地幹

[Chorus]
四川話 說起好安逸
辣得冒汗 笑得沒脾氣
天大的事 一頓火鍋就搞定
我們在這兒 活得巴適又安逸

[Verse 2]
巷子口口 賣豆花的孃孃
問我最近 啷個那麼忙
我說莫慌 慢慢來噻
日子要得 越過越敞亮

[Bridge]
曉得天上 不會掉餡餅
曉得腳下 要自己踩穩

[Chorus]
四川話 說起好安逸
辣得冒汗 笑得沒脾氣
天大的事 一頓火鍋就搞定
我們在這兒 活得巴適又安逸

[Outro]
安得兒 安逸
巴適得板 安逸慘了`,
  },
  A5: {
    language: 'Mandarin',
    style: 'Mandarin, northeastern Chinese folk pop, male vocal, erhu and acoustic guitar, humorous, folksy, 90 BPM',
    lyrics: `[Verse 1]
咱家門口 那條大河沿
冬天結冰 能滑出二里遠
老鐵們聚在 熱乎乎的炕上
嘮嘮家常 越嘮越有勁兒

[Pre-Chorus]
別管外面 天兒有多冷
屋裡這個熱乎勁兒 賊拉得勁

[Chorus]
咋整啊 咱就這麼痛快地活
有啥事兒 咱哥幾個一起扛著
嘎哈呢 別擱那兒磨嘰了
整兩杯 嘮嘮嗑 日子才叫得勁兒

[Verse 2]
大街上賣 凍梨和冰糖葫蘆
大娘說話 一聽就老親切了
不管走多遠 都忘不了這嘎達
那片黑土地 養大咱這幫人兒

[Bridge]
有啥過不去的 坎兒喲
嘮一嘮 就都不是事兒

[Chorus]
咋整啊 咱就這麼痛快地活
有啥事兒 咱哥幾個一起扛著
嘎哈呢 別擱那兒磨嘰了
整兩杯 嘮嘮嗑 日子才叫得勁兒

[Outro]
整兩杯 嘮嘮嗑
咱東北人 就這麼得勁兒`,
  },
  A6: {
    language: 'Mandarin',
    style: 'Mandarin, Northwestern Chinese dialect rock song, male vocal, strings and piano and drums, expansive, storytelling, 88 BPM',
    lyrics: `[Verse 1]
塬上的風 吹過土窯洞
信天游一句 唱得山也動
額站在坡坡上 望那黃河
浪花兒翻滾 都是咱的命喲

[Pre-Chorus]
額的故鄉 在那黃土坡
一碗油潑辣子 吃得美滴很

[Chorus]
咥一碗泡饃 咋咧嘛
吼一段秦腔 嘹咋咧
天大地大 額都不害怕
走到哪達 都忘不了這黃土坡

[Verse 2]
老漢的煙袋 鍋鍋兒亮閃閃
婆姨的剪紙 貼滿了窗欞兒
娃娃們追著 羊群滿山跑
夕陽把山樑 染成金燦燦

[Bridge]
額說這日子 要一步一步走
額說這歌兒 要一聲一聲唱

[Chorus]
咥一碗泡饃 咋咧嘛
吼一段秦腔 嘹咋咧
天大地大 額都不害怕
走到哪達 都忘不了這黃土坡

[Outro]
走遍天下 額還是愛這黃土坡
美滴很 嘹咋咧`,
  },
  B1: {
    language: 'Mandarin',
    style: 'Mandarin, Chinese traditional-style guofeng pop, female vocal, guzheng and dizi, poetic, gentle, 80 BPM',
    lyrics: `[Verse 1]
青石階前 雨打芭蕉葉
一紙素箋 寫不完離別
檐下風鈴 輕搖舊歲月
誰家燈火 照亮了長街

[Pre-Chorus]
折一枝寒梅 寄與遠山月
琴聲落處 心事都成雪

[Chorus]
山河入畫 畫不盡牽掛
一曲清音 唱遍了天涯
青衫白髮 任它流年交錯
願作江南 一夢裡的花

[Verse 2]
小橋流水 煙雨鎖樓台
烏篷船過 驚起一池漣漪
我把相思 研進了松煙墨
寫一句 願君平安如昔

[Bridge]
往事如歌 悠悠入夢來
明月清風 與我共徘徊

[Chorus]
山河入畫 畫不盡牽掛
一曲清音 唱遍了天涯
青衫白髮 任它流年交錯
願作江南 一夢裡的花

[Outro]
山河入畫 一曲清音
願作江南 一夢裡的花`,
  },
  B2: {
    language: 'Mandarin',
    style: 'Mandarin, guofeng opera pop, opera-style vocal delivery, erhu and synth pads, dramatic, poetic, 84 BPM',
    lyrics: `[Verse 1]
梨園深處 鑼鼓催人醒
水袖起落 半生浮沉影
一抹胭脂 點染了舊夢
唱詞裡 誰把故事重提

[Pre-Chorus]
台上一聲嘆 台下淚沾衣
悲歡離合 都付與皮黃裡

[Chorus]
一開腔 戲腔穿過千年霜
驚鴻一瞥 月色也微涼
唱不盡 人間多少聚散無常
一折戲 演盡了世事滄桑

[Verse 2]
弦索聲聲 訴說舊時光
青衣回眸 眉目寫滿滄桑
台下看客 換了一茬又一茬
唯有那腔調 還在戲樓迴盪

[Bridge]
水袖一甩 甩去半世風霜
鑼鼓一響 又是一場開場

[Chorus]
一開腔 戲腔穿過千年霜
驚鴻一瞥 月色也微涼
唱不盡 人間多少聚散無常
一折戲 演盡了世事滄桑

[Outro]
一折戲 演盡世事滄桑
一開腔 還是舊時光`,
  },
  B3: {
    language: 'Mandarin',
    style: 'Mandarin, Peking opera, opera-style vocal delivery, jinghu and big gong, dramatic, theatrical, 96 BPM',
    lyrics: `[Verse 1]
鑼鼓響 夜幕降
大幕拉開 燈火輝煌
老生登場 一聲高唱
唱的是 忠孝節義 千古流芳

[Pre-Chorus]
胡琴一響 滿堂皆靜
有板有眼 字正腔圓 韻味長

[Chorus]
看那台上 一杆帥旗風中揚
生旦淨丑 演盡人間百態樣
唱念做打 全是功夫真章
一招一式 皆承先賢遺光

[Verse 2]
水袖翩飛 身段婉轉如鶯
花臉一亮 雷霆萬鈞氣昂昂
少年莫笑 戲中人痴狂
戲裡戲外 都是人生一場

[Bridge]
燈光再暗 鑼鼓又響
一代代人 把這腔調傳唱

[Chorus]
看那台上 一杆帥旗風中揚
生旦淨丑 演盡人間百態樣
唱念做打 全是功夫真章
一招一式 皆承先賢遺光

[Outro]
鑼鼓聲歇 掌聲如浪
好一齣 國粹京腔`,
  },
  B4: {
    language: 'Mandarin',
    style: 'Mandarin, Kunqu and Yue opera, opera-style vocal delivery, yuehu and pipa, lyrical, dramatic, 78 BPM',
    lyrics: `[Verse 1]
笛聲幽咽 起在春日樓台
水磨腔軟 唱得柳絮徘徊
一柄折扇 半掩今生的心事
夢回牡丹亭前 情絲難解

[Pre-Chorus]
問世間情為何物啊
直教人 生死相許 不悔

[Chorus]
唱一折遊園驚夢 月色如水
水袖拋開 千年相思成堆
越音婉轉 吳儂軟語輕飛
戲中的人 不知今夕是誰

[Verse 2]
小橋流水處 胡琴聲聲催
青衣輾轉 眉間一點淚
台下燈火明滅 戲散人未歸
只留餘音 繞樑三日不散

[Bridge]
繁華落盡 幾度春秋輪迴
唯有這水磨腔 依然年年歲歲

[Chorus]
唱一折遊園驚夢 月色如水
水袖拋開 千年相思成堆
越音婉轉 吳儂軟語輕飛
戲中的人 不知今夕是誰

[Outro]
餘音未散 月色如水
夢裡不知 今夕是誰`,
  },
  B5: {
    language: 'Mandarin',
    style: 'Mandarin, Huangmei opera, female opera vocal, gaohu and dizi, lively, folky, 96 BPM',
    lyrics: `[Verse 1]
樹上的鳥兒成雙對
田埂邊 春風吹綠了水
哥挑擔 妹提水 笑聲滿村飛
唱一首黃梅調 把日子都唱醉

[Pre-Chorus]
你耕田來我織布
夫妻恩愛 苦也覺甜

[Chorus]
黃梅調 一曲傳四方
揮鋤頭 唱得稻花香
天仙配的舊故事 誰還在傳唱
新人新事 唱出新氣象

[Verse 2]
大槐樹下 老茶館門前
絲弦一響 圍滿了老鄉
姑娘打著拍子 笑聲如銀鈴
站在田間地頭 就是咱的戲台

[Bridge]
關腔一轉 又起迴風
戲裡的人情 暖了咱的心房

[Chorus]
黃梅調 一曲傳四方
揮鋤頭 唱得稻花香
天仙配的舊故事 誰還在傳唱
新人新事 唱出新氣象

[Outro]
唱一曲黃梅調 日子甜如蜜
田間地頭 都是咱的戲台`,
  },
  B6: {
    language: 'Mandarin',
    style: 'Mandarin, Northern bangzi opera, opera-style vocal delivery, banhu and big drum, heroic, dramatic, 108 BPM',
    lyrics: `[Verse 1]
梆子一響 聲震九霄雲外
板胡一拉 滿台風雷雨電
高腔一吼 震得山河都動
唱的是 英雄豪傑 氣吞山河

[Pre-Chorus]
起板如雷 落腔如鐵
慷慨悲歌 幾百年不絕

[Chorus]
這一方水土 養一方腔
黃土地上的吼聲 粗獷又滾燙
悲歡離合 都唱得盪氣迴腸
看那索棍一劈 劈開千層浪

[Verse 2]
台柱子一亮 身段多威武
靠旗一展 光耀滿堂
老老少少 圍在台前不願走
聽得熱血 在心中奔湧

[Bridge]
梆聲聲聲 歲月重重
一代代藝人 把根扎在黃土中

[Chorus]
這一方水土 養一方腔
黃土地上的吼聲 粗獷又滾燙
悲歡離合 都唱得盪氣迴腸
看那索棍一劈 劈開千層浪

[Outro]
梆聲未歇 戲韻悠長
黃土高坡上 吼一聲盪氣迴腸`,
  },
  B7: {
    language: 'Cantonese',
    style: 'Cantonese, Cantonese opera, opera-style vocal delivery, gaohu and gong, dramatic, theatrical, 96 BPM',
    lyrics: `[Verse 1]
鑼鼓一響 大戲開場
高胡聲起 響徹嶺南街巷
臺上花旦 水袖輕揚
唱一段 才子佳人 情牽西廂

[Pre-Chorus]
二黃一唱 聲聲入畫堂
悲歡離合 都寫在戲文上

[Chorus]
粵韻悠揚 傳遍了珠江
一腔一調 唱盡世事滄桑
古老戲臺 燈火璀璨明亮
南北九功 唱出這方水土的昂揚

[Verse 2]
花面一亮 滿堂都拍掌
武生翻騰 身似燕子穿樑
阿公阿婆 坐在榕樹頭聽
細路跟住 唱返幾句腔

[Bridge]
鑼鼓未停 戲夢未散場
一代一代 把這鄉音傳唱

[Chorus]
粵韻悠揚 傳遍了珠江
一腔一調 唱盡世事滄桑
古老戲臺 燈火璀璨明亮
南北九功 唱出這方水土的昂揚

[Outro]
鑼鼓未停 粵韻悠長
這方水土的鄉音 代代傳唱`,
  },
  B8: {
    language: 'Mandarin',
    style: 'Mandarin, Hunan flower drum opera, female opera vocal, suona and big drum, lively, folksy, 96 BPM',
    lyrics: `[Verse 1]
鑼鼓敲得 喜洋洋
小旦一出 滿台都亮堂
手拿彩帕 轉個圓圈圈
唱一段 花鼓調 鬧得人心歡

[Pre-Chorus]
路邊野花 開得噴噴香
打個哈哈 唱到日頭落山崗

[Chorus]
花鼓戲 唱得那個溜溜轉
鄉裡鄉親 圍到戲台邊
東家長 西家短 都編成了歌
唱的是 咱老百姓 實實在在的甜

[Verse 2]
賣貨郎 挑著擔子晃悠悠
俏妹子 門前綉荷包 偷偷笑
趣事一籮筐 越唱越有味道
濃濃鄉音 聲聲入心窩

[Bridge]
鑼鼓響 歌聲揚
把這好日子 一齊唱亮堂

[Chorus]
花鼓戲 唱得那個溜溜轉
鄉裡鄉親 圍到戲台邊
東家長 西家短 都編成了歌
唱的是 咱老百姓 實實在在的甜

[Outro]
花鼓調 喲呵嗨
把這好日子 一齊唱亮堂`,
  },
  B9: {
    language: 'Mandarin',
    style: 'Mandarin, Jingyun dagu narrative singing, male vocal, sanxian and drum, heroic, solemn, 90 BPM',
    lyrics: `[Verse 1]
大鼓一敲 響咚噠
三弦一撥 故事開了腔
說的是 英雄好漢 俠骨柔腸
唱的是 人間正道 歲月悠悠長

[Pre-Chorus]
一聲高腔 入雲端
字字句句 落在人心坎

[Chorus]
一塊醒木 拍出千軍萬馬
一張鼓板 訴盡春秋冬夏
坐唱那古今多少事 都付笑談中
問誰知 曲藝人的一腔情衷

[Verse 2]
茶館裡 老聽眾 閉目聽得入神
青年人 舉手機 也把那腔調珍藏
京津的巷子口 鼓聲還在迴盪
說不盡的 是那舊時光的芬芳

[Bridge]
鼓板聲聲 催人向前
一代代藝人 把這份傳承扛在肩

[Chorus]
一塊醒木 拍出千軍萬馬
一張鼓板 訴盡春秋冬夏
坐唱那古今多少事 都付笑談中
問誰知 曲藝人的一腔情衷

[Outro]
鼓板一聲收 滿堂皆寂靜
餘韻還在 巷子口迴盪`,
  },
  B10: {
    language: 'Mandarin',
    style: 'Mandarin, Suzhou pingtan narrative singing, female vocal, pipa and sanxian, lyrical, expressive, 84 BPM',
    lyrics: `[Verse 1]
琵琶三弦 聲聲慢
小橋流水 映著月一彎
吳儂軟語 唱一段評彈
把江南的煙雨 都揉進了唱腔裡

[Pre-Chorus]
三笑姻緣 說不盡纏綿
紅娘聲聲 喚醒了春天

[Chorus]
一曲評彈 千年古韻傳
弦索叮咚 流淌在江南水岸
書場燈影 照著舊時人家
清茶一盞 聽盡了世事悲歡

[Verse 2]
茶館裡 老先生 輕撥琴弦
姑娘們 搖著團扇 聽得入迷
多少故事 在弦上流轉
蘇州的夜色 因此溫柔纏綿

[Bridge]
月落烏啼 霜滿天
一曲未終 情已綿延

[Chorus]
一曲評彈 千年古韻傳
弦索叮咚 流淌在江南水岸
書場燈影 照著舊時人家
清茶一盞 聽盡了世事悲歡

[Outro]
弦索聲歇 餘音綿延
江南的夜色 溫柔如願`,
  },
  C1: {
    language: 'Mandarin',
    style: 'Mandarin, northern Shaanxi folk song, female vocal, suona and big drum, bright, energetic, 88 BPM',
    lyrics: `[Verse 1]
山丹丹開花 紅艷艷
信天游一唱 天也藍
走不完的溝溝 望不斷的塬
歌聲飛過 一道道山

[Pre-Chorus]
羊肚手巾 頭上扎
白格生生的臉蛋 笑成花

[Chorus]
拉話話 就拉個心裡的話
唱歌兒 就唱個驚天動地一下
黃河水 嘩啦啦 向東流
咱陝北人 生來就愛這片黃土崖

[Verse 2]
窯洞前 晾著紅棗和南瓜
老黃牛 慢悠悠 走回家
姑娘們 剪窗花 手兒巧
小夥子 打起腰鼓 精神百倍

[Bridge]
鑼鼓敲 嗩吶吹
這日子過得 紅紅火火 美滋滋

[Chorus]
拉話話 就拉個心裡的話
唱歌兒 就唱個驚天動地一下
黃河水 嘩啦啦 向東流
咱陝北人 生來就愛這片黃土崖

[Outro]
信天游一唱 天也藍
黃土坡上 唱不完的好光景`,
  },
  C2: {
    language: 'Mandarin',
    style: 'Mandarin, Jiangnan Chinese folk song, female vocal, erhu and dizi, lyrical, gentle, 84 BPM',
    lyrics: `[Verse 1]
茉莉花開 白又香
小橋流水 繞著粉牆
採茶姑娘 歌兒嘹亮
一葉扁舟 劃過水中央

[Pre-Chorus]
微風吹過 楊柳輕擺
陣陣花香 飄進人家

[Chorus]
江南好 風景舊曾諳
日出江花 紅勝火
春來江水 綠如藍
一曲吳歌 唱醉了水鄉

[Verse 2]
雨後小巷 青石板泛光
阿婆坐在 門前刺繡忙
竹籃裡裝著 嫩綠的春茶
一句鄉音 把遊子喚回家

[Bridge]
船槳輕搖 歲月悠長
歌聲落在 水波上

[Chorus]
江南好 風景舊曾諳
日出江花 紅勝火
春來江水 綠如藍
一曲吳歌 唱醉了水鄉

[Outro]
一曲吳歌 唱醉了水鄉
煙雨江南 永遠是好地方`,
  },
  C3: {
    language: 'Mandarin',
    style: 'Mandarin, Southwestern Chinese folk song, male vocal, bamboo flute and strings, bright, lyrical, 96 BPM',
    lyrics: `[Verse 1]
山間鈴響 馬幫來
層層梯田 雲裡掛起來
阿妹站在 山坡上
一曲山歌 飄過九道崖

[Pre-Chorus]
清清的溪水 嘩啦啦地流
滿山的杜鵑 紅遍了山頭

[Chorus]
哎 唱起山歌 給遠方的人聽
雲貴高原 風光美如畫屏
火把點亮 山寨的夜空
歡聲笑語 醉在這片青山綠水之中

[Verse 2]
寨子裡 火塘燒得正旺
阿公 打著拍子 講著古老故事
小夥子 吹起竹笛 聲音清亮
姑娘們 手拉手 跳起歡快的舞

[Bridge]
山高水長 情意也長
這歌聲 飄向遠方

[Chorus]
哎 唱起山歌 給遠方的人聽
雲貴高原 風光美如畫屏
火把點亮 山寨的夜空
歡聲笑語 醉在這片青山綠水之中

[Outro]
山歌聲聲 飄向遠方
雲貴高原 好風光`,
  },
  C4: {
    language: 'Mandarin',
    style: 'Mandarin, Northeastern Chinese folk song, female vocal, strings and piano, gentle, lyrical, 80 BPM',
    lyrics: `[Verse 1]
月牙五更 照窗欞
黑土地上的風 也輕輕
小河淌水 嘩啦啦地流
唱一段東北民歌 訴說故鄉情

[Pre-Chorus]
大雪紛飛 覆蓋了村莊
屋裡的爐火 映紅了臉龐

[Chorus]
白山黑水 養育了咱
一曲鄉音 唱暖了冬和夏
高粱紅了 滿山遍野
這片土地 是咱永遠的家

[Verse 2]
田間地頭 傳來嗩吶聲
秧歌隊 扭得喜氣洋洋
姑娘的笑臉 比花還好看
小夥的嗓子 亮得像太陽

[Bridge]
歌聲飄過 松花江
帶著思念 去了遠方

[Chorus]
白山黑水 養育了咱
一曲鄉音 唱暖了冬和夏
高粱紅了 滿山遍野
這片土地 是咱永遠的家

[Outro]
歌聲飄過 松花江
這片土地 是咱永遠的家`,
  },
  C5: {
    language: 'Mandarin',
    style: 'Mandarin, Xinjiang folk song, male vocal, dutar and hand drum, lively, playful, 113 BPM',
    lyrics: `[Verse 1]
天山腳下 葡萄熟
手鼓一響 跳起舞
姑娘辮子 甩得歡
小夥打著 響亮的指鼓

[Pre-Chorus]
哈密瓜甜 奶茶飄香
遠方的客人 請你留下來

[Chorus]
來來來 唱一首西域歌
彈起那都塔爾 快樂多
葡萄架下 歌聲飛過戈壁
把歡笑 撒滿這片美麗土地

[Verse 2]
巴扎上 人山人海真熱鬧
地毯鮮艷 香料飄香
白鬍子老人 彈著熱瓦普
孩子們 追著風箏跑得歡

[Bridge]
月亮爬上 天山頂
篝火旁 歌聲到天明

[Chorus]
來來來 唱一首西域歌
彈起那都塔爾 快樂多
葡萄架下 歌聲飛過戈壁
把歡笑 撒滿這片美麗土地

[Outro]
手鼓響 歌聲飛
這片土地 永遠歡迎你`,
  },
  C6: {
    language: 'Mandarin',
    style: 'Mandarin, Mongolian style Chinese folk song, male vocal, morin khuur and strings, sweeping, warm, 92 BPM',
    lyrics: `[Verse 1]
藍藍的天空 白雲飄
馬頭琴聲 在草原迴盪
潔白的氈房 炊煙裊裊
雄鷹展翅 飛過山崗

[Pre-Chorus]
雪山連綿 聖潔明亮
格桑花開 遍地芬芳

[Chorus]
天蒼蒼 野茫茫
風吹草低 見牛羊
一曲長調 唱給高原聽
把祝福 獻給這片天堂

[Verse 2]
潔白的哈達 獻給遠方的客
青稞酒 斟滿了熱情
姑娘們 跳起歡快的鍋莊
漢子們 策馬奔向遠方

[Bridge]
經幡獵獵 在風中飛揚
這片高原 歲歲安康

[Chorus]
天蒼蒼 野茫茫
風吹草低 見牛羊
一曲長調 唱給高原聽
把祝福 獻給這片天堂

[Outro]
長調悠悠 飄向遠方
這片高原 永遠吉祥`,
  },
  D1: {
    language: 'Mandarin',
    style: 'Mandarin, 1940s Shanghai era pop, female vocal, jazz band and strings, nostalgic, sultry, 96 BPM',
    lyrics: `[Verse 1]
夜上海 霓虹亮
百樂門前 車馬忙
爵士樂聲 輕輕響
旗袍女子 笑語嫣然

[Pre-Chorus]
留聲機 轉著舊時光
一杯咖啡 裊裊白煙香

[Chorus]
月明星稀 夜未央
舞池之中 裙擺飛揚
多少往事 付諸笙歌裡
一曲老歌 唱醒舊夢一場

[Verse 2]
弄堂深處 油紙傘
細雨濛濛 打濕青石板
留聲機裡 周璇的歌聲
把人們 帶回那個年代

[Bridge]
時光流轉 歲月如歌
老上海的風情 永遠芬芳

[Chorus]
月明星稀 夜未央
舞池之中 裙擺飛揚
多少往事 付諸笙歌裡
一曲老歌 唱醒舊夢一場

[Outro]
夜上海 燈火依然
一曲老歌 唱醒舊夢一場`,
  },
  E1: {
    language: 'Mandarin',
    style: 'Mandarin, 1980s Taiwan and Hong Kong pop, male vocal, strings and piano and drums, romantic, nostalgic, 76 BPM',
    lyrics: `[Verse 1]
走在熟悉的街道
想起那年夏天的味道
收音機裡 熟悉的旋律
把你的名字 唱得很輕巧

[Pre-Chorus]
時光匆匆 走過多少年
那首歌 依然在耳邊

[Chorus]
如果再回到從前
我還是會 牽著你的手走過那個夏天
就算歲月改變了容顏
這份心動 永遠不會變

[Verse 2]
舊照片 泛黃的邊緣
記錄著 你當年的笑臉
老情歌 一首又一首
唱的都是 青春的諾言

[Bridge]
當旋律再次響起
彷彿你又站在我面前

[Chorus]
如果再回到從前
我還是會 牽著你的手走過那個夏天
就算歲月改變了容顏
這份心動 永遠不會變

[Outro]
老情歌 還在耳邊
這份心動 永遠不會變`,
  },
  E2: {
    language: 'Mandarin',
    style: 'Mandarin, 1980s-1990s Mainland Chinese pop, female vocal, strings and piano and drums, expansive, passionate, 88 BPM',
    lyrics: `[Verse 1]
故鄉的雲 飄在遠方
年輕的心 渴望去飛翔
背起行囊 告別了村莊
把夢想 裝進單薄的行囊

[Pre-Chorus]
外面的世界 很精彩
也藏著 說不盡的無奈

[Chorus]
走過千山萬水 看遍人間繁華
心中不變的 是那份牽掛
當熟悉的旋律 再次響起
才知道 最愛的地方 還是家

[Verse 2]
歲月的風 吹白了頭髮
老朋友 你是否別來無恙
我們曾一起 大聲唱著歌
把青春 寫進了歲月的唱片裡

[Bridge]
不管走多遠 這份情不變
讓我們 再唱一遍

[Chorus]
走過千山萬水 看遍人間繁華
心中不變的 是那份牽掛
當熟悉的旋律 再次響起
才知道 最愛的地方 還是家

[Outro]
故鄉的雲 飄在遠方
心中的歌 永遠為你唱`,
  },
  E3: {
    language: 'Mandarin',
    style: 'Mandarin, contemporary Mandarin pop song, clear female vocal, piano and strings, emotional, 80 BPM',
    lyrics: `[Verse 1]
城市的夜 燈火漫天
我站在人潮 的十字路邊
手機裡 存著你的留言
看了又看 還是紅了雙眼

[Pre-Chorus]
有些人 走著走著就散了
有些話 還沒來得及說

[Chorus]
時間不會 為誰停留
但我會記得 我們笑過的溫柔
就算結局 早已寫好
也要感謝 你曾出現在我生命中

[Verse 2]
曾經我們 無話不談
現在只剩 點讚和寒暄
或許這就是 成長的代價
學會把想念 藏在心裡面

[Bridge]
如果還能 回到那一天
我一定會 抱緊一點

[Chorus]
時間不會 為誰停留
但我會記得 我們笑過的溫柔
就算結局 早已寫好
也要感謝 你曾出現在我生命中

[Outro]
感謝你 曾出現在我生命中
願你今後 一切都安好`,
  },
  E4: {
    language: 'Mandarin',
    style: 'Mandarin, Chinese campus folk pop, male vocal, acoustic guitar, warm, storytelling, 96 BPM',
    lyrics: `[Verse 1]
操場邊的 梧桐樹
落下了 我們的青春
白色的襯衫 單車的後座
載著整個 夏天的風

[Pre-Chorus]
圖書館的窗 還亮著燈
有人在等 一個不會來的人

[Chorus]
青春是一首 寫不完的歌
唱著唱著 我們就各自散了
如果有天 你路過那條街
請替我 再看看那間教室的窗

[Verse 2]
食堂的阿姨 還記得我嗎
那個總愛 多加一勺湯的男孩
宿舍樓下 彈吉他的夜晚
如今只剩 回憶在輕輕唱

[Bridge]
時間像風 吹散了我們
卻吹不走 那年的夏天

[Chorus]
青春是一首 寫不完的歌
唱著唱著 我們就各自散了
如果有天 你路過那條街
請替我 再看看那間教室的窗

[Outro]
青春是一首 寫不完的歌
那年的夏天 永遠留在風裡`,
  },
  E5: {
    language: 'Mandarin',
    style: 'Mandarin, Chinese rock song, gritty male vocal, electric guitar and drums, rebellious, raw, 128 BPM',
    lyrics: `[Verse 1]
鬧鐘響了 天還沒亮
擠上地鐵 像沙丁魚一樣
老闆說年輕人要懂得忍讓
我把拳頭 攥得咯咯作響

[Pre-Chorus]
別告訴我 什麼是對是錯
我的青春 憑什麼你來定奪

[Chorus]
站起來 把音量開到最大
讓所有壓抑 都隨鼓點爆發
就算全世界 都叫我閉嘴
我也要用嘶吼 唱出我的回答

[Verse 2]
天台上 風吹亂了頭髮
幾個兄弟 一瓶廉價啤酒
我們談著 遙不可及的夢
笑聲卻比 夜空更響亮

[Bridge]
也許有天 我們都會變老
但這份熱血 永遠不會熄滅

[Chorus]
站起來 把音量開到最大
讓所有壓抑 都隨鼓點爆發
就算全世界 都叫我閉嘴
我也要用嘶吼 唱出我的回答

[Outro]
把音量開到最大
這就是我的回答`,
  },
  E6: {
    language: 'Mandarin',
    style: 'Mandarin, Chinese conscious hip hop, male vocal, drum machine and synth, raw, reflective, 92 BPM',
    lyrics: `[Verse 1]
凌晨兩點 我還在寫詞
窗外霓虹 照著失眠的城市
每個人 都在追著自己的夢
我也一樣 不想活得平庸

[Pre-Chorus]
有人說 別做白日夢了
我說 別急 先看看我怎麼做的

[Chorus]
這就是我的生活 我的節拍
一步一個腳印 從來不靠誰安排
就算前路 荊棘遍地都是阻礙
拿起麥克風 我依然唱得痛快

[Verse 2]
走過彎路 也曾迷失方向
跌倒爬起 才懂得堅強
媽媽告訴我 要做個正直的人
這句話 我一直記在心中央

[Bridge]
Keep it real 別忘了初心
這條路 我會一直走下去

[Chorus]
這就是我的生活 我的節拍
一步一個腳印 從來不靠誰安排
就算前路 荊棘遍地都是阻礙
拿起麥克風 我依然唱得痛快

[Outro]
這就是我的節拍
我會一直唱下去`,
  },
  E7: {
    language: 'Mandarin',
    style: 'Mandarin, Mandarin R&B soul, female vocal, electric piano and bass, smooth, soulful, 82 BPM',
    lyrics: `[Verse 1]
凌晨的街 只剩路燈亮
一杯紅酒 陪我坐到深夜
你的聲音 還在耳邊迴盪
像爵士樂 慵懶又感傷

[Pre-Chorus]
愛是迷霧 還是月光
我分不清 也不想遺忘

[Chorus]
就讓我 沉醉在這夜里
用一首歌 把心事都唱給你
時光慢一點 別走得太急
讓我再 多看你一眼 這份溫柔裡

[Verse 2]
舊唱片 轉了又轉
唱著我們 曾經的浪漫
燭光搖曳 映著你的臉龐
這瞬間 值得珍藏到永遠

[Bridge]
Baby 別說再見
讓旋律 把我們留在今夜

[Chorus]
就讓我 沉醉在這夜里
用一首歌 把心事都唱給你
時光慢一點 別走得太急
讓我再 多看你一眼 這份溫柔裡

[Outro]
就讓我 沉醉在這夜里
把心事 都唱給你`,
  },
  E8: {
    language: 'Mandarin',
    style: 'Mandarin, Chinese disco dance pop, female vocal, synth and drum machine, danceable, energetic, 118 BPM',
    lyrics: `[Verse 1]
迪斯科球 轉呀轉
霓虹燈下 舞步正飛旋
喇叭褲 亮片衫
今晚的我們 就是全場焦點

[Pre-Chorus]
音樂響起來 心跳加速節拍
別再站著發呆 快跟上來

[Chorus]
一起嗨 一起搖擺
把所有的煩惱 都拋到九霄雲外
燈光閃爍 音樂不停歇
今晚不回家 跳到天亮也不倦

[Verse 2]
舞池中央 你最耀眼
甩一甩頭髮 微笑多迷人
舉起雙手 跟著節奏搖擺
這一刻 世界都為我們喝彩

[Bridge]
Turn it up 再大聲一點
讓快樂 掀翻整個夜晚

[Chorus]
一起嗨 一起搖擺
把所有的煩惱 都拋到九霄雲外
燈光閃爍 音樂不停歇
今晚不回家 跳到天亮也不倦

[Outro]
一起嗨 一起搖擺
今晚的快樂 不停歇`,
  },
  E9: {
    language: 'Mandarin',
    style: 'Mandarin, Chinese children song, child vocal, piano and strings, bright, playful, 108 BPM',
    lyrics: `[Verse 1]
太陽公公 笑呵呵
照著小朋友 去上學
背上小書包 手拉手
一路上 唱著快樂的歌

[Pre-Chorus]
小鳥在樹上 嘰嘰喳喳
好像對我們 說著悄悄話

[Chorus]
啦啦啦 我們是陽光好娃娃
愛學習 愛勞動 最聽老師的話
團結友愛 天天向上
快快樂樂 健康長大

[Verse 2]
小花園裡 蝴蝶飛呀飛
紅蘋果 掛滿了枝頭
小夥伴們 一起做遊戲
歡聲笑語 飄滿了校園

[Bridge]
小小少年 志氣高
長大要為祖國 做貢獻

[Chorus]
啦啦啦 我們是陽光好娃娃
愛學習 愛勞動 最聽老師的話
團結友愛 天天向上
快快樂樂 健康長大

[Outro]
啦啦啦 陽光好娃娃
天天向上 快樂長大`,
  },
  E10: {
    language: 'Mandarin',
    style: 'Mandarin, Chinese choral song, choir vocals, brass and strings and drums, heroic, sweeping, 96 BPM',
    lyrics: `[Verse 1]
山高水長 天闊地廣
我們來自 四面八方
同唱一首 心中的歌
把理想 播撒在祖國大地上

[Pre-Chorus]
風雨兼程 歲月如歌
百年征程 初心不忘

[Chorus]
起來吧 放聲歌唱
我們的歌聲 在山河間迴盪
萬眾一心 手挽著手
向著光明 奔向遠方

[Verse 2]
每一座城市 每一片村莊
都閃耀著 奮鬥的光芒
年輕的我們 肩負時代期望
用汗水 書寫最美的華章

[Bridge]
聽那號角 再次吹響
我們出發 在路上

[Chorus]
起來吧 放聲歌唱
我們的歌聲 在山河間迴盪
萬眾一心 手挽著手
向著光明 奔向遠方

[Outro]
放聲歌唱 奔向遠方
我們的歌聲 永遠在迴盪`,
  },
};

const out = packs.map((pack, index) => {
  const def = DEFS[pack.id];
  if (!def) throw new Error(`missing prompt definition for ${pack.id}`);
  return {
    id: pack.id,
    pack_id: pack.id,
    category: pack.name,
    pack_name: pack.name,
    language: def.language,
    duration_seconds: DURATION,
    seed: 2026121701 + index,
    style: def.style,
    lyrics: def.lyrics,
  };
});
if (out.length !== packs.length) throw new Error(`expected ${packs.length} prompts, got ${out.length}`);
writeFileSync(OUT_FILE, JSON.stringify(out, null, 2));
console.log('wrote', OUT_FILE, out.length, 'prompts; ids', out.map((p) => p.id).join(','));
