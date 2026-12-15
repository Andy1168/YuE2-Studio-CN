//! The writing assistant: style prompts, lyrics and score edits for YuE2.
//!
//! YuE2's own language model writes a score and audio codes, not words. MAP's
//! model card leaves the text to a separate model: an agent writes the style
//! and lyrics, finds the words for a cover, and edits the ABC score in
//! response to musical feedback. This module is that agent's contract.
//!
//! Two providers, both optional, because the manual form is the primary way in:
//!
//! * a local OpenAI-compatible server (llama.cpp, LM Studio, Ollama), or a
//!   GGUF the studio runs itself;
//! * OpenRouter, chosen from the live catalogue.

use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The extras every whole-song draft carries.
const EXTRA: &str = "title: a short song title, two to five words, no quotation marks, in the language of the lyrics. cover_prompt: one sentence describing a cover image for this track - a scene, not a poster; no text, no lettering, no logos. duration_seconds: how long this song, as written, runs when sung at its tempo, in seconds, between 30 and 360.";

const VALIDATION: &str = "Before answering, check your own draft: every explicit user constraint kept, vocal gender not contradicted, every section opened by an English tag in square brackets on a line of its own, the vocal language named in the style, and no sentence copied from a reference. Fix what fails, then answer.";

/// How YuE2 reads a style prompt, from its checkpoint and the official demo
/// requests: the text reaches the model verbatim under a `[Tags]` header.
const STYLE_CONTRACT: &str = r#"style: the style prompt YuE2 reads verbatim under its [Tags] header. Write it in English as comma-separated descriptors, 12-50 words, in this order, as the model's authors write it: the language the vocals are sung in first ("English", "Mandarin", "Russian"); genre and subgenre; the lead vocal (gender, timbre, delivery) or "instrumental"; the key instruments and textures; the mood and melodic character; the tempo as "<n> BPM" last. Example: "English, warm piano pop, expressive female voice, acoustic piano, rounded bass and light drums, lyrical memorable melody, unhurried phrasing, 88 BPM". For a song sung in Mandarin the same order gives: "Mandarin, guofeng national trend ballad, clear expressive female vocal, guzheng glissando, dizi and erhu, Chinese pentatonic melody, soft tanggu percussion, poetic mountain-water mood, unhurried phrasing, 76 BPM". Be concrete and musical - instruments and textures, not adjectives about quality. The request has no tempo, key, negative-prompt or instruction field, so everything about the sound lives in these descriptors: never write instructions to the model ("make it...", "the song should...") or anything that is not a descriptor. Keep every explicit user constraint: a required vocal gender, instrument, tempo or exclusion is never reversed. Never put lyric lines, a song title or section instructions in the style."#;

/// The lyric rules. YuE2 sings the words it is given and plans the song's
/// length around them, so structure and density decide the result.
const LYRICS_RULES: &str = r#"lyrics: the words YuE2 sings, and nothing else, organised into sections. Every section starts with its tag in square brackets, in English, on a line of its own, and its lines follow below it, with a blank line between sections. The tags are [Intro], [Verse 1], [Verse 2], [Pre-Chorus], [Chorus], [Bridge], [Instrumental Break] and [Outro]; never write a section name in words or in brackets of another kind, and never in the language of the song. The shape looks like this:
[Verse 1]
first line of the verse
second line of the verse

[Chorus]
first line of the chorus
second line of the chorus
Size the song to its intended length: about 2 to 3 sung words per second, a verse of 4-8 lines, a chorus repeated where a real song repeats it. Keep neighbouring lines close in syllable count so none is sung rushed. The lyrics carry no implementation notes: stage directions, singer cues, instruments, tempo and pronunciation marks all stay out - the model sings whatever text it is given. Write the sung lines in the language the user wrote their request in: a Russian idea gets Russian lines, a Japanese one Japanese; the tags and the style stay English, and the style names that language first."#;

/// How a recognised recording becomes a lyric sheet: the words stay the
/// singer's, only the layout is the assistant's.
const TRANSCRIPT_RULES: &str = r#"The transcript comes from speech recognition run on the vocals of a finished recording: one line per sung phrase, each after its start time, with the recogniser's mistakes. Write the lyric sheet of that recording exactly as it is sung. Keep the singer's words, in their order, their language and their alphabet - Cyrillic stays Cyrillic, never transliterate; correct a word only where the recognition is plainly wrong and the right word is certain from the line; never invent, rewrite, translate or complete lines, and drop fragments the recogniser picked up in instrumental passages. Leave the times out. Organise the lines into sections: a block of lines that returns is the [Chorus], written out every time it is sung; the blocks between choruses are verses numbered in order ([Verse 1], [Verse 2], [Verse 3]); a block sung once that is neither is the [Bridge]; a block that leads into the chorus every time is the [Pre-Chorus]; lines before the first verse are the [Intro] and after the last chorus the [Outro]. Every section starts with its tag in square brackets, in English, on a line of its own, its lines follow below it, and a blank line separates sections. Use no other tags and no section names in words."#;


const DICTION_RULE: &str = r#"
Diction: the model sings the letters it is given and there is no pronunciation channel. Write every word in its ordinary spelling - in Russian write ё as ё, never е - and choose words whose stress falls naturally on the long notes of the line."#;

const DUET_RULE: &str = r#"
Two voices: describe both singers in the style ("male and female duet, warm baritone and airy soprano"). YuE2 has no singer tags, so do not write singer cues into the lyrics; let the sections themselves - a verse each, a shared chorus - carry the exchange."#;

/// A Mandarin song keeps the engine's English tag vocabulary while everything
/// the person reads stays Chinese: the style opens with the vocal language the
/// engine plans for, so "Mandarin" is never left to the model to infer.
///
/// The tags after the language are where a Chinese song is won or lost. The
/// engine was trained mostly on Western material, so a style that names only
/// the vocal language comes back as a Western arrangement with Chinese words
/// over it; the instrument names alone do not carry the mode, the technique or
/// the genre.
const MANDARIN_RULE: &str = r#"
Mandarin: when the song is sung in Mandarin Chinese, the style opens with "Mandarin" and names Chinese instruments the way the engine's tags spell them (guzheng, erhu, dizi, pipa, suona, guqin); the sung lines stay in Chinese characters with no pinyin and no translation, and the section tags stay English.
A Chinese song is not a Western arrangement with Chinese words over it, so spend the style's descriptors on what makes it Chinese. Give the melody its pentatonic character ("pentatonic melodic character", "Chinese pentatonic scale") instead of leaving the mode to a Western scale. Name the technique where it carries the sound ("guzheng glissando", "pipa tremolo", "erhu vibrato slides", "dizi flutter tongue"), and keep the percussion Chinese where the song has percussion ("Chinese percussion", "tanggu drum", "luo gong"). For a national-trend or opera-flavoured song the genre words are "guofeng", "Chinese folk ballad", "Chinese opera" or "national trend", the delivery is "opera-style vocal delivery" or "shaqiang vocal", and the chorus is often "suona-driven". Say a Chinese mood as an image the arrangement can carry, never as a Chinese idiom the engine has no tag for: "poetic imagery", "mountain-water calm", "elegant restraint"."#;

/// How a Chinese lyric line is built. The engine sings one character to a
/// syllable and plans the melody over the text, so the line lengths and the
/// rhyme class decide whether the tune fits the words at all.
const MANDARIN_LYRICS_RULE: &str = r#"
Chinese lines: one character is one sung syllable, so a line of 7 to 12 characters is a breath, not a crowd - keep neighbouring lines within about two characters of each other, and let a chorus line carry its hook in 5 to 8. Rhyme the last character of each line and hold one rhyme class through a section: 一七辙 (i, ü), 二萧辙 (ao, iao) and 人辰辙 (en, in, un, ün) carry most Chinese choruses. Let the tones shape the tune: alternate 平 and 仄 between neighbouring lines in a verse, and keep the same pattern where a chorus repeats, so the words keep the melody they were written for. Read a character with several readings as the one the line means (了 le or liǎo, 着 zhe or zhuó, 得 de or dé, 长 cháng or zhǎng). Particles such as 了, 着, 的 and 得 fall on short notes, never on the long ones. Write no pinyin and no tone marks, and never repeat a character to stretch a note."#;

/// Cantonese is written in Traditional characters and sung with its own words;
/// Mandarin written out in Traditional characters is not a Cantonese lyric.
const CANTONESE_RULE: &str = r#"
Cantonese: when the song is sung in Cantonese, the style names "Cantonese" as its language, keeps the Chinese instrument and technique tags above where they fit, and the sung lines are written in Traditional Chinese characters, in the Cantonese that is actually sung - Cantonese function words and word order, one rhyme held through a section - not Mandarin with a few Cantonese words mixed in."#;

/// A style the user already wrote is the song's own sound, not a draft. Without
/// this, a small model asked to refine a Chinese style answers with the Western
/// arrangement it saw most of, trading the named instruments for equivalents.
const KEEP_WRITTEN_STYLE_RULE: &str = r#"
Keep my style as written: the style the user already wrote decides the sound of this song. Keep its language name first, its Chinese instruments and playing techniques, its genre words and its tempo; add or reorder descriptors only to reach the order and length the style contract asks for. Never swap a Chinese element for a Western equivalent (guzheng for piano, suona for brass, pentatonic for a major scale, guofeng for pop), and never drop "Mandarin" or "Cantonese" from a Chinese song. Write every descriptor in English as the engine's tags spell it: a Chinese word inside the style is not a tag the engine reads, so write 古筝 as guzheng, 戏腔 as opera-style vocal delivery and 五声音阶 as pentatonic."#;

/// Style words that mean a Chinese song even when the request is typed in Latin
/// letters and the studio's UI language is not Chinese.
const CHINESE_STYLE_WORDS: &[&str] = &[
    "mandarin", "cantonese", "guofeng", "national trend", "cantopop", "mandopop",
    "guzheng", "erhu", "dizi", "pipa", "suona", "guqin", "tanggu", "shaqiang",
    "opera-style", "pentatonic", "chinese folk", "chinese opera", "chinese pop",
    "chinese percussion", "chinese pentatonic",
];

/// A small model reads the Mandarin example in the style contract as a template
/// to copy. When the person named another vocal language, say the example shows
/// descriptor order only, or the style and the lyrics end up in two languages.
const CHOSEN_LANGUAGE_RULE: &str = r#"
The vocal language the request names wins: name exactly that language first in the style. The Mandarin example in the style contract shows the order of descriptors, not a language to copy, so do not open the style with "Mandarin" when another language was asked for."#;

/// The score YuE2 writes and reads back: ABC notation in the layout of its
/// planning stage and of SheetSage2's transcriptions.
const SCORE_CONTRACT: &str = r#"abc: the complete revised ABC score in YuE2's native dialect. Keep the source's header exactly - X:1, T:, M:, L: (keep the exported unit length), Q:1/4=<bpm>, the declarations V: Vocal and V: Ins, K: - and its layout: sections opened by comment lines ("% verse", "% chorus", "% bridge", "% interlude"), each group of one to four bars written as a "V: Vocal" block followed by a "V: Ins" block. Both voices are single melody lines; Ins is an instrumental theme or solo, never a chord staff. Harmony is written as quoted chord symbols in the Vocal voice before the note or rest they start on, including while the voice rests ("Am7"z16). Native chord qualities only: major (no suffix), m, dim, aug, 7, maj7, m7, dim7, m7b5, sus4, sus2, 6, m6, 7sus4, m(maj7), with optional slash bass (F#m7/C#); anything else (maj9, 13, alt) is not native. Durations are multiples of L from 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48 only; any other length is tied (C8-C2), a tie joins equal pitches, a rest is never tied, and a chord change inside a held note splits it with a tie ("C"E16-"Am7"E16). Every bar adds up to the metre (with L:1/32 a 4/4 bar is 32 units, 3/4 is 24); Z, Z2, Z3 are whole resting bars counted by measures, never used across a chord or key change. Accidentals last to the barline and carry across octaves by letter (after ^F, a later f in the bar is sharp too). No tuplets, grace notes, chords of stacked notes, repeat signs, slurs, decorations or w: lyric lines. A metre or key change starts a new group with matching M: or K: in both voices. Chord symbols belong to a full-mode score only: keep them if the score has them, and do not add them to a melody-only score unless asked. Make exactly the change the request asks for - reharmonise, transpose, change the tempo, lengthen or shorten a section, write a solo - and keep every other bar of both voices note for note: same pitches, onsets and durations. When the melody changes, keep the syllable count of the lyric lines it carries. A tempo change is a new Q: and the same BPM in the style."#;

/// The topics `writing_guide` answers, each with what it covers.
pub const GUIDE_TOPICS: &[(&str, &str)] = &[
    ("song", "writing a whole song for song_create: style, lyrics, title, cover prompt"),
    ("style", "the style sentence YuE2 reads, for a new song and for a dataset song from what MOSS heard"),
    ("lyrics", "lyrics: sections, density, diction, duets"),
    ("score", "editing an ABC score in YuE2's dialect"),
    ("transcript", "turning recognised words into a lyric sheet"),
    ("sections", "marking the sections of a published lyric sheet without changing a word"),
    ("chinese", "the extra rules for a Mandarin or Cantonese song: instruments, pentatonic mode, rhyme classes, diction and keeping a written style"),
];

/// The rules the studio's own assistant is prompted with, as a guide for an
/// agent connected over MCP: the same text, so an agent writes the way the
/// model expects.
pub fn writing_guide(topic: &str) -> Option<String> {
    Some(match topic {
        "song" => format!("{STYLE_CONTRACT}\n\n{LYRICS_RULES}{DICTION_RULE}{DUET_RULE}\n\n{EXTRA}\n\n{VALIDATION}"),
        "style" => format!("For a new song:\n{STYLE_CONTRACT}\n\nFor a dataset song, from what MOSS heard (its heard note: genre, caption, bpm):\n{}", crate::listen::YUE2_SYSTEM_PROMPT),
        "lyrics" => format!("{LYRICS_RULES}{DICTION_RULE}{DUET_RULE}"),
        "chinese" => format!("Read this together with the song and lyrics guides, and only for a song sung in Mandarin or Cantonese:{MANDARIN_RULE}{MANDARIN_LYRICS_RULE}{CANTONESE_RULE}{KEEP_WRITTEN_STYLE_RULE}"),
        "score" => SCORE_CONTRACT.to_string(),
        "transcript" => TRANSCRIPT_RULES.to_string(),
        "sections" => SHEET_SECTIONS_PROMPT.to_string(),
        _ => return None,
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AssistTarget {
    /// Write the lyrics and the style together.
    All,
    /// Rewrite only the lyrics, coherent with the current style.
    Lyrics,
    /// Rewrite only the style, coherent with the current lyrics.
    Style,
    /// Edit the ABC score as the instruction asks.
    Score,
    /// Lay out a recording's recognised words as a lyric sheet.
    Transcript,
    /// Lay out a published lyric sheet in sections, its words untouched.
    Sheet,
}

#[derive(Debug, Clone, Deserialize)]
pub struct AssistRequest {
    pub target: AssistTarget,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub instruction: String,
    #[serde(default)]
    pub lyrics: String,
    #[serde(default)]
    pub style: String,
    #[serde(default)]
    pub abc: String,
    #[serde(default = "default_duration")]
    pub duration_seconds: f64,
    /// The language the lyrics fall back to when the request does not settle
    /// one: the text language the user chose, or the studio's UI locale under
    /// "Automatic". Without it a small model defaults to Russian (#198).
    #[serde(default)]
    pub locale: String,
}

fn default_duration() -> f64 {
    120.0
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct AssistDraft {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lyrics: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub abc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_prompt: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub duration_seconds: Option<u32>,
}

/// How a lyric sheet is asked for. A grammar server keeps a string's line
/// breaks, so the sheet travels as one string, exactly as upstream asks for it;
/// a hosted model under `json_schema` writes that string as one run-on line, so
/// the sheet travels as tagged sections instead (`sectioned_schema`).
fn sheet_answer(shape: AnswerShape) -> &'static str {
    match shape {
        AnswerShape::Structure => {
            "Answer with ONLY a JSON object with key: sections - one object per section, carrying its English tag on its own and its sung lines, one string per line. Never write the tag inside the text."
        }
        _ => "Answer with ONLY a JSON object with key: lyrics.",
    }
}

/// The whole song: the same choice as `sheet_answer`, with the rest of the keys.
fn song_answer(shape: AnswerShape) -> &'static str {
    match shape {
        AnswerShape::Structure => {
            "Answer with ONLY a JSON object with keys: sections (the sheet: one object per section, its English tag on its own and its sung lines, one string per line), style, title, cover_prompt, duration_seconds."
        }
        _ => "Answer with ONLY a JSON object with keys: lyrics, style, title, cover_prompt, duration_seconds.",
    }
}

/// The system prompt and the JSON keys the answer must carry.
pub fn instructions(request: &AssistRequest, shape: AnswerShape) -> (String, &'static [&'static str]) {
    let references = references_for(request);
    let notes = craft_notes(request);
    let sheet = sheet_answer(shape);
    let song = song_answer(shape);
    match request.target {
        AssistTarget::Lyrics => (
            format!(
                "You write lyrics for YuE2, a model that turns a style prompt and lyrics into a complete song.\n\
                 Given a lyrics instruction, the current style and a target length, write lyrics coherent with that style.\n\
                 {LYRICS_RULES}{notes}\n\
                 {sheet}"
            ),
            &["lyrics"],
        ),
        AssistTarget::Style => (
            format!(
                "You write the style prompt for YuE2, a model that turns a style prompt and lyrics into a complete song.\n\
                 Given a sound instruction and/or lyrics, write a style that fits them. {STYLE_CONTRACT}{notes}\n\
                 Also write {EXTRA}\n\
                 Answer with ONLY a JSON object with keys: style, title, cover_prompt, duration_seconds.{references}"
            ),
            &["style"],
        ),
        AssistTarget::Score => (
            format!(
                "You are a music editor working on the ABC score YuE2 planned for a song; YuE2 renders whatever score you return.\n\
                 Given the current score, its style and lyrics, and a musical request, revise the score. {SCORE_CONTRACT}\n\
                 If the request changes the tempo, the instruments or the genre, write the revised style too, so the style and the score agree, following this: {STYLE_CONTRACT}\n\
                 Answer with ONLY a JSON object with keys: abc, and style only when it should change."
            ),
            &["abc"],
        ),
        AssistTarget::Transcript => (
            format!(
                "You prepare training data for YuE2, a model that learns songs from their audio and their lyric sheets.\n\
                 {TRANSCRIPT_RULES}\n\
                 {sheet}"
            ),
            &["lyrics"],
        ),
        // a sheet asks for boundaries only; see `sheet_in_sections`
        AssistTarget::Sheet => (SHEET_SECTIONS_PROMPT.to_string(), &["sections"]),
        AssistTarget::All => (
            format!(
                "You write inputs for YuE2, a model that turns a style prompt and lyrics into a complete song with vocals and accompaniment.\n\
                 Given a song description, produce:\n\
                 1. {LYRICS_RULES}\n\
                 2. {STYLE_CONTRACT}{notes}\n\
                 3-5. {EXTRA}\n\
                 {song}\n\
                 {VALIDATION}{references}"
            ),
            &["lyrics", "style"],
        ),
    }
}

/// The person's own rules for the assistant, one text per task it is asked.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct OwnRules {
    /// The whole song: the idea, the style and the lyrics together.
    pub song: Option<String>,
    /// The style.
    pub style: Option<String>,
    /// The lyrics.
    pub lyrics: Option<String>,
}

/// The system prompt with the person's own rules for this task and the words
/// they keep out after the studio's guide, which they come before. Editing a
/// score and laying out a transcript or a lyric sheet keep their words as they
/// are, so take neither.
pub fn with_own_rules(system: String, target: AssistTarget, rules: &OwnRules, avoid_words: Option<&str>) -> String {
    let own = match target {
        AssistTarget::All => rules.song.as_deref(),
        AssistTarget::Style => rules.style.as_deref(),
        AssistTarget::Lyrics => rules.lyrics.as_deref(),
        AssistTarget::Score | AssistTarget::Transcript | AssistTarget::Sheet => return system,
    }
    .map(str::trim)
    .filter(|own| !own.is_empty());
    let avoid: Vec<&str> = avoid_words
        .unwrap_or_default()
        .split(['\n', ',', ';'])
        .map(str::trim)
        .filter(|word| !word.is_empty())
        .collect();
    let mut prompt = system;
    if let Some(own) = own {
        prompt.push_str(&format!("\n\nTHE USER'S OWN RULES (they come before the guide above where the two differ):\n{own}"));
    }
    if !avoid.is_empty() {
        prompt.push_str(&format!("\n\nNEVER WRITE THESE WORDS OR PHRASES, nor their forms: {}.", avoid.join(", ")));
    }
    prompt
}

/// Rules that only apply to some songs arrive only for them: a duet rule told
/// to a solo song would invite a second voice.
fn craft_notes(request: &AssistRequest) -> String {
    let mut notes = String::new();
    let chosen = chosen_language(request);
    let language = chosen.or_else(|| locale_language(&request.locale));
    let (chinese, cantonese) = chinese_song(request, chosen);
    if matches!(request.target, AssistTarget::All | AssistTarget::Lyrics) {
        notes.push_str(DICTION_RULE);
        if let Some(language) = language {
            notes.push_str(&format!(
                "\nDefault language: when the request does not make clear which language the lyrics should be sung in, write them in {language}."
            ));
        }
    }
    if (language == Some("Mandarin Chinese") || (chinese && !cantonese))
        && matches!(request.target, AssistTarget::All | AssistTarget::Lyrics | AssistTarget::Style)
    {
        notes.push_str(MANDARIN_RULE);
        if matches!(request.target, AssistTarget::All | AssistTarget::Lyrics) {
            notes.push_str(MANDARIN_LYRICS_RULE);
        }
    }
    if (language == Some("Cantonese") || cantonese)
        && matches!(request.target, AssistTarget::All | AssistTarget::Lyrics | AssistTarget::Style)
    {
        notes.push_str(CANTONESE_RULE);
    }
    if chinese
        && !request.style.trim().is_empty()
        && matches!(request.target, AssistTarget::All | AssistTarget::Style)
    {
        notes.push_str(KEEP_WRITTEN_STYLE_RULE);
    }
    if chosen.is_some_and(|chosen| chosen != "Mandarin Chinese" && chosen != "Cantonese")
        && matches!(request.target, AssistTarget::All | AssistTarget::Style)
    {
        notes.push_str(CHOSEN_LANGUAGE_RULE);
    }
    if wants_two_voices(request) {
        notes.push_str(DUET_RULE);
    }
    notes
}

/// The simple-mode writer appends "Write the sung lyrics in <language>" when the
/// person picks one; that choice outranks both the UI locale and the words of
/// the brief, which may name Chinese instruments for a song sung in English.
fn chosen_language(request: &AssistRequest) -> Option<&'static str> {
    const LEAD: &str = "write the sung lyrics in ";
    let instruction = request.instruction.to_lowercase();
    let named = instruction
        .split_once(LEAD)?
        .1
        .split(|c: char| !c.is_ascii_alphabetic())
        .next()
        .unwrap_or("");
    Some(match named {
        "mandarin" => "Mandarin Chinese",
        "cantonese" => "Cantonese",
        "english" => "English",
        "russian" => "Russian",
        "japanese" => "Japanese",
        "korean" => "Korean",
        _ => return None,
    })
}

/// The Chinese rules follow the song, not the studio's UI language: a brief
/// typed in Chinese characters (or naming Chinese style tags) is a Chinese song
/// in an English studio too, which is where a small model otherwise answers
/// with the Western arrangement it saw most of. A language the person chose
/// explicitly is a stronger signal than the words of the brief.
fn chinese_song(request: &AssistRequest, chosen: Option<&'static str>) -> (bool, bool) {
    if let Some(chosen) = chosen {
        return (chosen == "Mandarin Chinese" || chosen == "Cantonese", chosen == "Cantonese");
    }
    let brief = format!("{} {} {} {}", request.description, request.instruction, request.style, request.lyrics).to_lowercase();
    let cantonese = ["粤语", "广东话", "廣東話", "cantonese", "cantopop"].iter().any(|cue| brief.contains(cue));
    let chinese = cantonese
        || brief.chars().any(is_han)
        || CHINESE_STYLE_WORDS.iter().any(|word| brief.contains(word));
    (chinese, cantonese)
}

/// The lyrics language a locale names, for the fallback note. The frontend
/// sends the studio's UI locale ("en", "ru", "zh", "ja", "ko", "pt") or the text
/// language the user chose ("yue" for Cantonese); a region suffix ("zh-CN") is
/// ignored.
fn locale_language(locale: &str) -> Option<&'static str> {
    let code = locale.split(['-', '_']).next().unwrap_or("").trim().to_lowercase();
    Some(match code.as_str() {
        "en" => "English",
        "ru" => "Russian",
        "zh" => "Mandarin Chinese",
        "yue" => "Cantonese",
        "ja" => "Japanese",
        "ko" => "Korean",
        "pt" => "Portuguese",
        _ => return None,
    })
}

fn wants_two_voices(request: &AssistRequest) -> bool {
    const CUES: &[&str] = &[
        "duet", "дуэт", "two voices", "два голоса", "male and female", "female and male",
        "мужской и женский", "женский и мужской", "call and response", "перекличк", "вдвоём", "вдвоем",
    ];
    let brief = format!("{} {} {} {}", request.description, request.instruction, request.style, request.lyrics).to_lowercase();
    CUES.iter().any(|cue| brief.contains(cue))
}

/// The closest official YuE2 requests, as the model was shown them.
fn references_for(request: &AssistRequest) -> String {
    let brief = format!("{} {} {}", request.description, request.instruction, request.style);
    let references = crate::skill::references(&brief);
    if references.is_empty() {
        return String::new();
    }
    let mut block = String::from(
        "\n\nReference requests from the official YuE2 demo, close to this one. Use them for the shape and level of detail of the style and the lyric layout. Do not copy their sentences, instruments or story.\n",
    );
    for (index, reference) in references.iter().enumerate() {
        block.push_str(&format!(
            "\n--- reference {} ---\nstyle: {}\nlyrics:\n{}\n",
            index + 1,
            reference.style.trim(),
            reference.lyrics.trim()
        ));
    }
    block
}

pub fn user_message(request: &AssistRequest) -> String {
    let instruction = request.instruction.trim();
    let description = request.description.trim();
    let brief = if !instruction.is_empty() { instruction } else { description };

    match request.target {
        AssistTarget::Lyrics => format!(
            "Lyrics instruction: {}\nCurrent style, keep the lyrics coherent with it:\n{}\nTarget length: about {} seconds.",
            if brief.is_empty() { "(none - write lyrics that fit the style)" } else { brief },
            request.style.trim(),
            request.duration_seconds.round() as i64,
        ),
        AssistTarget::Style => {
            // the style the user wrote is what the instruction works on, not a blank page
            let style = request.style.trim();
            let written = if style.is_empty() {
                String::new()
            } else {
                format!("\nStyle (the user wrote this - keep it, build around it):\n{style}")
            };
            format!(
                "Sound instruction: {}{written}\nCurrent lyrics, keep the style coherent with them:\n{}",
                match (brief.is_empty(), style.is_empty()) {
                    (false, _) => brief,
                    (true, true) => "(none - describe a sound that fits the lyrics)",
                    (true, false) => "(none - refine the style the user wrote)",
                },
                request.lyrics.trim(),
            )
        }
        AssistTarget::Transcript => format!("Transcript:\n{}", request.description.trim()),
        AssistTarget::Sheet => format!("Lyric sheet:\n{}", request.description.trim()),
        AssistTarget::Score => format!(
            "Request: {}\n\nStyle:\n{}\n\nLyrics:\n{}\n\nCurrent score:\n{}",
            if brief.is_empty() { "(none - tidy the score without changing the music)" } else { brief },
            request.style.trim(),
            request.lyrics.trim(),
            request.abc.trim(),
        ),
        AssistTarget::All => {
            // What the user already wrote is material to build around.
            let mut carried = String::new();
            for (label, value) in [("Lyrics", &request.lyrics), ("Style", &request.style)] {
                let value = value.trim();
                if !value.is_empty() {
                    carried.push_str(&format!("\n{label} (the user wrote this - keep it, build around it):\n{value}"));
                }
            }
            format!(
                "Song description: {}{carried}",
                if brief.is_empty() { "(none - choose something musical and specific)" } else { brief },
            )
        }
    }
}

/// What the window says when the answer could not be read.
///
/// A provider that refuses inside a 200 writes its reason in prose where the
/// draft should be - a hosting service's filter answers "The request was
/// rejected because it was considered high risk". Reporting only "the assistant
/// returned no JSON object" sends the person looking for a fault in the studio
/// while the service had already named its own. Whenever the answer carries no
/// brace at all, it is quoted back; a real draft that merely broke its shape is
/// not, because quoting a 4 000-character `{` says nothing.
pub fn unreadable_answer(answer: &str, error: &anyhow::Error) -> String {
    let said = answer.trim();
    if said.is_empty() || said.contains('{') {
        return error.to_string();
    }
    let said: String = said.chars().take(240).collect();
    format!("{error}: the model answered \"{}\"", said.replace(['\r', '\n'], " "))
}

/// Extracts the answer, tolerating a model that wraps its JSON in prose or a
/// code fence.
pub fn parse_draft(content: &str, required: &[&str]) -> Result<AssistDraft> {
    let start = content.find('{').context("the assistant returned no JSON object")?;
    let end = content.rfind('}').context("the assistant returned no JSON object")?;
    if end <= start {
        bail!("the assistant returned no JSON object");
    }
    let value: Value = serde_json::from_str(&content[start..=end]).with_context(|| {
        let sample: String = content.chars().take(220).collect();
        format!("the assistant returned invalid JSON. It answered: {sample}")
    })?;
    // A string, or very often an array of lines: both are the same text.
    let as_text = |field: &Value| -> Option<String> {
        let text = match field {
            Value::String(text) => text.trim().to_owned(),
            Value::Array(items) => items.iter().filter_map(|item| item.as_str()).collect::<Vec<_>>().join("\n").trim().to_owned(),
            _ => return None,
        };
        (!text.is_empty()).then_some(text)
    };
    let field = |key: &str| value.get(key).and_then(as_text);
    // The sheet arrives either as tagged sections (`draft_schema`) or, from a
    // service that ignores the schema, as one string that already holds its
    // tags and line breaks.
    let lyrics = field("lyrics").or_else(|| value.get("sections").and_then(lyric_sheet_text));
    for key in required {
        let present = if *key == "lyrics" { lyrics.is_some() } else { field(key).is_some() };
        if !present {
            bail!("the assistant answer is missing '{key}'");
        }
    }
    let abc = field("abc");
    if let Some(score) = &abc {
        if !score.contains("K:") || !score.contains('|') {
            bail!("the assistant returned a score that is not ABC notation");
        }
    }
    Ok(AssistDraft {
        lyrics,
        style: field("style"),
        abc,
        title: field("title"),
        cover_prompt: field("cover_prompt"),
        duration_seconds: value
            .get("duration_seconds")
            .and_then(|value| value.as_u64().or_else(|| value.as_f64().map(|seconds| seconds.round() as u64)).or_else(|| value.as_str().and_then(|text| text.trim().parse().ok())))
            .map(|seconds| seconds.clamp(10, 360) as u32),
    })
}

/// The name the style prompt uses for a language the person chose.
pub fn chosen_style_language(request: &AssistRequest) -> Option<&'static str> {
    Some(match chosen_language(request)? {
        "Mandarin Chinese" => "Mandarin",
        "Cantonese" => "Cantonese",
        "English" => "English",
        "Russian" => "Russian",
        "Japanese" => "Japanese",
        "Korean" => "Korean",
        _ => return None,
    })
}

const STYLE_LANGUAGE_NAMES: &[&str] = &[
    "Mandarin", "Cantonese", "English", "Russian", "Japanese", "Korean",
    "Taiwanese", "Hokkien", "Spanish", "French", "German", "Portuguese",
];

/// Chinese words are not tags YuE2 reads under [Tags]. A small local model
/// lifts them from a Chinese brief into the style even when the rules forbid
/// it, so spell the ones the engine knows and drop the descriptors it cannot.
const STYLE_TAGS_CN: &[(&str, &str)] = &[
    ("江南水乡", "poetic imagery"), ("中国风", "guofeng"), ("中国鼓", "Chinese percussion"),
    ("五声音阶", "Chinese pentatonic scale"), ("戏腔", "opera-style vocal delivery"),
    ("民族唱法", "Chinese folk vocal"), ("沙腔", "shaqiang vocal"), ("锣鼓", "Chinese percussion"),
    ("堂鼓", "tanggu drum"), ("古筝", "guzheng"), ("竹笛", "dizi"), ("笛子", "dizi"),
    ("二胡", "erhu"), ("琵琶", "pipa"), ("唢呐", "suona"), ("古琴", "guqin"),
    ("国风", "guofeng"), ("女声", "female vocal"), ("男声", "male vocal"),
    ("水乡", "poetic imagery"), ("江南", "poetic imagery"), ("山水", "mountain-water calm"),
    ("和", " and "), ("与", " and "), ("、", " and "),
];

fn is_han(c: char) -> bool {
    matches!(c as u32, 0x3400..=0x4DBF | 0x4E00..=0x9FFF | 0xF900..=0xFAFF)
}

fn english_descriptors(style: &str) -> String {
    if !style.chars().any(is_han) {
        return style.to_string();
    }
    let parts: Vec<String> = style
        .split(',')
        .filter_map(|part| {
            let part = part.trim();
            if part.is_empty() {
                return None;
            }
            if !part.chars().any(is_han) {
                return Some(part.to_string());
            }
            let mut tag = part.to_string();
            for (han, english) in STYLE_TAGS_CN {
                tag = tag.replace(han, english);
            }
            (!tag.chars().any(is_han)).then(|| tag.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|tag| !tag.is_empty())
        })
        .collect();
    parts.join(", ")
}

/// A small local model copies the Mandarin example from the style contract even
/// when another vocal language was chosen, and puts words from a Chinese brief
/// into the style. Correct both in the answer instead of asking again: only a
/// style that already opens with a language name has that name touched.
pub fn align_style_language(draft: &mut AssistDraft, chosen: Option<&str>) {
    if let Some(style) = draft.style.as_mut() {
        *style = english_descriptors(style);
    }
    let Some(chosen) = chosen else { return };
    let Some(style) = draft.style.as_mut() else { return };
    let Some((first, rest)) = style.split_once(',') else { return };
    let first = first.trim();
    if !STYLE_LANGUAGE_NAMES.iter().any(|name| first.eq_ignore_ascii_case(name)) || first.eq_ignore_ascii_case(chosen) {
        return;
    }
    *style = format!("{chosen}, {}", rest.trim_start());
}

/// The lyric sheet read back as text out of the sections the schema asks for:
/// each section's tag in brackets, its lines under it, a blank line between
/// sections.
fn lyric_sheet_text(sections: &Value) -> Option<String> {
    let blocks: Vec<String> = sections
        .as_array()?
        .iter()
        .filter_map(|section| {
            let tag = section.get("tag")?.as_str()?.trim().trim_matches(|mark| mark == '[' || mark == ']').trim();
            if tag.is_empty() {
                return None;
            }
            let lines: Vec<&str> = section
                .get("lines")?
                .as_array()?
                .iter()
                .filter_map(Value::as_str)
                .map(str::trim)
                .filter(|line| !line.is_empty())
                .collect();
            if lines.is_empty() {
                return None;
            }
            Some(format!("[{tag}]\n{}", lines.join("\n")))
        })
        .collect();
    (!blocks.is_empty()).then(|| blocks.join("\n\n"))
}

/// The answer's shape as a schema the server can enforce: llama-server turns it
/// into a grammar, so a local model cannot answer with prose. A short field
/// has a ceiling: a string without `maxLength` is unbounded in the grammar,
/// and a model that loops inside a title runs to the token limit.
pub fn draft_schema(required: &[&str]) -> Value {
    let long = serde_json::json!({ "type": "string", "minLength": 20 });
    let short = |ceiling: u32| serde_json::json!({ "type": "string", "minLength": 3, "maxLength": ceiling });
    serde_json::json!({
        "type": "object",
        "properties": {
            "lyrics": long,
            "style": short(500),
            "abc": long,
            "title": short(80),
            "cover_prompt": short(300),
            "duration_seconds": { "type": "number" },
        },
        "required": required,
        "additionalProperties": false,
    })
}

/// Whether the answer is shaped by a grammar the server samples under, or by a
/// structure a hosting service merely accepts. A lyric sheet is where the two
/// differ: a grammar keeps the line breaks inside a string, a hosted model
/// under `json_schema` collapses them into one run-on line (measured: one
/// paragraph, tags and lines melted together). The same hosted request without
/// any schema keeps the sheet whole but spends 87 s and 5258 characters of
/// reasoning before writing the first one, so the answer is a structure whose
/// shape carries the lines instead of a string that carries them.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum AnswerShape {
    /// The studio's own llama.cpp, LM Studio, Ollama: a grammar.
    Grammar,
    /// An OpenAI-compatible service someone typed into the `local` slot.
    Structure,
    /// OpenRouter and the agent CLIs: their answers are parsed, not shaped.
    None,
}

/// Which of the two this request gets. `local` names a slot, not a place: the
/// presets the studio offers fill it with a hosted service, and only an address
/// on this machine (or this network) samples under a grammar.
pub fn answer_shape(provider: crate::AssistantProvider, base: &str) -> AnswerShape {
    match provider {
        crate::AssistantProvider::Managed => AnswerShape::Grammar,
        crate::AssistantProvider::Local if base.trim().is_empty() || crate::net::is_local_base(base) => AnswerShape::Grammar,
        crate::AssistantProvider::Local => AnswerShape::Structure,
        _ => AnswerShape::None,
    }
}

/// A lyric sheet as lines in arrays rather than as one string with line breaks:
/// one object per section, its tag in its own field, one string per sung line.
fn lyric_sheet_shape() -> Value {
    serde_json::json!({
        "type": "array",
        "minItems": 2,
        "maxItems": 14,
        "items": {
            "type": "object",
            "properties": {
                "tag": { "type": "string", "minLength": 2, "maxLength": 40 },
                "lines": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 10,
                    "items": { "type": "string", "minLength": 1, "maxLength": 120 },
                },
            },
            "required": ["tag", "lines"],
            "additionalProperties": false,
        },
    })
}

/// The same answer as a structure a hosted service can write under: the lyric
/// sheet travels as `sections`, and `parse_draft` reads it back as text. Only
/// the fields `draft_schema` could not carry as strings change; every other
/// field keeps its ceiling and its name.
pub fn sectioned_schema(required: &[&str]) -> Value {
    // the sheet layout asks for boundaries, and that schema is arrays already
    if required == ["sections"] {
        return sheet_sections_schema();
    }
    let long = serde_json::json!({ "type": "string", "minLength": 20 });
    let short = |ceiling: u32| serde_json::json!({ "type": "string", "minLength": 3, "maxLength": ceiling });
    let mut properties = serde_json::json!({
        "style": short(500),
        "abc": long,
        "title": short(80),
        "cover_prompt": short(300),
        "duration_seconds": { "type": "number" },
    });
    let mut keys: Vec<&str> = Vec::new();
    for key in required {
        if *key == "lyrics" {
            properties["sections"] = lyric_sheet_shape();
            keys.push("sections");
        } else {
            keys.push(key);
        }
    }
    serde_json::json!({
        "type": "object",
        "properties": properties,
        "required": keys,
        "additionalProperties": false,
    })
}

/// The schema a request carries: upstream's own `draft_schema` for a server
/// that samples under a grammar and for an agent that is told the keys, the
/// sectioned shape where a hosting service cannot carry a sheet as a string,
/// and none for OpenRouter, which never takes our schema.
pub fn schema_for(provider: crate::AssistantProvider, shape: AnswerShape, required: &[&str]) -> Option<Value> {
    match (provider, shape) {
        (_, AnswerShape::Structure) => Some(sectioned_schema(required)),
        (crate::AssistantProvider::OpenRouter, _) => None,
        _ => Some(draft_schema(required)),
    }
}

/// Sampling fitted to the task: laying out a transcript is copying, not
/// writing, so it runs cold whatever the model publishes. The length is
/// bounded by what the task can need, so a model looping on one line fails in
/// seconds instead of at the request timeout.
pub fn fit_to_task(mut body: Value, target: AssistTarget) -> Value {
    if matches!(target, AssistTarget::Transcript | AssistTarget::Sheet) {
        body["temperature"] = Value::from(0.2);
        body["max_tokens"] = Value::from(4096);
    }
    body
}

/// The same for a server on this machine, which bounds nothing on its own:
/// Ollama generates without end unless the request names a limit, and a small
/// model that never closes a string under the schema lists words until the
/// connection is dropped. Every target is bounded there. OpenRouter models
/// carry their own limit, and there thinking counts against `max_tokens`.
pub fn fit_to_local_task(body: Value, target: AssistTarget) -> Value {
    let mut body = fit_to_task(body, target);
    body["max_tokens"] = Value::from(max_tokens_for(target));
    body
}

/// Room for the longest answer a target can need on a local server, thinking
/// included.
pub fn max_tokens_for(target: AssistTarget) -> u32 {
    match target {
        AssistTarget::Style | AssistTarget::Transcript | AssistTarget::Sheet => 4096,
        AssistTarget::All | AssistTarget::Lyrics | AssistTarget::Score => 8192,
    }
}

/// A local server that says how long a context it runs a model with. Neither
/// takes that length over the OpenAI endpoint, so the studio can only read
/// it and say where to change it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LocalServer {
    LmStudio,
    Ollama,
}

/// The context LM Studio loaded `model` with, from its `/api/v0/models`.
/// None while the model is not loaded: LM Studio then loads it on the first
/// request with whatever context that model is set to.
pub fn lm_studio_context(models: &Value, model: &str) -> Option<u64> {
    models
        .get("data")?
        .as_array()?
        .iter()
        .find(|entry| entry.get("id").and_then(Value::as_str) == Some(model) && entry.get("state").and_then(Value::as_str) == Some("loaded"))?
        .get("loaded_context_length")?
        .as_u64()
}

/// The context Ollama runs `model` with, from its `/api/ps`; a name without a
/// tag is Ollama's `:latest`.
pub fn ollama_context(running: &Value, model: &str) -> Option<u64> {
    let wanted = if model.contains(':') { model.to_string() } else { format!("{model}:latest") };
    running
        .get("models")?
        .as_array()?
        .iter()
        .find(|entry| ["name", "model"].iter().any(|key| entry.get(*key).and_then(Value::as_str) == Some(wanted.as_str())))?
        .get("context_length")?
        .as_u64()
}

/// The tokens the instructions take, near enough: they are English, which
/// the usual tokenizers cut at three and a half to four characters a token.
pub fn likely_prompt_tokens(prompt_chars: usize) -> u64 {
    (prompt_chars / 4) as u64
}

/// Fewer than any tokenizer makes of this text: a count below it means the
/// server did not read all of it.
pub fn fewest_prompt_tokens(prompt_chars: usize) -> u64 {
    (prompt_chars / 6) as u64
}

/// The answer needs room besides the instructions; less than this and the
/// draft is cut before its first field is written.
const ANSWER_ROOM: u64 = 2048;

fn how_to_lengthen(server: LocalServer) -> &'static str {
    match server {
        LocalServer::LmStudio => "in LM Studio load the model again with Context Length 16384 or more",
        LocalServer::Ollama => "set OLLAMA_CONTEXT_LENGTH=16384 (or more) and restart Ollama",
    }
}

/// Said before anything is sent when the context the server runs the model
/// with cannot hold the instructions and an answer.
pub fn context_refusal(server: LocalServer, context: u64, prompt_chars: usize) -> Option<String> {
    let instructions = likely_prompt_tokens(prompt_chars);
    (context < instructions + ANSWER_ROOM).then(|| {
        format!(
            "the model runs with a {context}-token context, and the writing instructions alone take about {instructions} tokens - {}",
            how_to_lengthen(server)
        )
    })
}

/// Ollama cuts a prompt longer than its context from the start, silently,
/// and the model then writes with no instructions at all. The count it
/// returns is the only trace: far fewer tokens than the text can make.
pub fn instructions_cut(prompt_chars: usize, prompt_tokens: u64) -> Option<String> {
    (prompt_tokens < fewest_prompt_tokens(prompt_chars)).then(|| {
        format!(
            "the server read only {prompt_tokens} tokens of the writing instructions and dropped the rest, so the model wrote without them - its context is too short: {}",
            how_to_lengthen(LocalServer::Ollama)
        )
    })
}

/// Why an answer that ended on `finish_reason: length` was cut, from what the
/// request allowed and what the server counted. A server loaded with a short
/// context - LM Studio's is often 8192 - spends it on the instructions and
/// cuts the answer long before the studio's own limit, and saying the model
/// wrote too much would send the user to the wrong fix.
pub fn cut_short_message(limit: Option<u64>, usage: Option<(u64, u64)>) -> String {
    match (limit, usage) {
        (Some(limit), Some((prompt, answer))) if answer < limit => format!(
            "the server's context ran out: the instructions took {prompt} tokens and left room for {answer} of the answer - load the model with a longer context, 16384 or more"
        ),
        (Some(limit), Some(_)) => format!("the model wrote {limit} tokens without finishing the answer and was stopped - try again or pick another model"),
        (Some(limit), None) => format!(
            "the answer was cut off before it finished: it reached the studio's limit of {limit} tokens or the end of the server's context - load the model with a longer context, or pick another model"
        ),
        (None, _) => "the provider cut the answer off before it finished - try again or pick another model".to_string(),
    }
}

/// A Cyrillic word with Latin look-alikes in it ("Tут", "oстов"), which a
/// small model writes at the start of a line, spelled in Cyrillic. Only the
/// letters that are one letter both by sight and by sound are swapped: a
/// Latin H stands for Н as often as for Х, and is left for the eye.
pub fn cyrillic_homoglyphs(text: &str) -> String {
    let swap = |c: char| match c {
        'A' => 'А', 'C' => 'С', 'E' => 'Е', 'K' => 'К', 'M' => 'М', 'O' => 'О', 'P' => 'Р', 'T' => 'Т', 'X' => 'Х',
        'a' => 'а', 'c' => 'с', 'e' => 'е', 'o' => 'о', 'p' => 'р', 'x' => 'х', 'y' => 'у',
        other => other,
    };
    let cyrillic = |c: char| ('\u{0400}'..='\u{04FF}').contains(&c);
    let mut out = String::with_capacity(text.len());
    let mut word = String::new();
    let flush = |word: &mut String, out: &mut String| {
        if word.chars().any(cyrillic) && word.chars().any(|c| c.is_ascii_alphabetic()) {
            out.extend(word.chars().map(swap));
        } else {
            out.push_str(word);
        }
        word.clear();
    };
    for c in text.chars() {
        if c.is_alphabetic() {
            word.push(c);
        } else {
            flush(&mut word, &mut out);
            out.push(c);
        }
    }
    flush(&mut word, &mut out);
    out
}

/// A published sheet is laid out by asking for its section boundaries only:
/// its lines go in numbered and what comes back is where each section starts
/// and what it is. The studio puts the sheet's own lines under the tags, so no
/// word can be changed, dropped or merged, whatever the model.
pub const SHEET_SECTIONS_PROMPT: &str = r#"You mark the sections of a published lyric sheet. Its lines are numbered. Do not rewrite anything; answer only which lines form each section, in order. A line marked [xN] is sung N times in the song: a block of such lines is the chorus, marked every time it returns, and the lines between two choruses are one verse, not several. A block of lines that returns is a chorus, every time it is sung; the blocks between choruses are verses; a block sung once that is neither is a bridge; a block that leads into the chorus every time is a pre-chorus; lines before the first verse are the intro and after the last chorus the outro. Every line belongs to exactly one section: the first section starts at line 1, each next one starts right after the previous one ends, and the last ends at the last line.
Answer with ONLY a JSON object: {"sections": [{"kind": "verse", "from": 1, "to": 4}, {"kind": "chorus", "from": 5, "to": 8}]}, where kind is one of intro, verse, pre-chorus, chorus, bridge, outro."#;

const SECTION_KINDS: [&str; 6] = ["intro", "verse", "pre-chorus", "chorus", "bridge", "outro"];

/// The sheet's lines as the model reads them: "1. first line".
pub fn numbered_lines(lines: &[&str]) -> String {
    // a small model does not see a returning block in a plain list; each line
    // sung more than once says how many times, so the chorus stands out
    let key = |line: &str| line.to_lowercase().replace('ё', "е").chars().filter(|c| c.is_alphanumeric() || c.is_whitespace()).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ");
    let mut counts: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for line in lines {
        *counts.entry(key(line)).or_default() += 1;
    }
    lines
        .iter()
        .enumerate()
        .map(|(index, line)| match counts[&key(line)] {
            1 => format!("{}. {line}", index + 1),
            times => format!("{}. {line} [x{times}]", index + 1),
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// The answer the model is held to when it runs locally.
pub fn sheet_sections_schema() -> Value {
    serde_json::json!({
        "type": "object",
        "properties": {
            "sections": {
                "type": "array",
                "minItems": 1,
                "items": {
                    "type": "object",
                    "properties": {
                        "kind": { "type": "string", "enum": SECTION_KINDS },
                        "from": { "type": "integer", "minimum": 1 },
                        "to": { "type": "integer", "minimum": 1 },
                    },
                    "required": ["kind", "from", "to"],
                },
            },
        },
        "required": ["sections"],
    })
}

/// The lines of a lyric sheet without its section tags: a line that is only a
/// bracketed tag goes, the words stay as they are.
pub fn without_section_tags(text: &str) -> String {
    text.lines()
        .filter(|line| {
            let line = line.trim();
            !(line.starts_with('[') && line.ends_with(']') && !line[1..line.len() - 1].contains(['[', ']']))
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// The sheet in sections from where the model says each one starts: a
/// section runs to the line before the next one, so every line is kept once,
/// in order, gaps and overlaps in the answer notwithstanding. None when the
/// answer marks no section.
pub fn sheet_in_sections(answer: &str, lines: &[&str]) -> Option<String> {
    let value: Value = serde_json::from_str(answer.get(answer.find('{')?..=answer.rfind('}')?)?).ok()?;
    let mut starts: Vec<(usize, String)> = value
        .get("sections")?
        .as_array()?
        .iter()
        .filter_map(|section| {
            let kind = section.get("kind")?.as_str()?.trim().to_lowercase();
            let from = section.get("from")?.as_u64()? as usize;
            Some((from, if SECTION_KINDS.contains(&kind.as_str()) { kind } else { "verse".to_string() }))
        })
        .filter(|(from, _)| *from >= 1 && *from <= lines.len())
        .collect();
    starts.sort_by_key(|(from, _)| *from);
    starts.dedup_by_key(|(from, _)| *from);
    let first = starts.first_mut()?;
    first.0 = 1;
    let mut verse = 0;
    let blocks: Vec<String> = starts
        .iter()
        .enumerate()
        .map(|(index, (from, kind))| {
            let to = starts.get(index + 1).map_or(lines.len(), |(next, _)| next - 1);
            if kind == "verse" {
                verse += 1;
            }
            format!("[{}]\n{}", section_tag(kind, verse), lines[from - 1..to].join("\n"))
        })
        .collect();
    Some(blocks.join("\n\n"))
}

/// YuE2's tags: "[Verse 1]", "[Pre-Chorus]".
fn section_tag(kind: &str, verse: usize) -> String {
    match kind {
        "verse" => format!("Verse {verse}"),
        "pre-chorus" => "Pre-Chorus".into(),
        other => {
            let mut letters = other.chars();
            letters.next().map(|first| first.to_uppercase().chain(letters).collect()).unwrap_or_default()
        }
    }
}

/// The share of letters in a text that are Cyrillic, to tell a lyric sheet
/// that kept its alphabet from one the model transliterated.
pub fn cyrillic_share(text: &str) -> f64 {
    let (mut cyrillic, mut letters) = (0usize, 0usize);
    for c in text.chars().filter(|c| c.is_alphabetic()) {
        letters += 1;
        if ('\u{0400}'..='\u{04FF}').contains(&c) {
            cyrillic += 1;
        }
    }
    if letters == 0 { 0.0 } else { cyrillic as f64 / letters as f64 }
}

/// The request as it goes out, with the model's own sampling when it has any.
///
/// OpenRouter publishes `default_parameters` per model, and 83 of them fill it
/// in. Sending one hardcoded temperature to every model overrides what the
/// model asks for; the studio's own value is only a fallback for models that
/// publish nothing.
pub fn chat_body_full(
    model: &str,
    system: &str,
    user: &str,
    effort: Option<&str>,
    defaults: Option<&Value>,
) -> Value {
    chat_body_constrained(model, system, user, effort, defaults, None)
}

/// The same request, with the answer's shape enforced where the server can do
/// it. Asking politely for JSON in the prompt is a hope; a schema is a rule.
pub fn chat_body_constrained(
    model: &str,
    system: &str,
    user: &str,
    effort: Option<&str>,
    defaults: Option<&Value>,
    schema: Option<Value>,
) -> Value {
    let mut body = serde_json::json!({
        "model": model,
        "messages": [
            { "role": "system", "content": system },
            { "role": "user", "content": user },
        ],
        "stream": false,
    });

    let mut published = false;
    if let Some(Value::Object(map)) = defaults {
        for (key, value) in map {
            if value.is_null() {
                continue;
            }
            body[key] = value.clone();
            published = true;
        }
    }
    if !published {
        // Nothing published: a little warmth, because these are lyrics.
        body["temperature"] = Value::from(0.8);
    }
    if let Some(effort) = effort.filter(|value| !value.trim().is_empty() && *value != "off") {
        // The draft is what is wanted, not the thinking: exclude keeps the
        // response small and the parser looking in one place.
        //
        // Only for a model that says it takes this. OpenRouter publishes
        // `supported_parameters` for every model and 182 of the 468 do not
        // list reasoning; sending it to those is asking for something they
        // never offered.
        body["reasoning"] = serde_json::json!({ "effort": effort, "exclude": true });
    }
    if let Some(schema) = schema {
        // llama-server reads the schema from `json_schema.schema`, the OpenAI
        // shape; beside `type` it is ignored and any JSON object passes
        body["response_format"] = serde_json::json!({ "type": "json_schema", "json_schema": { "name": "answer", "strict": true, "schema": schema } });
    }

    body
}

/// Reads the answer out of a chat completion.
///
/// Reasoning models served by llama.cpp put their visible answer in
/// `content` and their thinking in `reasoning_content` - but with several
/// Gemma builds `content` comes back empty and everything, the JSON draft
/// included, arrives in `reasoning_content`. Reading only `content` there
/// looks exactly like a model that answered nothing.
pub fn content_of(response: &Value) -> Result<String> {
    let message = response
        .pointer("/choices/0/message")
        .context("the assistant response contained no message")?;
    // OpenRouter calls it `reasoning`, llama.cpp `reasoning_content`; both
    // appear when a model answers with its thinking and an empty content.
    for field in ["content", "reasoning_content", "reasoning"] {
        if let Some(text) = message.get(field).and_then(Value::as_str) {
            let answer = without_thinking(text);
            if !answer.is_empty() {
                return Ok(answer);
            }
        }
    }
    Err(anyhow!("the assistant response contained no message content"))
}

/// The answer without the thinking a model wrote into it: whole thinking
/// blocks, an unclosed one to the end, and - when the chat template opened
/// the block itself and the model reasoned in plain text - everything before
/// the last closing tag, which otherwise ended up in a song's style. As
/// HOT-Step's stripThinkingBlocks (its #189).
fn without_thinking(text: &str) -> String {
    use std::sync::LazyLock;
    static BLOCKS: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"(?s)<(think|analysis|reasoning|reflection|thought)>.*?</(think|analysis|reasoning|reflection|thought)>|<\|channel>thought.*?<channel\|>").expect("thinking blocks")
    });
    static UNCLOSED: LazyLock<regex::Regex> =
        LazyLock::new(|| regex::Regex::new(r"(?s)(<(think|analysis|reasoning|reflection|thought)>|<\|channel>thought).*").expect("unclosed thinking"));
    static CLOSER: LazyLock<regex::Regex> = LazyLock::new(|| regex::Regex::new(r"</(think|analysis|reasoning|reflection|thought)>").expect("closing tag"));
    static PROCESS: LazyLock<regex::Regex> = LazyLock::new(|| {
        regex::Regex::new(r"(?is)^(\s*\*+\s*)?(Thinking Process|Thought Process|Thinking|Reasoning):\s*.*?(---|\*{3,}|={3,})\s*").expect("thinking process")
    });
    let text = BLOCKS.replace_all(text, "");
    let text = UNCLOSED.replace(&text, "");
    let text = match CLOSER.find_iter(&text).last() {
        Some(closer) => text[closer.end()..].to_string(),
        None => text.into_owned(),
    };
    PROCESS.replace(&text, "").trim().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_context_a_local_server_runs_a_model_with_is_read_from_it() {
        let lm = serde_json::json!({ "data": [
            { "id": "gpt-oss-20b", "state": "loaded", "loaded_context_length": 8192, "max_context_length": 131072 },
            { "id": "qwen3.8-27b", "state": "not-loaded", "max_context_length": 262144 }
        ] });
        assert_eq!(lm_studio_context(&lm, "gpt-oss-20b"), Some(8192));
        assert_eq!(lm_studio_context(&lm, "qwen3.8-27b"), None);
        let ollama = serde_json::json!({ "models": [{ "name": "gemma3:4b", "model": "gemma3:4b", "context_length": 4096 }] });
        assert_eq!(ollama_context(&ollama, "gemma3:4b"), Some(4096));
        assert_eq!(ollama_context(&ollama, "gemma3"), None);
        let latest = serde_json::json!({ "models": [{ "name": "llama3.2:latest", "context_length": 8192 }] });
        assert_eq!(ollama_context(&latest, "llama3.2"), Some(8192));
    }

    #[test]
    fn instructions_that_cannot_fit_are_refused_before_they_are_sent() {
        // 27.7k characters of instructions were 7.6k tokens for gpt-oss
        assert!(context_refusal(LocalServer::LmStudio, 8192, 27_700).is_some());
        assert!(context_refusal(LocalServer::Ollama, 4096, 27_700).unwrap().contains("OLLAMA_CONTEXT_LENGTH"));
        assert!(context_refusal(LocalServer::LmStudio, 16384, 27_700).is_none());
        assert!(instructions_cut(27_700, 4096).is_some());
        assert!(instructions_cut(27_700, 7624).is_none());
    }

    #[test]
    fn a_full_context_is_told_from_a_model_that_wrote_too_much() {
        assert!(cut_short_message(Some(8192), Some((7637, 555))).starts_with("the server's context ran out"));
        assert!(cut_short_message(Some(4096), Some((900, 4096))).starts_with("the model wrote 4096 tokens"));
        assert!(cut_short_message(Some(4096), None).contains("4096"));
        assert!(cut_short_message(None, None).starts_with("the provider"));
    }

    #[test]
    fn a_grammar_server_keeps_the_sheet_as_upstream_asks_for_it() {
        use crate::AssistantProvider;
        // the studio's own llama.cpp: a grammar, so a string keeps its breaks
        assert_eq!(answer_shape(AssistantProvider::Managed, "http://127.0.0.1:8123/v1"), AnswerShape::Grammar);
        for base in ["http://127.0.0.1:8080/v1", "http://192.168.1.20:1234/v1", ""] {
            assert_eq!(answer_shape(AssistantProvider::Local, base), AnswerShape::Grammar, "{base} samples under a grammar");
        }
        // the schema upstream ships, untouched: the sheet is one string
        let schema = draft_schema(&["lyrics"]);
        assert_eq!(schema["required"], serde_json::json!(["lyrics"]));
        assert_eq!(schema["properties"]["lyrics"]["type"], "string");
        assert_eq!(schema["properties"]["title"]["maxLength"], 80);
        assert_eq!(schema["additionalProperties"], serde_json::json!(false));
    }

    #[test]
    fn a_hosted_service_gets_the_sheet_as_sections() {
        use crate::AssistantProvider;
        for base in ["https://api.xiaomimimo.com/v1", "https://api.deepseek.com/v1"] {
            assert_eq!(answer_shape(AssistantProvider::Local, base), AnswerShape::Structure, "{base} only accepts the schema");
        }
        assert_eq!(answer_shape(AssistantProvider::OpenRouter, "https://openrouter.ai/api/v1"), AnswerShape::None, "OpenRouter never takes our schema");
        let schema = sectioned_schema(&["lyrics"]);
        assert_eq!(schema["required"], serde_json::json!(["sections"]), "the sheet travels as sections");
        assert!(schema["properties"].get("lyrics").is_none(), "no string can carry a line break on a hosted model");
        let section = &schema["properties"]["sections"]["items"];
        assert_eq!(section["required"], serde_json::json!(["tag", "lines"]));
        assert_eq!(section["properties"]["lines"]["items"]["type"], "string", "one sung line is one string");
        assert_eq!(schema["properties"]["title"]["maxLength"], 80, "every other field keeps its ceiling");
        // a sheet that already has its lines keeps its own schema, which is
        // arrays already
        assert_eq!(sectioned_schema(&["sections"]), sheet_sections_schema());
        // and the schema a request carries is upstream's everywhere but there
        assert_eq!(schema_for(AssistantProvider::Managed, AnswerShape::Grammar, &["lyrics"]), Some(draft_schema(&["lyrics"])));
        assert_eq!(schema_for(AssistantProvider::Local, AnswerShape::Structure, &["lyrics"]), Some(sectioned_schema(&["lyrics"])));
        assert_eq!(schema_for(AssistantProvider::Agent, AnswerShape::None, &["lyrics"]), Some(draft_schema(&["lyrics"])), "an agent is told the keys it fills");
        assert_eq!(schema_for(AssistantProvider::OpenRouter, AnswerShape::None, &["lyrics"]), None, "OpenRouter never takes our schema");
    }

    #[test]
    fn sectioned_lyrics_read_back_as_the_sheet_yue2_sings() {
        let answer = r#"{"sections": [{"tag": "Verse 1", "lines": ["暮色落进青石巷", "灯影摇晃旧时光"]}, {"tag": "[Chorus]", "lines": ["月照千山白", " 心随云去来 "]}]}"#;
        let draft = parse_draft(answer, &["lyrics"]).expect("a sectioned sheet is a sheet");
        assert_eq!(draft.lyrics.unwrap(), "[Verse 1]\n暮色落进青石巷\n灯影摇晃旧时光\n\n[Chorus]\n月照千山白\n心随云去来");
        // a service that ignores the schema sends the string upstream expects
        let one_string = parse_draft(r#"{"lyrics": "[Verse 1]\nline one\nline two"}"#, &["lyrics"]).expect("a string is a sheet");
        assert_eq!(one_string.lyrics.unwrap(), "[Verse 1]\nline one\nline two");
        // a sheet with no section in it is not an answer
        assert!(parse_draft(r#"{"sections": [{"tag": "Verse 1", "lines": []}]}"#, &["lyrics"]).is_err());
    }

    #[test]
    fn a_whole_song_answer_carries_its_style_beside_its_sections() {
        let schema = sectioned_schema(&["lyrics", "style"]);
        assert_eq!(schema["required"], serde_json::json!(["sections", "style"]), "the sheet and its style, never a lyrics string");
        let answer = r#"{"sections": [{"tag": "Verse 1", "lines": ["a"]}, {"tag": "Chorus", "lines": ["b"]}], "style": "Mandarin, guofeng", "title": "归人", "duration_seconds": 120}"#;
        let draft = parse_draft(answer, &["lyrics", "style"]).expect("both halves of the song are there");
        assert_eq!(draft.lyrics.unwrap(), "[Verse 1]\na\n\n[Chorus]\nb");
        assert_eq!(draft.style.unwrap(), "Mandarin, guofeng");
        assert_eq!(draft.duration_seconds, Some(120));
        // the grammar path asks for the same song under upstream's keys
        assert_eq!(draft_schema(&["lyrics", "style"])["required"], serde_json::json!(["lyrics", "style"]));
    }

    #[test]
    fn a_sectioned_request_says_the_tags_are_fields() {
        let request: AssistRequest = serde_json::from_str(r#"{"target": "lyrics"}"#).expect("a lyrics request needs nothing else");
        let (structured, required) = instructions(&request, AnswerShape::Structure);
        assert_eq!(required, ["lyrics"], "the drafted sheet is still lyrics, whatever the shape");
        assert!(structured.contains("with key: sections"), "the model is told which key to fill: {structured}");
        assert!(structured.contains("Never write the tag inside the text"), "the tag is a field, not a line of its own");
        // and a grammar server is asked for upstream's string, word for word
        let (plain, _) = instructions(&request, AnswerShape::Grammar);
        assert!(plain.contains("Answer with ONLY a JSON object with key: lyrics."), "the grammar path is upstream's");
        assert!(!plain.contains("with key: sections"), "a grammar server is never told to fill sections");
    }

    #[test]
    fn a_refusal_is_quoted_and_a_broken_draft_is_not() {
        let error = anyhow!("the assistant returned no JSON object");
        let refused = unreadable_answer("The request was rejected because it was considered high risk", &error);
        assert!(refused.contains("considered high risk"), "the service's own reason reaches the window: {refused}");
        assert!(refused.starts_with("the assistant returned no JSON object"), "{refused}");
        // a draft that arrives with a brace but breaks its shape is not quoted
        let broken = unreadable_answer("{\"lyrics\": ", &error);
        assert_eq!(broken, "the assistant returned no JSON object");
        assert_eq!(unreadable_answer("   ", &error), "the assistant returned no JSON object");
        // one line, however long the refusal was
        let long = unreadable_answer(&"很抱歉，".repeat(200), &error);
        assert!(!long.contains('\n'));
    }

    #[test]
    fn every_target_names_a_length_limit() {
        // Ollama generates without end when a request names none.
        for target in [AssistTarget::All, AssistTarget::Lyrics, AssistTarget::Style, AssistTarget::Score, AssistTarget::Transcript, AssistTarget::Sheet] {
            let body = super::fit_to_local_task(serde_json::json!({}), target);
            assert_eq!(body["max_tokens"].as_u64(), Some(u64::from(super::max_tokens_for(target))));
        }
    }

    #[test]
    fn section_tags_go_and_the_words_stay() {
        let sheet = "[Verse 1]\nСреди связок\n[x] в горле\n\n[Chorus]\nНо настала пора";
        assert_eq!(without_section_tags(sheet), "Среди связок\n[x] в горле\n\nНо настала пора");
    }

    #[test]
    fn a_sheet_is_cut_where_the_sections_start() {
        let lines = ["Шёл я как-то по лесу,", "Шёл по грибы", "И тут раз", "И тут два", "Конец"];
        // the answer skips line 1, starts two sections at line 2 and none at
        // line 4: the first start wins, the sheet begins at line 1, and every
        // line stays, once, in order
        let answer = r#"{"sections": [{"kind": "verse", "from": 2, "to": 2}, {"kind": "chorus", "from": 2, "to": 3}, {"kind": "verse", "from": 3, "to": 3}, {"kind": "outro", "from": 5, "to": 5}]}"#;
        assert_eq!(
            sheet_in_sections(answer, &lines).as_deref(),
            Some("[Verse 1]\nШёл я как-то по лесу,\nШёл по грибы\n\n[Verse 2]\nИ тут раз\nИ тут два\n\n[Outro]\nКонец")
        );
        assert_eq!(sheet_in_sections(r#"{"sections": []}"#, &lines), None);
        assert_eq!(numbered_lines(&lines[..2]), "1. Шёл я как-то по лесу,\n2. Шёл по грибы");
        assert_eq!(numbered_lines(&["Ой, да!", "Куплет", "ой да"]), "1. Ой, да! [x2]\n2. Куплет\n3. ой да [x2]");
    }

    fn request(target: AssistTarget) -> AssistRequest {
        AssistRequest {
            target,
            description: "a night drive synth pop song".into(),
            instruction: String::new(),
            lyrics: "[Verse 1]\nneon".into(),
            style: "synth pop, female vocal, 110 BPM".into(),
            abc: "X:1\nM:4/4\nL:1/16\nK:C\nV: Vocal\nc4d4e4f4|".into(),
            duration_seconds: 90.0,
            locale: String::new(),
        }
    }

    #[test]
    fn every_target_declares_the_fields_it_writes() {
        assert_eq!(instructions(&request(AssistTarget::Lyrics), AnswerShape::Grammar).1, &["lyrics"]);
        assert_eq!(instructions(&request(AssistTarget::Style), AnswerShape::Grammar).1, &["style"]);
        assert_eq!(instructions(&request(AssistTarget::Score), AnswerShape::Grammar).1, &["abc"]);
        assert_eq!(instructions(&request(AssistTarget::All), AnswerShape::Grammar).1, &["lyrics", "style"]);
    }

    #[test]
    fn the_style_contract_reaches_the_request_that_goes_out() {
        let (system, _) = instructions(&request(AssistTarget::All), AnswerShape::Grammar);
        assert!(system.contains("verbatim"));
        assert!(system.contains("[Verse 1]"));
        assert!(system.contains("style prompt YuE2 reads"));
    }

    #[test]
    fn a_whole_song_prompt_carries_official_references() {
        let mut metal = request(AssistTarget::All);
        metal.description = "heavy metal song with screamed vocals".into();
        metal.style = String::new();
        let (system, _) = instructions(&metal, AnswerShape::Grammar);
        assert!(system.contains("Reference requests from the official YuE2 demo"));
        assert!(system.len() < 20_000, "the prompt grew to {} characters", system.len());
    }

    #[test]
    fn a_score_edit_sends_the_score_and_asks_for_the_whole_revision() {
        let message = user_message(&request(AssistTarget::Score));
        assert!(message.contains("Current score:"));
        assert!(message.contains("K:C"));
        let (system, _) = instructions(&request(AssistTarget::Score), AnswerShape::Grammar);
        assert!(system.contains("keep every other bar of both voices note for note"));
        assert!(system.contains("Native chord qualities only"));
    }

    #[test]
    fn a_score_answer_must_be_abc() {
        assert!(parse_draft("{\"abc\": \"just some words about music\"}", &["abc"]).is_err());
        let draft = parse_draft("{\"abc\": \"X:1\\nK:C\\nc4|\"}", &["abc"]).unwrap();
        assert!(draft.abc.unwrap().starts_with("X:1"));
    }

    #[test]
    fn the_other_half_of_the_song_travels_as_context() {
        let lyrics_message = user_message(&request(AssistTarget::Lyrics));
        assert!(lyrics_message.contains("synth pop, female vocal"));
        assert!(lyrics_message.contains("90 seconds"));
        assert!(user_message(&request(AssistTarget::Style)).contains("[Verse 1]"));
    }

    #[test]
    fn a_style_edit_starts_from_the_style_the_user_wrote() {
        let message = user_message(&request(AssistTarget::Style));
        assert!(message.contains("synth pop, female vocal, 110 BPM"));
        assert!(message.contains("keep it, build around it"));
        let blank = AssistRequest { style: String::new(), description: String::new(), ..request(AssistTarget::Style) };
        assert!(user_message(&blank).contains("describe a sound that fits the lyrics"));
    }

    #[test]
    fn a_short_field_has_a_ceiling_so_a_model_cannot_loop_in_it() {
        let schema = draft_schema(&["style"]);
        assert_eq!(schema["properties"]["title"]["maxLength"], 80);
        assert_eq!(schema["properties"]["style"]["maxLength"], 500);
        assert_eq!(schema["properties"]["cover_prompt"]["maxLength"], 300);
        assert!(schema["properties"]["lyrics"].get("maxLength").is_none());
    }

    #[test]
    fn the_lyrics_follow_the_language_of_the_request() {
        let mut russian = request(AssistTarget::All);
        russian.description = "панк-рок про ёжика в бункере".into();
        let (system, _) = instructions(&russian, AnswerShape::Grammar);
        assert!(system.contains("language the user wrote their request in"));
        assert!(system.contains("write ё as ё"));
        assert!(!system.contains("combining acute"), "YuE2 has no pronunciation channel");
    }

    #[test]
    fn the_users_rules_for_the_task_and_the_words_to_avoid_come_last() {
        let rules = OwnRules { song: Some("Write about the sea.".into()), style: None, lyrics: Some("  First person, past tense.  ".into()) };
        let (system, _) = instructions(&request(AssistTarget::Lyrics), AnswerShape::Grammar);
        let prompt = with_own_rules(system.clone(), AssistTarget::Lyrics, &rules, Some("neon\ncity lights, echo"));
        assert!(prompt.starts_with(&system));
        assert!(prompt.contains("THE USER'S OWN RULES") && prompt.contains("First person, past tense.") && !prompt.contains("Write about the sea."));
        assert!(prompt.ends_with("NEVER WRITE THESE WORDS OR PHRASES, nor their forms: neon, city lights, echo."));
        assert_eq!(with_own_rules(system.clone(), AssistTarget::Style, &rules, None), system, "no rules for the style, no words: the prompt as it was");
        assert_eq!(with_own_rules(system.clone(), AssistTarget::Sheet, &rules, Some("neon")), system, "laying out keeps the words");
    }

    #[test]
    fn a_locale_sets_the_fallback_language_of_the_lyrics() {
        assert_eq!(locale_language("zh"), Some("Mandarin Chinese"));
        assert_eq!(locale_language("zh-CN"), Some("Mandarin Chinese"));
        assert_eq!(locale_language("en"), Some("English"));
        assert_eq!(locale_language(""), None);
        assert_eq!(locale_language("xx"), None);

        // a Chinese studio's autogen falls back to Chinese, not Russian (#198)
        let mut chinese = request(AssistTarget::All);
        chinese.locale = "zh".into();
        let (system, _) = instructions(&chinese, AnswerShape::Grammar);
        assert!(system.contains("Mandarin Chinese"));
        assert!(system.contains("does not make clear which language"));

        // the lyrics-only wand gets the same fallback
        let lyrics_only = AssistRequest { target: AssistTarget::Lyrics, ..chinese.clone() };
        assert!(instructions(&lyrics_only, AnswerShape::Grammar).0.contains("Mandarin Chinese"));

        // no locale, no fallback note
        assert!(!instructions(&request(AssistTarget::All), AnswerShape::Grammar).0.contains("does not make clear which language"));

        // the style and score targets write no fresh lyrics, so no fallback
        let style = AssistRequest { target: AssistTarget::Style, ..chinese.clone() };
        assert!(!instructions(&style, AnswerShape::Grammar).0.contains("does not make clear which language"));
        let score = AssistRequest { target: AssistTarget::Score, ..chinese };
        assert!(!instructions(&score, AnswerShape::Grammar).0.contains("does not make clear which language"));
    }

    #[test]
    fn a_chinese_locale_names_mandarin_and_the_chinese_instruments() {
        // The style contract's Mandarin example also names guzheng, so the
        // rule's own wording is what tells us the rule was added.
        const RULE: &str = "A Chinese song is not a Western arrangement";
        let mut chinese = request(AssistTarget::All);
        chinese.locale = "zh-CN".into();
        let system = instructions(&chinese, AnswerShape::Grammar).0;
        assert!(system.contains("opens with \"Mandarin\""));
        assert!(system.contains("guzheng, erhu, dizi, pipa, suona, guqin"));
        assert!(system.contains(RULE));
        // the style-only wand keeps the Mandarin tag too
        let style = AssistRequest { target: AssistTarget::Style, ..chinese.clone() };
        assert!(instructions(&style, AnswerShape::Grammar).0.contains("opens with \"Mandarin\""));
        // a score edit writes no words, so no note
        let score = AssistRequest { target: AssistTarget::Score, ..chinese };
        assert!(!instructions(&score, AnswerShape::Grammar).0.contains(RULE));
        // an English studio is unaffected
        assert!(!instructions(&request(AssistTarget::All), AnswerShape::Grammar).0.contains(RULE));
    }

    #[test]
    fn a_chinese_locale_names_the_mode_the_techniques_and_the_rhyme_classes() {
        let mut chinese = request(AssistTarget::All);
        chinese.locale = "zh".into();
        let system = instructions(&chinese, AnswerShape::Grammar).0;
        assert!(system.contains("pentatonic"));
        assert!(system.contains("opera-style vocal delivery"));
        assert!(system.contains("pipa tremolo"));
        assert!(system.contains("一七辙"));
        assert!(system.contains("fall on short notes"));

        // a style-only rewrite gets the style half and no lyric rules: it writes no words
        let style = AssistRequest { target: AssistTarget::Style, ..chinese.clone() };
        let style_system = instructions(&style, AnswerShape::Grammar).0;
        assert!(style_system.contains("pentatonic"));
        assert!(!style_system.contains("一七辙"));

        // an English studio is told none of it
        let english = instructions(&request(AssistTarget::All), AnswerShape::Grammar).0;
        assert!(!english.contains("一七辙"));
        assert!(!english.contains("opera-style vocal delivery"));
    }

    #[test]
    fn cantonese_is_named_and_keeps_its_own_words() {
        assert_eq!(locale_language("yue"), Some("Cantonese"));
        assert_eq!(locale_language("yue-HK"), Some("Cantonese"));

        let mut cantonese = request(AssistTarget::All);
        cantonese.locale = "yue".into();
        let system = instructions(&cantonese, AnswerShape::Grammar).0;
        assert!(system.contains("Cantonese"));
        assert!(system.contains("Traditional Chinese characters"));
        assert!(!system.contains("opens with \"Mandarin\""), "Cantonese is not Mandarin");
        assert!(!instructions(&request(AssistTarget::All), AnswerShape::Grammar).0.contains("Traditional Chinese characters"));
    }

    #[test]
    fn a_chinese_brief_gets_the_chinese_rules_in_an_english_studio() {
        let mut chinese = request(AssistTarget::All);
        chinese.locale = "en".into();
        chinese.description = "国风，古筝，戏腔，女声，抒情慢歌".into();
        chinese.style = "Mandarin, guofeng national trend ballad, guzheng glissando, dizi and erhu, 76 BPM".into();
        let system = instructions(&chinese, AnswerShape::Grammar).0;
        assert!(system.contains("guzheng"), "the instrument rule follows the song, not the UI language");
        assert!(system.contains("一七辙"), "Chinese lyric prosody follows it too");
        assert!(system.contains("Keep my style as written"));
        assert!(system.contains("Never swap a Chinese element for a Western equivalent"));

        // every target that writes a style keeps the written style
        let style = AssistRequest { target: AssistTarget::Style, ..chinese.clone() };
        assert!(instructions(&style, AnswerShape::Grammar).0.contains("Keep my style as written"));
        let lyrics = AssistRequest { target: AssistTarget::Lyrics, ..chinese.clone() };
        assert!(instructions(&lyrics, AnswerShape::Grammar).0.contains("一七辙"));
    }

    #[test]
    fn chinese_style_words_alone_count_as_a_chinese_song() {
        let mut chinese = request(AssistTarget::Style);
        chinese.locale = "en".into();
        chinese.description = String::new();
        chinese.instruction = "guofeng, guzheng, opera-style vocal".into();
        let system = instructions(&chinese, AnswerShape::Grammar).0;
        assert!(system.contains("guzheng"));
        assert!(system.contains("Keep my style as written"));
    }

    #[test]
    fn an_english_brief_never_gains_the_chinese_rules() {
        let mut english = request(AssistTarget::All);
        english.locale = "en".into();
        english.description = "a night drive synth pop song".into();
        english.lyrics = "[Verse 1]\nneon".into();
        let system = instructions(&english, AnswerShape::Grammar).0;
        assert!(!system.contains("一七辙"));
        assert!(!system.contains("opens with \"Mandarin\""));
        assert!(!system.contains("Keep my style as written"));
        assert!(!system.contains("Traditional Chinese characters"));
    }

    #[test]
    fn dropping_the_chinese_words_drops_the_rules_again() {
        let mut chinese = request(AssistTarget::All);
        chinese.locale = "en".into();
        chinese.description = "国风，古筝，戏腔".into();
        chinese.style = "Mandarin, guofeng national trend ballad, guzheng glissando, 76 BPM".into();
        assert!(instructions(&chinese, AnswerShape::Grammar).0.contains("一七辙"));

        // the same request with the Chinese brief and Chinese style words removed
        chinese.description = "a night drive synth pop song".into();
        chinese.style = "synth pop, female vocal, 110 BPM".into();
        let system = instructions(&chinese, AnswerShape::Grammar).0;
        assert!(!system.contains("一七辙"));
        assert!(!system.contains("Keep my style as written"));
    }

    #[test]
    fn a_cantonese_brief_keeps_cantonese_in_an_english_studio() {
        let mut cantonese = request(AssistTarget::All);
        cantonese.locale = "en".into();
        cantonese.description = "粤语，古筝，慢板情歌".into();
        let system = instructions(&cantonese, AnswerShape::Grammar).0;
        assert!(system.contains("Traditional Chinese characters"));
        assert!(!system.contains("opens with \"Mandarin\""), "Cantonese is not Mandarin");
        assert!(system.contains("Keep my style as written"));
    }

    #[test]
    fn a_language_the_person_chose_outranks_the_chinese_words_in_the_brief() {
        // the simple-mode writer appends this when English is picked
        let mut english = request(AssistTarget::All);
        english.locale = "en".into();
        english.instruction = "国风，古筝，戏腔，长安月色\n\nWrite the sung lyrics in English and name that vocal language first in the style.".into();
        assert_eq!(chosen_language(&english), Some("English"));
        let system = instructions(&english, AnswerShape::Grammar).0;
        assert!(!system.contains("一七辙"), "English lyrics need no Chinese prosody");
        assert!(!system.contains("A Chinese song is not a Western arrangement"));
        assert!(!system.contains("Keep my style as written"));
        assert!(system.contains("The vocal language the request names wins"));
        assert!(system.contains("shows the order of descriptors, not a language to copy"));

        let mut cantonese = english.clone();
        cantonese.instruction = cantonese.instruction.replace("in English", "in Cantonese");
        assert_eq!(chosen_language(&cantonese), Some("Cantonese"));
        let cantonese_system = instructions(&cantonese, AnswerShape::Grammar).0;
        assert!(cantonese_system.contains("Traditional Chinese characters"));
        assert!(!cantonese_system.contains("The vocal language the request names wins"));
    }

    #[test]
    fn a_chosen_mandarin_still_gets_the_chinese_rules() {
        let mut mandarin = request(AssistTarget::All);
        mandarin.locale = "en".into();
        mandarin.instruction = "Write the sung lyrics in Mandarin and name that vocal language first in the style.".into();
        assert_eq!(chosen_language(&mandarin), Some("Mandarin Chinese"));
        let system = instructions(&mandarin, AnswerShape::Grammar).0;
        assert!(system.contains("一七辙"));
        assert!(system.contains("guzheng, erhu, dizi, pipa, suona, guqin"));
        assert!(!system.contains("The vocal language the request names wins"));
    }

    #[test]
    fn an_unrecognised_language_instruction_falls_back_to_the_brief() {
        let mut chinese = request(AssistTarget::All);
        chinese.locale = "en".into();
        chinese.instruction = "国风，古筝\n\nWrite the sung lyrics in Klingon and name that vocal language first in the style.".into();
        assert_eq!(chosen_language(&chinese), None);
        assert!(instructions(&chinese, AnswerShape::Grammar).0.contains("一七辙"));
    }

    #[test]
    fn a_style_that_contradicts_the_chosen_language_is_corrected() {
        let mut english = request(AssistTarget::All);
        english.instruction = "国风，古筝\n\nWrite the sung lyrics in English and name that vocal language first in the style.".into();
        let chosen = chosen_style_language(&english);
        assert_eq!(chosen, Some("English"));
        let mut draft = parse_draft(r#"{"lyrics": "[Verse 1]\nneon", "style": "Mandarin, guofeng national trend ballad, guzheng glissando, 76 BPM"}"#, &["lyrics", "style"]).unwrap();
        align_style_language(&mut draft, chosen);
        assert_eq!(draft.style.as_deref(), Some("English, guofeng national trend ballad, guzheng glissando, 76 BPM"));
        assert_eq!(draft.lyrics.as_deref(), Some("[Verse 1]\nneon"));

        // already right, no language chosen, or no leading language: untouched
        let mut right = draft.clone();
        align_style_language(&mut right, chosen);
        assert_eq!(right.style, draft.style);
        let mut none = draft.clone();
        none.style = Some("Mandarin, guofeng, 76 BPM".into());
        align_style_language(&mut none, None);
        assert_eq!(none.style.as_deref(), Some("Mandarin, guofeng, 76 BPM"));
        let mut no_language = draft.clone();
        no_language.style = Some("guofeng ballad, guzheng, 76 BPM".into());
        align_style_language(&mut no_language, chosen);
        assert_eq!(no_language.style.as_deref(), Some("guofeng ballad, guzheng, 76 BPM"));

        // Cantonese chosen, Mandarin answered
        let mut cantonese = english.clone();
        cantonese.instruction = cantonese.instruction.replace("in English", "in Cantonese");
        let mut draft = draft.clone();
        draft.style = Some("Mandarin, guofeng, 76 BPM".into());
        align_style_language(&mut draft, chosen_style_language(&cantonese));
        assert_eq!(draft.style.as_deref(), Some("Cantonese, guofeng, 76 BPM"));
    }

    #[test]
    fn the_written_style_rule_needs_a_written_style() {
        let mut chinese = request(AssistTarget::Style);
        chinese.locale = "zh".into();
        chinese.style = String::new();
        assert!(!instructions(&chinese, AnswerShape::Grammar).0.contains("Keep my style as written"));
        chinese.style = "Mandarin, guofeng, guzheng, 76 BPM".into();
        assert!(instructions(&chinese, AnswerShape::Grammar).0.contains("Keep my style as written"));
    }

    #[test]
    fn the_duet_rules_arrive_only_for_two_voices() {
        let mut solo = request(AssistTarget::All);
        solo.style = String::new();
        solo.lyrics = String::new();
        assert!(!instructions(&solo, AnswerShape::Grammar).0.contains("Two voices:"));
        let mut duet = solo.clone();
        duet.description = "дуэт мужского и женского голоса, поп-баллада".into();
        let duet_system = instructions(&duet, AnswerShape::Grammar).0;
        assert!(duet_system.contains("Two voices:"));
        assert!(!duet_system.contains("[Male Vocals]"), "YuE2 has no singer tags");
    }

    #[test]
    fn json_survives_a_code_fence_and_lines_as_a_list() {
        let draft = parse_draft("Sure!\n```json\n{\"lyrics\": [\"[Verse 1]\", \"line\"], \"style\": \"pop\"}\n```", &["lyrics", "style"]).unwrap();
        assert_eq!(draft.lyrics.unwrap(), "[Verse 1]\nline");
        assert!(parse_draft("{\"lyrics\": \"x\"}", &["style"]).is_err());
        assert!(parse_draft("no json here", &["lyrics"]).is_err());
    }

    #[test]
    fn thinking_is_taken_out_of_an_answer() {
        assert_eq!(without_thinking("<think>plan it</think>\n{\"style\": \"rock\"}"), "{\"style\": \"rock\"}");
        // the template opened the block, the model closed it
        assert_eq!(without_thinking("I need to write a style first.\n</think>\nindie rock, 120 BPM"), "indie rock, 120 BPM");
        assert_eq!(without_thinking("indie rock <think>and then"), "indie rock");
        assert_eq!(without_thinking("<|channel>thought ok<channel|>answer"), "answer");
        assert_eq!(without_thinking("Thinking Process: weigh it\n---\nfolk pop"), "folk pop");
        assert_eq!(without_thinking("plain answer"), "plain answer");
        let response = serde_json::json!({ "choices": [{ "message": { "content": "<think>only thoughts</think>", "reasoning_content": "the answer" } }] });
        assert_eq!(content_of(&response).unwrap(), "the answer");
    }

    #[test]
    fn an_answer_that_arrives_as_reasoning_is_still_an_answer() {
        let response = serde_json::json!({ "choices": [{ "message": { "content": "", "reasoning_content": "{\"lyrics\": \"[Verse]\"}" } }] });
        assert_eq!(content_of(&response).unwrap(), "{\"lyrics\": \"[Verse]\"}");
        assert!(content_of(&serde_json::json!({ "choices": [{ "message": { "content": "  " } }] })).is_err());
    }

    #[test]
    fn a_model_that_published_nothing_gets_the_studio_s_own_warmth() {
        assert_eq!(chat_body_constrained("m", "s", "u", None, None, None)["temperature"], serde_json::json!(0.8));
        let published = serde_json::json!({ "temperature": 0.6 });
        assert_eq!(chat_body_constrained("m", "s", "u", None, Some(&published), None)["temperature"], serde_json::json!(0.6));
    }

    #[test]
    fn reasoning_is_only_asked_of_models_that_take_it() {
        assert_eq!(chat_body_constrained("m", "s", "u", Some("high"), None, None)["reasoning"], serde_json::json!({ "effort": "high", "exclude": true }));
        assert!(chat_body_constrained("m", "s", "u", Some("off"), None, None).get("reasoning").is_none());
    }

    #[test]
    fn the_schema_asks_for_content_not_just_a_key() {
        let schema = draft_schema(&["abc"]);
        assert_eq!(schema["properties"]["abc"]["minLength"], 20);
        assert_eq!(schema["required"][0], "abc");
    }

    #[test]
    fn the_chinese_guide_carries_every_rule_the_studio_s_assistant_gets() {
        let guide = writing_guide("chinese").expect("a chinese guide");
        assert!(guide.contains("guzheng, erhu, dizi, pipa, suona, guqin"));
        assert!(guide.contains("一七辙"));
        assert!(guide.contains("Traditional Chinese characters"));
        assert!(guide.contains("Keep my style as written"));
        assert!(guide.contains("song and lyrics guides"));
        assert!(GUIDE_TOPICS.iter().any(|(topic, _)| *topic == "chinese"));
        assert!(!guide.contains("score: the complete revised ABC score"));
        assert!(!guide.contains("The vocal language the request names wins"));
    }

    #[test]
    fn chinese_rules_stay_out_of_the_language_neutral_guides() {
        for topic in ["song", "style", "lyrics", "score", "transcript", "sections"] {
            let guide = writing_guide(topic).unwrap();
            assert!(!guide.contains("一七辙"), "{topic} gained the Chinese rhyme classes");
            assert!(!guide.contains("Keep my style as written"), "{topic} gained the Chinese style rule");
        }
    }

    #[test]
    fn chinese_words_in_a_written_style_become_the_engine_s_tags() {
        let style = "Mandarin, guofeng national trend ballad, expressive female vocal,古筝和笛子, soft strings, Chinese pentatonic melody, poetic imagery, elegant restraint, 68 BPM";
        let answer = serde_json::json!({ "style": style, "lyrics": "[Verse 1]\n江畔月色" }).to_string();
        let mut draft = parse_draft(&answer, &["style", "lyrics"]).unwrap();
        align_style_language(&mut draft, None);
        let fixed = draft.style.as_deref().unwrap();
        assert!(!fixed.chars().any(is_han), "the style still has Chinese characters: {fixed}");
        assert!(fixed.contains("guzheng and dizi"), "{fixed}");
        assert!(fixed.starts_with("Mandarin, "));
        assert!(fixed.ends_with("68 BPM"));
        assert_eq!(draft.lyrics.as_deref(), Some("[Verse 1]\n江畔月色"));

        let with_unknown = serde_json::json!({ "style": "Mandarin, 古筝, 雨落在青石板上, 76 BPM", "lyrics": "[Verse 1]\n月色" }).to_string();
        let mut draft = parse_draft(&with_unknown, &["style", "lyrics"]).unwrap();
        align_style_language(&mut draft, Some("Cantonese"));
        let fixed = draft.style.as_deref().unwrap();
        assert_eq!(fixed, "Cantonese, guzheng, 76 BPM");
    }

    #[test]
    fn a_style_already_written_in_english_keeps_its_descriptors() {
        let style = "Mandarin, guofeng, guzheng glissando, 76 BPM";
        let answer = serde_json::json!({ "style": style, "lyrics": "[Verse 1]\n月色" }).to_string();
        let mut draft = parse_draft(&answer, &["style", "lyrics"]).unwrap();
        align_style_language(&mut draft, None);
        assert_eq!(draft.style.as_deref(), Some(style));
        align_style_language(&mut draft, Some("English"));
        assert_eq!(draft.style.as_deref(), Some("English, guofeng, guzheng glissando, 76 BPM"));
    }
}
