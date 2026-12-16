//! Reference requests for the writing assistant.
//!
//! The official YuE2 demo cases - the style prompts and lyrics MAP published
//! with the model, including the covers - are carried inside the binary, the
//! same files the request form offers as examples. For a brief, the closest
//! ones by shared words are put in front of the text model, so it writes in
//! the shape YuE2 was shown rather than guessing from an abstract description.
//!
//! Two things are matched, not one. Shared words find requests about the same
//! genre; the script the brief is typed in finds requests sung in the same
//! language. And a Chinese genre word is read as the English tag this library
//! writes it as, because a brief typed in Chinese shares no word at all with a
//! style line written in English.

use include_dir::{include_dir, Dir};
use serde_json::Value;

static EXAMPLES: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../../app/examples");

/// Two references keep the prompt within what a small local model reads
/// carefully; each is a style and the opening of its lyrics. The excerpt is
/// short on purpose: a hosted model waits longer on every added paragraph
/// before it writes a character, and eight lines already show the shape.
const MAX_REFERENCES: usize = 2;
const LYRICS_EXCERPT_CHARS: usize = 320;

#[derive(Debug, Clone)]
pub struct Reference {
    pub title: String,
    pub style: String,
    pub lyrics: String,
    /// The language its lyrics are sung in, as far as the file says.
    script: Script,
}

/// Which script a text is written in. A style line is English whatever the
/// song is sung in, so a reference takes its script from its lyrics first.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Script {
    Han,
    Latin,
    Other,
}

fn is_han(character: char) -> bool {
    matches!(character as u32, 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xF900..=0xFAFF)
}

fn script_of(text: &str) -> Script {
    let mut han = 0usize;
    let mut latin = 0usize;
    for character in text.chars() {
        if is_han(character) {
            han += 1;
        } else if character.is_ascii_alphabetic() {
            latin += 1;
        }
    }
    match (han, latin) {
        (0, 0) => Script::Other,
        (0, _) => Script::Latin,
        (_, _) if han >= latin => Script::Han,
        _ => Script::Latin,
    }
}

/// Whether a style line already names the language its lyrics are sung in.
/// "Chinese pop" or "Chinese Epic Rock" is what the song sounds like, not a
/// language; only a language name counts as one.
fn names_sung_language(style: &str) -> bool {
    let lower = style.to_lowercase();
    ["mandarin", "cantonese", "taiwanese", "hokkien"].iter().any(|name| lower.contains(name))
}

/// Only a request that follows the writing contract is a shape anchor: its
/// style names the sung language, and no singer cue has been written into the
/// sheet. Raw requests missing either stay in the library but are not shown
/// to the model as examples.
fn golden_reference(reference: &Reference) -> bool {
    let cues = ["[male vocals]", "[female vocals]", "[male vocal]", "[female vocal]"];
    let style = reference.style.to_lowercase();
    let lyrics = reference.lyrics.to_lowercase();
    names_sung_language(&reference.style)
        && !cues.iter().any(|cue| style.contains(cue) || lyrics.contains(cue))
}

fn examples() -> Vec<Reference> {
    EXAMPLES
        .files()
        .filter(|file| file.path().extension().is_some_and(|extension| extension == "json"))
        .filter_map(|file| serde_json::from_slice::<Value>(file.contents()).ok())
        .filter_map(|value| {
            let style = value.get("style")?.as_str()?.trim().to_owned();
            let lyrics = value.get("lyrics").and_then(Value::as_str).unwrap_or_default().trim().to_owned();
            let script = if lyrics.chars().any(is_han) || style.chars().any(is_han) { Script::Han } else { Script::Latin };
            // Covers carry a transcribed melody instead of a written song;
            // their lyrics are real, their style prompts are useful references.
            if style.is_empty() {
                return None;
            }
            Some(Reference {
                title: value.get("title").and_then(Value::as_str).unwrap_or_default().to_owned(),
                style,
                lyrics,
                script,
            })
        })
        .collect()
}

/// Words every style has, which say nothing about the genre.
const FILLER: &[&str] = &["with", "and", "the", "for", "from", "into", "that", "this", "song", "music", "style", "like", "about"];

/// Characters that carry no genre on their own. A Chinese word is matched as
/// adjacent pairs, so dropping these keeps 国风, 古筝, 戏腔 and 女声 while
/// keeping 一首, 歌曲 and 写一 out of the match.
const HAN_FILLER: &[char] = &[
    '一', '的', '了', '和', '与', '请', '帮', '我', '要', '个', '这', '那', '是', '在', '有', '无', '给', '做', '把', '用',
    '再', '些', '点', '写', '首', '歌', '曲', '唱', '还', '就', '都', '也', '很', '太', '吧', '啊', '吗', '两', '几',
];

/// What a Chinese brief calls a genre, and what this library calls it. The
/// brief and the reference are written in different languages by design: the
/// user types 国风, the style line says "Chinese Epic Rock, Shaanxi Opera,
/// National Trend". Without this a Chinese brief matches no Chinese request at
/// all, however many the library holds.
const CJK_TAGS: &[(&[&str], &[&str])] = &[
    (&["国风", "古风", "国潮", "中国风"], &["chinese", "guofeng", "national trend", "folk", "opera"]),
    (&["戏腔", "戏曲", "京剧", "秦腔", "昆曲", "戏歌"], &["opera", "shaanxi", "peking", "drama"]),
    (&["五声", "民族调式", "宫调"], &["pentatonic"]),
    (&["民乐", "民族", "民谣", "民歌"], &["folk", "traditional"]),
    (&["古筝"], &["guzheng"]),
    (&["琵琶"], &["pipa"]),
    (&["二胡"], &["erhu"]),
    (&["笛子", "竹笛", "长笛"], &["dizi", "flute"]),
    (&["唢呐"], &["suona"]),
    (&["古琴"], &["guqin"]),
    (&["情歌"], &["ballad", "romantic"]),
    (&["流行"], &["pop"]),
    (&["摇滚"], &["rock"]),
    (&["金属"], &["metal"]),
    (&["说唱", "嘻哈"], &["rap", "hip hop"]),
    (&["爵士"], &["jazz"]),
    (&["电子"], &["electronic", "electropop", "synth"]),
    (&["迪斯科"], &["disco"]),
    (&["史诗"], &["epic"]),
    (&["男声"], &["male"]),
    (&["女声"], &["female"]),
    (&["合唱"], &["choir", "harmonized"]),
    (&["欢快", "轻快"], &["upbeat", "energetic"]),
    (&["抒情", "慢歌"], &["ballad", "slow"]),
    (&["粤语", "广东话"], &["cantonese"]),
    (&["国语", "普通话", "中文", "华语"], &["mandarin", "chinese", "mandopop"]),
];

/// The words a text is matched by: Latin words longer than two characters,
/// then adjacent pairs of Chinese characters. Three characters is a word in
/// English; one or two is already a word in Chinese, so the threshold that
/// makes the English side quiet would erase the Chinese side.
fn words(text: &str) -> Vec<String> {
    let lower = text.to_lowercase();
    let mut tokens: Vec<String> = lower
        .split(|character: char| !character.is_alphanumeric() && character != '&' && character != '-')
        .filter(|word| word.chars().count() > 2 && !FILLER.contains(word))
        .map(str::to_owned)
        .collect();
    let characters: Vec<char> = lower.chars().collect();
    for pair in characters.windows(2) {
        let (first, second) = (pair[0], pair[1]);
        if is_han(first) && is_han(second) && !HAN_FILLER.contains(&first) && !HAN_FILLER.contains(&second) {
            tokens.push(pair.iter().collect());
        }
    }
    tokens
}

/// The same bridge for a brief written in English. "Mandarin" alone matches
/// every Chinese request at the same score, because every one of them now
/// names its language; the genre word is what tells them apart.
const LATIN_TAGS: &[(&[&str], &[&str])] = &[
    (&["guofeng", "gufeng", "guoyue", "zhongguofeng"], &["chinese", "national trend", "opera", "traditional folk"]),
    (&["mandopop", "mandarin pop"], &["mandarin", "chinese", "pop"]),
    (&["cantopop", "cantonese pop"], &["cantonese"]),
    (&["xiqu", "peking opera", "shaanxi opera"], &["opera", "shaanxi"]),
];

/// A brief's words plus the English tags its genre words stand for.
fn brief_terms(brief: &str) -> Vec<String> {
    let mut tokens = words(brief);
    let lower = brief.to_lowercase();
    for (names, tags) in CJK_TAGS {
        if !names.iter().any(|name| lower.contains(name)) {
            continue;
        }
        for tag in *tags {
            if !tokens.iter().any(|token| token == tag) {
                tokens.push((*tag).to_owned());
            }
        }
    }
    for (names, tags) in LATIN_TAGS {
        if !names.iter().any(|name| lower.contains(name)) {
            continue;
        }
        for tag in *tags {
            if !tokens.iter().any(|token| token == tag) {
                tokens.push((*tag).to_owned());
            }
        }
    }
    tokens
}

fn score(reference: &Reference, brief_words: &[String]) -> usize {
    let haystack = words(&format!("{} {}", reference.title, reference.style));
    brief_words.iter().filter(|word| haystack.contains(word)).map(|word| word.chars().count()).sum()
}

/// A brief that names a language the library cannot answer in is answered
/// with nothing: Cantonese lyrics are not a shape for a Mandarin song, and the
/// library holds no Cantonese case to show instead.
fn asks_for_cantonese(brief: &str) -> bool {
    let lower = brief.to_lowercase();
    ["cantonese", "粤语", "广东话", "香港话"].iter().any(|name| lower.contains(name))
}

/// Which requests may shape an answer to this brief. A Chinese brief keeps
/// only Chinese requests that follow the contract; a Latin brief never takes
/// a Chinese request, whatever it scores.
fn eligible(reference: &Reference, wanted: Script, cantonese: bool) -> bool {
    if cantonese {
        let style = reference.style.to_lowercase();
        return golden_reference(reference) && (style.contains("cantonese") || style.contains("粤语"));
    }
    if wanted == Script::Han {
        return reference.script == Script::Han && golden_reference(reference);
    }
    reference.script != Script::Han
}

fn references_from(pool: Vec<Reference>, brief: &str) -> Vec<Reference> {
    let brief_words = brief_terms(brief);
    if brief_words.is_empty() {
        return Vec::new();
    }
    let wanted = script_of(brief);
    let cantonese = asks_for_cantonese(brief);
    let mut scored: Vec<(usize, Reference)> = pool
        .into_iter()
        .filter(|reference| eligible(reference, wanted, cantonese))
        .map(|reference| (score(&reference, &brief_words), reference))
        .filter(|(score, _)| *score > 0)
        .collect();
    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.title.cmp(&b.1.title)));
    scored
        .into_iter()
        .take(MAX_REFERENCES)
        .map(|(_, mut reference)| {
            if reference.lyrics.chars().count() > LYRICS_EXCERPT_CHARS {
                reference.lyrics = reference.lyrics.chars().take(LYRICS_EXCERPT_CHARS).collect::<String>() + "\n...";
            }
            reference
        })
        .collect()
}

/// The closest official requests to a brief, most similar first. An empty
/// result is normal: the contract alone still describes the shape.
pub fn references(brief: &str) -> Vec<Reference> {
    references_from(examples(), brief)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_official_examples_are_carried_whole() {
        let all = examples();
        assert!(all.len() >= 100, "only {} examples are embedded", all.len());
        assert!(all.iter().all(|reference| !reference.style.is_empty()));
    }

    #[test]
    fn a_brief_finds_requests_of_its_own_genre() {
        let found = references("heavy metal cover with screamed vocals");
        assert!(!found.is_empty());
        assert!(found.len() <= MAX_REFERENCES);
        assert!(found[0].style.to_lowercase().contains("metal"), "{}", found[0].style);
    }

    #[test]
    fn filler_words_do_not_match() {
        let reference = Reference {
            title: "x".into(),
            style: "pop with piano and the strings".into(),
            lyrics: String::new(),
            script: Script::Latin,
        };
        assert_eq!(score(&reference, &words("rock with the band and drums")), 0);
    }

    #[test]
    fn a_brief_with_no_shared_words_finds_nothing_rather_than_noise() {
        assert!(references("zzqx").is_empty());
        assert!(references("").is_empty());
    }

    #[test]
    fn a_chinese_brief_finds_chinese_requests() {
        for brief in ["写一首国风歌曲，女声，古筝", "古风 江湖 琵琶", "国语 流行 情歌"] {
            let found = references(brief);
            assert!(!found.is_empty(), "{brief} found nothing");
            assert!(
                found.iter().all(|reference| reference.script == Script::Han),
                "{brief} matched a reference that is not a Chinese song: {}",
                found[0].style
            );
        }
    }

    #[test]
    fn a_chinese_genre_word_reaches_the_english_tag_it_stands_for() {
        let found = references("写一首国风歌曲，女声，古筝");
        assert!(!found.is_empty());
        let style = found[0].style.to_lowercase();
        assert!(
            style.contains("chinese") || style.contains("shaanxi") || style.contains("opera"),
            "国风 did not reach the request that is Chinese opera rock: {}",
            found[0].style
        );
    }

    #[test]
    fn a_chinese_reference_names_its_language_first() {
        let found = references("写一首国风歌曲");
        assert!(found[0].style.starts_with("Mandarin, "), "{}", found[0].style);
    }

    #[test]
    fn a_chinese_brief_is_not_answered_with_a_western_request() {
        let found = references("写一首国风歌曲，女声，古筝");
        assert!(!found.iter().any(|reference| reference.script != Script::Han), "leaked: {}", found[0].style);
    }

    #[test]
    fn a_latin_brief_never_adds_a_chinese_reference() {
        let found = references("heavy metal cover with screamed vocals");
        assert!(!found.iter().any(|reference| reference.script == Script::Han), "{}", found[0].style);
    }

    #[test]
    fn a_two_character_chinese_word_is_not_dropped() {
        assert!(words("国风").contains(&"国风".to_owned()));
        assert!(words("古筝").contains(&"古筝".to_owned()));
        assert!(words("戏腔").contains(&"戏腔".to_owned()));
        // and the words that describe the request rather than the genre are
        assert!(!words("写一首歌曲").iter().any(|word| word == "一首" || word == "歌曲"));
    }

    #[test]
    fn a_chinese_brief_only_uses_language_named_references_without_stage_cues() {
        for brief in ["写一首国风歌曲，女声，古筝", "一段戏腔，秦腔怒音", "国语流行情歌"] {
            let found = references(brief);
            assert!(!found.is_empty(), "{brief} found nothing");
            for reference in found {
                assert!(names_sung_language(&reference.style), "{brief}: {}", reference.style);
                assert!(golden_reference(&reference), "{brief}: {}", reference.style);
                assert!(!reference.style.contains("[Male Vocals]"), "{brief}: {}", reference.style);
                assert!(!reference.lyrics.contains("[Male Vocals]"), "{brief}: {}", reference.style);
            }
        }
    }

    #[test]
    fn an_english_brief_does_not_gain_chinese_references_from_the_new_examples() {
        for brief in ["guofeng pop with guzheng and suona", "mandarin pop ballad with pipa"] {
            let found = references(brief);
            assert!(
                found.iter().all(|reference| reference.script != Script::Han),
                "{brief} leaked a Chinese reference: {:?}",
                found.iter().map(|reference| &reference.title).collect::<Vec<_>>()
            );
        }
    }

    #[test]
    fn dropping_the_language_tag_drops_the_new_chinese_example() {
        let pool = examples();
        let original = pool.iter().find(|reference| reference.title == "山水写信").expect("new example missing").clone();
        let brief = "写一首国风歌曲，古筝";
        assert!(
            references_from(vec![original.clone()], brief).iter().any(|reference| reference.title == "山水写信"),
            "the tagged example was not matched"
        );
        let mut untagged = original;
        untagged.style = untagged.style.strip_prefix("Mandarin, ").expect("language is first").to_owned();
        assert!(
            references_from(vec![untagged], brief).is_empty(),
            "the untagged example was still matched by a Chinese brief"
        );
    }

    #[test]
    fn cross_genre_chinese_examples_answer_their_briefs() {
        let rnb = references("写一首粤语R&B");
        assert!(!rnb.is_empty(), "cantonese r&b example missing");
        assert!(rnb[0].style.to_lowercase().contains("cantonese") && rnb[0].style.to_lowercase().contains("r&b"), "{}", rnb[0].style);
        let rock = references("写一首粤语摇滚");
        assert!(!rock.is_empty(), "cantonese rock example missing");
        assert!(rock[0].style.to_lowercase().contains("rock"), "{}", rock[0].style);
        let jazz = references("写一首粤语爵士");
        assert!(!jazz.is_empty(), "cantonese jazz example missing");
        assert!(jazz[0].style.to_lowercase().contains("jazz"), "{}", jazz[0].style);
        let opera = references("写一段戏腔流行");
        assert!(!opera.is_empty(), "opera-pop example missing");
        assert!(opera.iter().any(|reference| reference.style.to_lowercase().contains("opera-pop")), "{:?}", opera.iter().map(|r| &r.style).collect::<Vec<_>>());
    }

    #[test]
    fn a_cantonese_brief_finds_cantonese_examples() {
        let found = references("写一首粤语歌");
        assert!(!found.is_empty(), "the new Cantonese examples were not found");
        assert!(
            found.iter().all(|reference| reference.style.to_lowercase().contains("cantonese")),
            "a non-Cantonese reference was matched"
        );
    }
}

