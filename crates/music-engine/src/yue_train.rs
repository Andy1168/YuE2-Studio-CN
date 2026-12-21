//! How YuE2 adapters are trained: the weights the trainer needs, the stages it
//! runs and what they print.
//!
//! The trainer is HOT-Step's `ace-train`, built from a pinned commit and
//! shipped as `music-train`. This module knows only YuE2's side of it - which
//! files, which subcommands with which arguments, how a checkpoint looks - so
//! the studio's training page stays the same for every engine and another
//! engine brings a recipe of its own.
//!
//! A dataset reaches the trainer as a folder of 48 kHz WAV files, each with a
//! `<stem>.txt` sidecar (`caption:`, `is_instrumental:`, `lyrics:` last) and a
//! `<stem>.yue2.txt` holding the one-line style the planner is prompted with.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Video memory a run of the default recipe needs, in GB: the INT8 ConvRot
/// base, the LoKr factors with Prodigy's state and the activations of a
/// ten-second window.
pub const MIN_VRAM_GB: u32 = 11;

/// The Hugging Face repository and commit the training weights come from.
pub const WEIGHTS_REPOSITORY: &str = "scragnog/YuE2-GGUF";
pub const WEIGHTS_REVISION: &str = "eb7de0903bf4dfbd14a2384ae0c0d14150cfa2c7";

/// One file of the training pack, stored flat in the training models folder.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct TrainingFile {
    pub id: &'static str,
    pub label: &'static str,
    /// The path inside the repository.
    pub source: &'static str,
    /// The name it is stored under, the one the trainer looks for.
    pub file: &'static str,
    pub bytes: u64,
}

pub const TRAINING_FILES: &[TrainingFile] = &[
    TrainingFile {
        id: "yue2-convrot-base",
        label: "YuE2 base for training (INT8 ConvRot)",
        source: "checkpoints/yue2_3b_int8_convrot.safetensors",
        file: "yue2_3b_int8_convrot.safetensors",
        bytes: 3_960_938_800,
    },
    TrainingFile {
        id: "yue2-vae-encoder",
        label: "YuE2 VAE with its encoder",
        source: "yue2-vae-standard-f32.gguf",
        file: "yue2-vae-standard-f32.gguf",
        bytes: 530_348_768,
    },
    TrainingFile {
        id: "yue2-semantic-tokenizer",
        label: "Semantic tokenizer",
        source: "yue2-tok-f16.gguf",
        file: "yue2-tok-f16.gguf",
        bytes: 1_211_632_224,
    },
    TrainingFile {
        id: "yue2-sheetsage",
        label: "SheetSage2 score transcriber",
        source: "sheetsage2-f16.gguf",
        file: "sheetsage2-f16.gguf",
        bytes: 1_360_020_736,
    },
    TrainingFile {
        id: "yue2-lyric-aligner",
        label: "MMS forced aligner (lyric timing)",
        source: "mms-fa/mms-fa-f32.gguf",
        file: "mms-fa-f32.gguf",
        bytes: 1_261_892_736,
    },
];

pub fn training_file_url(file: &TrainingFile) -> String {
    format!("https://huggingface.co/{WEIGHTS_REPOSITORY}/resolve/{WEIGHTS_REVISION}/{}", file.source)
}

/// What a run is asked to do.
#[derive(Debug, Clone)]
pub struct TrainingInputs {
    /// The folder of WAV files and sidecars.
    pub audio: PathBuf,
    /// The training models folder, holding [`TRAINING_FILES`].
    pub models: PathBuf,
    /// The selected ConvRot Safetensors, independent of the shared pack.
    pub checkpoint: PathBuf,
    /// A YuE2 GGUF the studio already has, read for its text tokenizer.
    pub tokenizer: PathBuf,
    /// The decoder adapter every render merges, frozen under the LoRA so it
    /// trains on the decoder it will be heard through.
    pub companion: PathBuf,
    /// The run's own folder; every stage writes below it.
    pub run: PathBuf,
    /// Holds `<song>/vocals.wav` for every song with lyrics, the audio the
    /// lyric timing is aligned against.
    pub vocals: PathBuf,
    pub trigger: String,
    pub recipe: Recipe,
}

/// What a run is asked for.
///
/// The default method is HOT-Step's base-matched recipe (its training page
/// since 2026-09-27): the adapter is trained the way the YuE2 report says the
/// base was - AdamW at 1e-4 with the report's betas, several songs per
/// update, cosine to a floor, the planner's loss on the tokens it generates
/// at a quarter weight, prompt dropout, the decoder on 60 s crops, a dim-128
/// LoKr - with no KL stop and no lyric timing. `fast`, `balanced` and
/// `thorough` are its three sizes, each a fixed recipe. `tuned` is the recipe before it (KL stop, Prodigy, lyric
/// timing), kept as it was so a run can go back to it; the fields from `stop`
/// to `cursor_weight` are that recipe's.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Recipe {
    /// `fast`, `balanced`, `thorough` or `tuned`. A run saved before there
    /// was a choice was trained the tuned way.
    #[serde(default = "tuned_preset")]
    pub preset: String,
    /// `kl`: stop once the planner has moved `target_kl` from the base model,
    /// `steps` a cap; `epochs`: train `epochs` passes over the songs.
    pub stop: String,
    /// One epoch is one pass over the dataset: a step trains one song.
    pub epochs: u32,
    /// A cap: with `target_kl` the run usually stops well before it.
    pub steps: u32,
    pub save_every: u32,
    pub seed: u32,
    /// Stop once the planner's KL to the base model, averaged over 20 steps,
    /// reaches this; 0 trains every step.
    pub target_kl: f64,
    /// `lokr` or `lora`.
    pub adapter: String,
    pub rank: u32,
    pub alpha: f64,
    pub lokr_dim: u32,
    pub lokr_factor: u32,
    /// `prodigy` finds its own step size; `adamw` uses `learning_rate`.
    pub optimizer: String,
    pub learning_rate: f64,
    /// The planner's share of the rate: likeness lives in the renderer, and a
    /// planner at the full rate memorises the songs.
    pub planner_lr_scale: f64,
    /// Supervises where each lyric line is sung, aligned on the vocals.
    pub lyric_timing: bool,
    pub cursor_weight: f64,
    /// The planner trains on the first `ar_crop_frames` frames of each song
    /// (25 frames a second); 0 trains the whole song. A shorter window fits
    /// cards under the 11 GB the trainer asks for; it needs lyric timing off.
    pub ar_crop_frames: u32,
    /// Songs per optimizer update: the method's size, 1 under `tuned`.
    #[serde(default = "one")]
    pub grad_accum: u32,
    /// Warmup updates, fixed when the run starts so a continuation keeps them.
    pub warmup: u32,
}

fn tuned_preset() -> String {
    "tuned".into()
}

fn one() -> u32 {
    1
}

/// The base-matched sizes, as HOT-Step's presets since 2026-09-29: updates,
/// songs per update, checkpoint every. Ten checkpoints each.
pub const PRESETS: [(&str, u32, u32, u32); 3] = [("fast", 100, 4, 10), ("balanced", 200, 4, 20), ("thorough", 300, 8, 30)];

/// The decoder window of a base-matched run, 60 s: HOT-Step's presets crop
/// to it since a blind test scored it level with whole songs.
const BASE_MATCHED_DECODER_CROP: &str = "1500";

/// The adapter every base-matched preset trains: LoKr dim 128, factor 4,
/// alpha 256.
const BASE_MATCHED_LOKR: (u32, u32, f64) = (128, 4, 256.0);

impl Default for Recipe {
    fn default() -> Self {
        Self {
            preset: "balanced".into(),
            stop: "kl".into(),
            epochs: 20,
            steps: 750,
            save_every: 50,
            seed: 42,
            target_kl: 1.4,
            adapter: "lokr".into(),
            rank: 64,
            alpha: 256.0,
            lokr_dim: 64,
            lokr_factor: 4,
            optimizer: "prodigy".into(),
            learning_rate: 2e-4,
            planner_lr_scale: 0.3,
            lyric_timing: true,
            cursor_weight: 0.08,
            ar_crop_frames: 0,
            grad_accum: 4,
            warmup: 0,
        }
    }
}

/// How the training page shows one setting of a recipe. The page renders
/// whatever an engine lists, so each engine brings its own settings; labels
/// and hints are looked up as `trainingField_<key>` and `trainingHint_<key>`.
#[derive(Debug, Clone, Serialize)]
pub struct RecipeField {
    pub key: &'static str,
    /// Fields sharing a group are shown together, under `trainingGroup_<group>`.
    pub group: &'static str,
    pub kind: FieldKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub step: Option<f64>,
    #[serde(skip_serializing_if = "<[_]>::is_empty")]
    pub choices: &'static [&'static str],
    /// Shown only while every present condition holds.
    #[serde(serialize_with = "present_conditions", skip_serializing_if = "no_conditions")]
    pub shown_when: [Option<FieldCondition>; 2],
    /// Greyed out, with `trainingHint_<key>_off`, while another field holds one of these values.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub off_when: Option<FieldCondition>,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FieldKind {
    Number,
    Integer,
    Choice,
    Toggle,
}

#[derive(Debug, Clone, Copy, Serialize)]
pub struct FieldCondition {
    pub field: &'static str,
    pub values: &'static [&'static str],
}

fn no_conditions(conditions: &[Option<FieldCondition>; 2]) -> bool {
    conditions.iter().all(Option::is_none)
}

fn present_conditions<S: serde::Serializer>(conditions: &[Option<FieldCondition>; 2], serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_seq(conditions.iter().flatten())
}

const fn number(key: &'static str, group: &'static str, min: f64, max: f64, step: f64) -> RecipeField {
    RecipeField { key, group, kind: FieldKind::Number, min: Some(min), max: Some(max), step: Some(step), choices: &[], shown_when: [None, None], off_when: None }
}

const fn integer(key: &'static str, group: &'static str, min: f64, max: f64, step: f64) -> RecipeField {
    RecipeField { key, group, kind: FieldKind::Integer, min: Some(min), max: Some(max), step: Some(step), choices: &[], shown_when: [None, None], off_when: None }
}

const fn choice(key: &'static str, group: &'static str, choices: &'static [&'static str]) -> RecipeField {
    RecipeField { key, group, kind: FieldKind::Choice, min: None, max: None, step: None, choices, shown_when: [None, None], off_when: None }
}

const fn toggle(key: &'static str, group: &'static str) -> RecipeField {
    RecipeField { key, group, kind: FieldKind::Toggle, min: None, max: None, step: None, choices: &[], shown_when: [None, None], off_when: None }
}

/// The settings of a YuE2 run, in the order the page shows them.
pub fn recipe_fields() -> Vec<RecipeField> {
    const TUNED: FieldCondition = FieldCondition { field: "preset", values: &["tuned"] };
    let lokr = FieldCondition { field: "adapter", values: &["lokr"] };
    let tuned = |field: RecipeField| RecipeField { shown_when: [Some(TUNED), field.shown_when[0]], ..field };
    vec![
        choice("preset", "stop", &["fast", "balanced", "thorough", "tuned"]),
        tuned(choice("stop", "stop", &["kl", "epochs"])),
        tuned(RecipeField { shown_when: [Some(FieldCondition { field: "stop", values: &["kl"] }), None], ..number("target_kl", "stop", 0.1, 5.0, 0.1) }),
        tuned(RecipeField { shown_when: [Some(FieldCondition { field: "stop", values: &["kl"] }), None], ..integer("steps", "stop", 1.0, 5000.0, 50.0) }),
        tuned(RecipeField { shown_when: [Some(FieldCondition { field: "stop", values: &["epochs"] }), None], ..integer("epochs", "stop", 1.0, 500.0, 1.0) }),
        tuned(integer("save_every", "stop", 1.0, 1000.0, 10.0)),
        integer("seed", "stop", 0.0, 4_294_967_295.0, 1.0),
        tuned(choice("adapter", "adapter", &["lokr", "lora"])),
        tuned(integer("rank", "adapter", 1.0, 512.0, 8.0)),
        tuned(number("alpha", "adapter", 1.0, 1024.0, 8.0)),
        RecipeField { shown_when: [Some(TUNED), Some(lokr)], ..integer("lokr_dim", "adapter", 1.0, 512.0, 8.0) },
        RecipeField { shown_when: [Some(TUNED), Some(lokr)], ..integer("lokr_factor", "adapter", 1.0, 64.0, 1.0) },
        tuned(choice("optimizer", "optimizer", &["prodigy", "adamw"])),
        tuned(RecipeField { off_when: Some(FieldCondition { field: "optimizer", values: &["prodigy"] }), ..number("learning_rate", "optimizer", 0.0, 0.01, 0.00005) }),
        tuned(number("planner_lr_scale", "optimizer", 0.05, 1.0, 0.05)),
        tuned(toggle("lyric_timing", "lyrics")),
        tuned(RecipeField { off_when: Some(FieldCondition { field: "lyric_timing", values: &["false"] }), ..number("cursor_weight", "lyrics", 0.0, 1.0, 0.01) }),
        tuned(integer("ar_crop_frames", "window", 0.0, 15000.0, 500.0)),
    ]
}

impl Recipe {
    /// The recipe the trainer runs for a dataset of `songs`: by epochs, the
    /// steps are the epochs times the songs and nothing stops it earlier.
    pub fn for_songs(&self, songs: usize) -> Recipe {
        let mut recipe = self.clone();
        if let Some((_, updates, songs_per_update, save_every)) = PRESETS.iter().find(|(name, ..)| *name == recipe.preset) {
            recipe.steps = *updates;
            recipe.grad_accum = *songs_per_update;
            recipe.save_every = *save_every;
            recipe.adapter = "lokr".into();
            (recipe.lokr_dim, recipe.lokr_factor, recipe.alpha) = BASE_MATCHED_LOKR;
            recipe.target_kl = 0.0;
            recipe.lyric_timing = false;
            recipe.cursor_weight = 0.0;
            recipe.ar_crop_frames = 0;
            // the base's joint phase warmed up over about 3% of its updates
            recipe.warmup = ((f64::from(*updates) * 0.03).round() as u32).max(1);
            return recipe;
        }
        recipe.grad_accum = 1;
        if recipe.stop == "epochs" {
            recipe.steps = recipe.epochs.saturating_mul(songs.max(1) as u32);
            recipe.target_kl = 0.0;
        }
        recipe
    }

    /// Trained the base-matched way: any method but `tuned`.
    pub fn base_matched(&self) -> bool {
        self.preset != "tuned"
    }

    /// Refuses what the trainer would refuse, before any stage starts.
    pub fn check(&self) -> Result<(), String> {
        if self.steps == 0 || self.save_every == 0 || self.epochs == 0 {
            return Err("steps, epochs and the checkpoint interval must be at least 1".into());
        }
        if self.preset != "tuned" && !PRESETS.iter().any(|(name, ..)| *name == self.preset) {
            return Err(format!("unknown training preset {}", self.preset));
        }
        if self.grad_accum == 0 {
            return Err("songs per update must be at least 1".into());
        }
        if !matches!(self.stop.as_str(), "kl" | "epochs") {
            return Err(format!("unknown stopping rule {}", self.stop));
        }
        if !matches!(self.adapter.as_str(), "lokr" | "lora") {
            return Err(format!("unknown adapter type {}", self.adapter));
        }
        if !matches!(self.optimizer.as_str(), "prodigy" | "adamw") {
            return Err(format!("unknown optimizer {}", self.optimizer));
        }
        let finite = [self.target_kl, self.alpha, self.learning_rate, self.planner_lr_scale, self.cursor_weight].iter().all(|value| value.is_finite());
        if !finite || self.target_kl < 0.0 || self.alpha <= 0.0 || self.learning_rate <= 0.0 || self.planner_lr_scale <= 0.0 || !(0.0..=10.0).contains(&self.cursor_weight) {
            return Err("a recipe number is out of range".into());
        }
        if self.rank == 0 || self.lokr_dim == 0 || self.lokr_factor == 0 {
            return Err("rank, LoKr dimension and factor must be at least 1".into());
        }
        if self.ar_crop_frames > 0 && self.lyric_timing {
            return Err("a planner window needs lyric timing off".into());
        }
        Ok(())
    }
}

/// One trainer invocation.
#[derive(Debug, Clone)]
pub struct TrainingStage {
    /// The stage's name for the interface to translate.
    pub id: &'static str,
    pub args: Vec<OsString>,
}

fn path(value: &Path) -> OsString {
    value.as_os_str().to_owned()
}

/// The training stage's arguments: the prepared songs of `run`, trained by
/// `recipe` into `output`, which the trainer wants new.
fn train_args(checkpoint: &Path, companion: &Path, run: &Path, recipe: &Recipe, output: &Path) -> Vec<OsString> {
    let arg = |text: &str| OsString::from(text);
    let text = |value: &dyn ToString| OsString::from(value.to_string());
    let mut train = vec![
        arg("yue2-joint-train"),
        arg("--checkpoint"),
        path(checkpoint),
    ];
    // Some fine-tunes (including 38-layer FTW) must not be trained with
    // the stock 28-layer decoder adapter. Leave the option out entirely.
    if !companion.as_os_str().is_empty() {
        train.extend([arg("--companion"), path(companion)]);
    }
    train.extend([
        arg("--dataset"),
        path(&run.join("prepared").join("dataset.json")),
        arg("--output"),
        path(output),
        arg("--steps"),
        text(&recipe.steps),
        arg("--save-every"),
        text(&recipe.save_every.max(1)),
        arg("--seed"),
        text(&recipe.seed),
        arg("--device"),
        arg("CUDA0"),
        arg("--rank"),
        text(&recipe.rank),
        arg("--alpha"),
        text(&recipe.alpha),
        arg("--adapter-type"),
        arg(&recipe.adapter),
    ]);
    if recipe.adapter == "lokr" {
        train.extend([arg("--lokr-dim"), text(&recipe.lokr_dim), arg("--lokr-factor"), text(&recipe.lokr_factor)]);
    }
    if recipe.base_matched() {
        // HOT-Step's applyBaseMatchedRecipe: its forced parts and its defaults
        train.extend(
            [
                "--optimizer", "adamw-lm", "--lr", "1e-4", "--weight-decay", "0.1", "--beta1", "0.9", "--beta2", "0.95",
                "--kl-weight", "0", "--caption-dropout", "0", "--abc-dropout", "0.5", "--planner-lr-scale", "1",
                "--lr-schedule", "cosine-floor", "--lr-floor", "0.1", "--ar-loss-weight", "0.25", "--ar-targets", "base",
                "--nar-crop-frames", BASE_MATCHED_DECODER_CROP, "--text-dropout", "0.1", "--lyric-dropout", "0.1", "--both-dropout", "0.1",
                "--cursor-weight", "0",
            ]
            .map(arg),
        );
        train.extend([arg("--warmup"), text(&recipe.warmup.max(1)), arg("--grad-accum"), text(&recipe.grad_accum.max(1))]);
        return train;
    }
    train.extend([
        arg("--optimizer"),
        arg(&recipe.optimizer),
        arg("--planner-lr-scale"),
        text(&recipe.planner_lr_scale),
        arg("--cursor-weight"),
        if recipe.lyric_timing { text(&recipe.cursor_weight) } else { arg("0") },
    ]);
    if recipe.optimizer == "prodigy" {
        train.extend([arg("--prodigy-d0"), arg("1e-6")]);
    } else {
        train.extend([arg("--lr"), text(&recipe.learning_rate)]);
    }
    if recipe.target_kl > 0.0 {
        train.extend([arg("--target-kl"), text(&recipe.target_kl)]);
    }
    if recipe.ar_crop_frames > 0 {
        train.extend([arg("--ar-crop-frames"), text(&recipe.ar_crop_frames)]);
    }
    // On an 8 GB card the decoder trains on whole songs under `tuned`, which made one
    // step take 60-80 s while the planner window took a few seconds. Setting
    // YUE2_NAR_CROP_FRAMES passes the trainer's own decoder window for M2 runs; unset,
    // the tuned recipe is unchanged.
    if let Some(frames) = std::env::var("YUE2_NAR_CROP_FRAMES").ok().and_then(|v| v.trim().parse::<u32>().ok()) {
        if frames > 0 {
            train.extend([arg("--nar-crop-frames"), text(&frames)]);
        }
    }
    train
}

/// A finished or stopped run trained further, up to `recipe.steps`: the
/// trainer picks up the optimizer, the song order and the step count from
/// `resume` and writes the new checkpoints into `output`. The recipe must be
/// the one the run started with; the trainer refuses any other.
pub fn continuation_stage(checkpoint: &Path, companion: &Path, run: &Path, recipe: &Recipe, output: &Path, resume: &Path) -> TrainingStage {
    let mut args = train_args(checkpoint, companion, run, recipe, output);
    args.extend([OsString::from("--resume"), path(resume)]);
    TrainingStage { id: "train", args }
}

/// The checkpoint a run can be continued from: the latest one that kept its
/// optimizer state, with that state's file.
pub fn resume_point(run: &Path) -> Option<(u32, PathBuf)> {
    let mut checkpoints = checkpoint_dirs(run);
    checkpoints.sort_by(|(step_a, dir_a), (step_b, dir_b)| step_b.cmp(step_a)
        .then_with(|| newest(&dir_b.join("optimizer.resume")).cmp(&newest(&dir_a.join("optimizer.resume")))));
    checkpoints.into_iter().find_map(|(step, dir)| {
        let state = dir.join("optimizer.resume");
        complete_resume_file(&state).then_some((step, state))
    })
}

/// The optimizer state of a specific checkpoint step, when the run saved one.
pub fn checkpoint_resume(run: &Path, step: u32) -> Option<PathBuf> {
    let (_, dir) = checkpoint_dirs(run).into_iter().find(|(candidate, _)| *candidate == step)?;
    let state = dir.join("optimizer.resume");
    complete_resume_file(&state).then_some(state)
}

/// HOT-Step's v1–v3 resume records share a 44-byte header. Catch incomplete
/// writes here without reading gigabytes of moments; the trainer checks the checksum.
fn complete_resume_file(path: &Path) -> bool {
    use std::io::Read;
    let Ok(mut file) = std::fs::File::open(path) else { return false };
    let mut header = [0u8; 44];
    if file.read_exact(&mut header).is_err() || &header[..8] != b"Y2RSUME1" {
        return false;
    }
    let version = u32::from_le_bytes(header[8..12].try_into().unwrap());
    let payload = u64::from_le_bytes(header[12..20].try_into().unwrap());
    let metadata = u64::from_le_bytes(header[20..28].try_into().unwrap());
    (1..=3).contains(&version) && (1..=(16u64 << 30)).contains(&payload) && metadata <= (16 << 20)
        && header[20..28] == header[36..44]
        && file.metadata().is_ok_and(|info| info.len() == 44 + metadata + payload)
}

/// Every `checkpoint-step<N>` folder of a run: the first training writes into
/// `output`, each continuation into an `output-<id>` of its own.
fn checkpoint_dirs(run: &Path) -> Vec<(u32, PathBuf)> {
    let Ok(outputs) = std::fs::read_dir(run) else { return Vec::new() };
    outputs
        .flatten()
        .filter(|entry| entry.file_name().to_str().is_some_and(|name| name == "output" || name.starts_with("output-")))
        .filter_map(|entry| std::fs::read_dir(entry.path()).ok())
        .flat_map(|entries| entries.flatten())
        .filter_map(|entry| Some((entry.file_name().to_str()?.strip_prefix("checkpoint-step")?.parse().ok()?, entry.path())))
        .collect()
}

/// The trainer's stages of a run, in order: latents, semantic codes, lyric
/// timing, scores, the joint dataset, then training. The vocal stems the
/// timing stage reads are the studio's to separate before these start.
pub fn training_stages(inputs: &TrainingInputs) -> Vec<TrainingStage> {
    let models = &inputs.models;
    let cache = inputs.run.join("cache");
    let manifest = cache.join("yue2_preprocess.json");
    let prepared = inputs.run.join("prepared");
    let arg = |text: &str| OsString::from(text);
    let model = |name: &str, file: &str| OsString::from(format!("{name}={}", models.join(file).display()));
    let recipe = &inputs.recipe;
    let train = train_args(&inputs.checkpoint, &inputs.companion, &inputs.run, recipe, &inputs.run.join("output"));
    let mut prepare = vec![
        arg("yue2-prepare-aitk"),
        arg("--legacy-manifest"),
        path(&manifest),
        arg("--checkpoint"),
        path(&inputs.checkpoint),
        arg("--tokenizer"),
        path(&inputs.tokenizer),
        arg("--output"),
        path(&prepared),
        arg("--model"),
        model("vae", TRAINING_FILES[1].file),
        arg("--model"),
        model("semantic", TRAINING_FILES[2].file),
        arg("--model"),
        model("sheetsage", TRAINING_FILES[3].file),
        arg("--lyric-timing"),
        arg(if recipe.lyric_timing { "1" } else { "0" }),
    ];
    if !inputs.trigger.trim().is_empty() {
        prepare.extend([arg("--trigger"), arg(inputs.trigger.trim())]);
    }
    let mut stages = vec![
        TrainingStage {
            id: "latents",
            args: vec![
                arg("yue2-preprocess"),
                arg("--audio"),
                path(&inputs.audio),
                arg("--out"),
                path(&cache),
                arg("--models"),
                path(models),
                arg("--vae"),
                arg("standard"),
                arg("--caption-mode"),
                arg("yue2"),
                // the recordings as mastered: the base was trained on them, and
                // the tuned recipe ran on them before the trainer's -14 LUFS default
                arg("--loudness-lufs"),
                arg("0"),
            ],
        },
        TrainingStage { id: "codes", args: vec![arg("yue2-tokenize"), arg("--manifest"), path(&manifest), arg("--models"), path(models)] },
        TrainingStage {
            id: "align",
            args: vec![
                arg("yue2-align"),
                arg("--manifest"),
                path(&manifest),
                arg("--mmsfa"),
                path(&models.join(TRAINING_FILES[4].file)),
                arg("--stems"),
                path(&inputs.vocals),
            ],
        },
        TrainingStage { id: "scores", args: vec![arg("yue2-sheet"), arg("--manifest"), path(&manifest), arg("--models"), path(models)] },
        TrainingStage { id: "prepare", args: prepare },
        TrainingStage { id: "train", args: train },
    ];
    if !recipe.lyric_timing {
        stages.retain(|stage| stage.id != "align");
    }
    // Score transcription (SheetSage) runs ~5x faster than realtime; a dataset
    // trained without score conditioning may skip it when the studio says so,
    // and prepare then writes empty abc ids.
    if std::env::var("YUE2_SKIP_SCORES").is_ok_and(|value| value == "1" || value.eq_ignore_ascii_case("true")) {
        stages.retain(|stage| stage.id != "scores");
    }
    stages
}

/// The trainer's measurement of a prepared album without training. HOT-Step's
/// GUI calls the same idea Optimise; the shipped `ace-train` CLI has no
/// `optimise` subcommand, but `yue2-joint-train --eval-base-loss` scores every
/// item with the frozen base model and writes [`BASE_LOSS_FILE`] into the
/// output folder. No adapter, optimizer state or gradient is made, so the
/// numbers are available before deciding whether an album is worth a run.
pub const BASE_LOSS_FILE: &str = "base-loss.jsonl";
pub const DIAGNOSTIC_STAGE: &str = "diagnostics";

/// One no-training invocation on a prepared `dataset.json`. `output` must be a
/// folder the trainer may create: it writes [`BASE_LOSS_FILE`] there.
pub fn base_loss_stage(checkpoint: &Path, companion: &Path, dataset: &Path, output: &Path, seed: u32) -> TrainingStage {
    let arg = |text: &str| OsString::from(text);
    TrainingStage {
        id: DIAGNOSTIC_STAGE,
        args: vec![
            arg("yue2-joint-train"),
            arg("--checkpoint"),
            path(checkpoint),
            arg("--companion"),
            path(companion),
            arg("--dataset"),
            path(dataset),
            arg("--output"),
            path(output),
            arg("--eval-base-loss"),
            // no lyric timing: the diagnostic has no alignment to read
            arg("--cursor-weight"),
            arg("0"),
            arg("--device"),
            arg("CUDA0"),
            arg("--seed"),
            OsString::from(seed.to_string()),
        ],
    }
}

/// A checkpoint scored on a held-out prepared dataset with and without its adapter.
pub const ADAPTED_LOSS_FILE: &str = "adapted-loss.jsonl";
pub const EVAL_STAGE: &str = "eval-adapted";

/// One no-training evaluation of a checkpoint on another prepared dataset:
/// scores every item with the frozen base and with the adapter resumed from
/// the checkpoint's optimizer state, writing `adapted-loss.jsonl` into
/// `output` (which must not exist yet). The recipe supplies the adapter
/// shape the checkpoint was trained with; `--steps` and `--save-every` are
/// required by the CLI parser though no step trains.
pub fn eval_adapted_stage(
    checkpoint: &Path,
    companion: &Path,
    manifest: &Path,
    resume: &Path,
    eval_dataset: &Path,
    output: &Path,
    recipe: &Recipe,
    window: u32,
    resume_step: u32,
) -> TrainingStage {
    let arg = |text: &str| OsString::from(text);
    let text = |value: &dyn ToString| OsString::from(value.to_string());
    let mut args = vec![
        arg("yue2-joint-train"),
        arg("--checkpoint"),
        path(checkpoint),
        arg("--companion"),
        path(companion),
        arg("--dataset"),
        path(manifest),
        arg("--resume"),
        path(resume),
        arg("--steps"),
        text(&resume_step),
        arg("--save-every"),
        arg("1"),
        arg("--seed"),
        text(&recipe.seed),
        arg("--rank"),
        text(&recipe.rank),
        arg("--alpha"),
        text(&recipe.alpha),
        arg("--adapter-type"),
        arg(&recipe.adapter),
    ];
    if recipe.adapter == "lokr" {
        args.extend([arg("--lokr-dim"), text(&recipe.lokr_dim), arg("--lokr-factor"), text(&recipe.lokr_factor)]);
    }
    args.extend([
        arg("--eval-adapted"),
        arg("--eval-dataset"),
        path(eval_dataset),
        arg("--eval-nar-window"),
        text(&window),
        arg("--eval-seed"),
        text(&recipe.seed),
        arg("--output"),
        path(output),
        arg("--device"),
        arg("CUDA0"),
        arg("--cursor-weight"),
        arg("0"),
    ]);
    TrainingStage { id: EVAL_STAGE, args }
}

/// One song of an adapted evaluation, both readings at the same window.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EvalAdaptedItem {
    pub id: String,
    pub ar_ce_base: f64,
    pub ar_ce_adapted: f64,
    pub nar_mse_base: f64,
    pub nar_mse_adapted: f64,
    pub ar_tokens: Option<u64>,
    pub window: Option<u64>,
}

/// The held-out mean and its change against the frozen base; negative delta is lower.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct EvalAdaptedSummary {
    pub items: usize,
    pub ar_ce_mean_base: Option<f64>,
    pub ar_ce_mean_adapted: Option<f64>,
    pub nar_mse_mean_base: Option<f64>,
    pub nar_mse_mean_adapted: Option<f64>,
    /// (adapted - base) / base * 100, per cent.
    pub ar_ce_delta_pct: Option<f64>,
    pub nar_mse_delta_pct: Option<f64>,
    pub adapter: Option<String>,
    pub step: Option<u32>,
    pub ar_targets: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct EvalAdaptedReport {
    pub items: Vec<EvalAdaptedItem>,
    pub summary: EvalAdaptedSummary,
}

fn pct_change(base: Option<f64>, adapted: Option<f64>) -> Option<f64> {
    let (base, adapted) = (base?, adapted?);
    (base.abs() > 1e-12).then(|| ((adapted - base) / base) * 100.0)
}

/// Reads the trainer's `adapted-loss.jsonl`. Per-item lines come first and a
/// summary last; when the summary is missing the means are taken over the
/// items written so far so an interrupted evaluation still reports its part.
pub fn eval_adapted_report(text: &str) -> EvalAdaptedReport {
    let number = |value: &serde_json::Value, key: &str| value.get(key).and_then(serde_json::Value::as_f64).filter(|n| n.is_finite());
    let integer = |value: &serde_json::Value, key: &str| value.get(key).and_then(serde_json::Value::as_u64);
    let mut report = EvalAdaptedReport::default();
    for line in text.lines() {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line.trim()) else { continue };
        match value.get("stage").and_then(serde_json::Value::as_str) {
            Some("eval_adapted") => {
                let (Some(ar_ce_base), Some(ar_ce_adapted), Some(nar_mse_base), Some(nar_mse_adapted)) = (
                    number(&value, "ar_ce_base"),
                    number(&value, "ar_ce_adapted"),
                    number(&value, "nar_mse_base"),
                    number(&value, "nar_mse_adapted"),
                ) else { continue };
                report.items.push(EvalAdaptedItem {
                    id: value.get("id").and_then(serde_json::Value::as_str).unwrap_or_default().to_owned(),
                    ar_ce_base,
                    ar_ce_adapted,
                    nar_mse_base,
                    nar_mse_adapted,
                    ar_tokens: integer(&value, "ar_tokens"),
                    window: integer(&value, "window"),
                });
            }
            Some("eval_adapted_summary") => {
                report.summary = EvalAdaptedSummary {
                    items: integer(&value, "items").unwrap_or_default() as usize,
                    ar_ce_mean_base: number(&value, "ar_ce_mean_base"),
                    ar_ce_mean_adapted: number(&value, "ar_ce_mean_adapted"),
                    nar_mse_mean_base: number(&value, "nar_mse_mean_base"),
                    nar_mse_mean_adapted: number(&value, "nar_mse_mean_adapted"),
                    adapter: value.get("adapter").and_then(serde_json::Value::as_str).map(str::to_owned),
                    step: integer(&value, "step").map(|step| step as u32),
                    ar_targets: value.get("ar_targets").and_then(serde_json::Value::as_str).map(str::to_owned),
                    ..EvalAdaptedSummary::default()
                };
            }
            _ => {}
        }
    }
    if report.summary.items == 0 { report.summary.items = report.items.len(); }
    let count = report.items.len() as f64;
    if !report.items.is_empty() {
        let mean = |read: fn(&EvalAdaptedItem) -> f64| report.items.iter().map(read).sum::<f64>() / count;
        if report.summary.ar_ce_mean_base.is_none() { report.summary.ar_ce_mean_base = Some(mean(|item| item.ar_ce_base)); }
        if report.summary.ar_ce_mean_adapted.is_none() { report.summary.ar_ce_mean_adapted = Some(mean(|item| item.ar_ce_adapted)); }
        if report.summary.nar_mse_mean_base.is_none() { report.summary.nar_mse_mean_base = Some(mean(|item| item.nar_mse_base)); }
        if report.summary.nar_mse_mean_adapted.is_none() { report.summary.nar_mse_mean_adapted = Some(mean(|item| item.nar_mse_adapted)); }
    }
    report.summary.ar_ce_delta_pct = pct_change(report.summary.ar_ce_mean_base, report.summary.ar_ce_mean_adapted);
    report.summary.nar_mse_delta_pct = pct_change(report.summary.nar_mse_mean_base, report.summary.nar_mse_mean_adapted);
    report
}

/// One song's distance from the base, as the diagnostic pass reports it.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct BaseLossItem {
    pub id: String,
    /// Frozen planner cross-entropy: how surprised the composer is.
    pub ar_ce: f64,
    /// Frozen decoder flow MSE, averaged over the trainer's noise levels.
    pub nar_mse: f64,
    pub ar_tokens: Option<u64>,
    pub window: Option<u64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct BaseLossSummary {
    pub items: usize,
    pub ar_ce_mean: Option<f64>,
    pub nar_mse_mean: Option<f64>,
    pub ar_targets: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct BaseLossReport {
    /// Most unfamiliar planner first, as HOT-Step's Optimise page lists them.
    pub items: Vec<BaseLossItem>,
    pub summary: BaseLossSummary,
}

/// Reads the diagnostic JSONL. Training progress and other stages are ignored;
/// if the trainer never got to its summary line the means come from the items
/// that were written, so an interrupted pass still leaves a usable reading.
pub fn base_loss_report(text: &str) -> BaseLossReport {
    let number = |value: &serde_json::Value, key: &str| value.get(key).and_then(serde_json::Value::as_f64).filter(|n| n.is_finite());
    let integer = |value: &serde_json::Value, key: &str| value.get(key).and_then(serde_json::Value::as_u64);
    let mut report = BaseLossReport::default();
    for line in text.lines() {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line.trim()) else { continue };
        match value.get("stage").and_then(serde_json::Value::as_str) {
            Some("eval") => {
                let (Some(ar_ce), Some(nar_mse)) = (number(&value, "ar_ce"), number(&value, "nar_mse")) else { continue };
                report.items.push(BaseLossItem {
                    id: value.get("id").and_then(serde_json::Value::as_str).unwrap_or_default().to_owned(),
                    ar_ce,
                    nar_mse,
                    ar_tokens: integer(&value, "ar_tokens"),
                    window: integer(&value, "window"),
                });
            }
            Some("eval_summary") => {
                report.summary = BaseLossSummary {
                    items: integer(&value, "items").unwrap_or_default() as usize,
                    ar_ce_mean: number(&value, "ar_ce_mean"),
                    nar_mse_mean: number(&value, "nar_mse_mean"),
                    ar_targets: value.get("ar_targets").and_then(serde_json::Value::as_str).map(str::to_owned),
                };
            }
            _ => {}
        }
    }
    report.items.sort_by(|a, b| b.ar_ce.total_cmp(&a.ar_ce));
    if report.summary.items == 0 {
        report.summary.items = report.items.len();
    }
    if !report.items.is_empty() && report.summary.ar_ce_mean.is_none() {
        let count = report.items.len() as f64;
        report.summary.ar_ce_mean = Some(report.items.iter().map(|item| item.ar_ce).sum::<f64>() / count);
        report.summary.nar_mse_mean = Some(report.items.iter().map(|item| item.nar_mse).sum::<f64>() / count);
    }
    report
}

/// A prepared `dataset.json`, the shape the joint trainer scores. Kept beside
/// [`training_stages`], whose prepare stage writes exactly this file.
pub const PREPARED_DATASET: &str = "prepared/dataset.json";
/// Where the diagnostic writes its JSONL. The trainer asks for a folder it may
/// create itself, so this is separate from the preparation folders.
pub const DIAGNOSTIC_OUTPUT_DIR: &str = "measurement";

/// The no-training pass the training page can start for a dataset: exactly the
/// preparation stages a run would do, then the frozen base's measurement in
/// place of `train`. Lyric alignment and every training argument are dropped,
/// so an 8 GB card can read a dataset it could not train on.
pub fn diagnostic_stages(inputs: &TrainingInputs) -> Vec<TrainingStage> {
    let mut stages = training_stages(inputs);
    stages.retain(|stage| stage.id != "train" && stage.id != "align");
    stages.push(base_loss_stage(
        &inputs.checkpoint,
        &inputs.companion,
        &inputs.run.join(PREPARED_DATASET),
        &inputs.run.join(DIAGNOSTIC_OUTPUT_DIR),
        inputs.recipe.seed,
    ));
    stages
}

/// The two sidecars a song needs beside its audio.
pub fn sidecars(style: &str, lyrics: &str, instrumental: bool) -> [(&'static str, String); 2] {
    let style = style.split_whitespace().collect::<Vec<_>>().join(" ");
    [
        (".txt", format!("caption: {style}\nis_instrumental: {instrumental}\nlyrics:\n{}\n", lyrics.trim())),
        (".yue2.txt", format!("{style}\n")),
    ]
}

/// A step of the training stage, as the trainer reports it.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct TrainingStep {
    pub step: u32,
    /// The combined loss HOT-Step charts: AR cross-entropy, 0.2 x AR KL and
    /// the NAR flow error.
    pub loss: f64,
    /// How far the composition half has moved from the base model; it keeps
    /// climbing once the adapter starts memorising the dataset.
    pub ar_kl: f64,
    pub step_ms: Option<f64>,
}

/// Reads one line of the training stage's output; progress lines are JSON.
pub fn parse_training_step(line: &str) -> Option<TrainingStep> {
    let value: serde_json::Value = serde_json::from_str(line.trim()).ok()?;
    if value.get("stage")?.as_str()? != "joint" {
        return None;
    }
    let number = |key: &str| value.get(key).and_then(serde_json::Value::as_f64).filter(|value| value.is_finite());
    Some(TrainingStep {
        step: value.get("step")?.as_u64()? as u32,
        loss: number("ar_ce")? + 0.2 * number("ar_kl")? + number("nar_mse")?,
        ar_kl: number("ar_kl")?,
        step_ms: number("step_ms"),
    })
}

/// The parts of a training step, by the names the trainer prints when each starts. A step runs the ones its
/// recipe needs, and `--grad-accum` repeats them once a song.
pub const STEP_STAGES: &[&str] = &[
    "AR adapted forward",
    "AR frozen teacher forward",
    "AR CE and KL backward",
    "AR transformer backward",
    "Refresh detached AR conditioning",
    "NAR forward",
    "NAR flow backward",
    "Joint clipping and optimizer update",
];

/// Reads the start of a part of a step: its name, one of [`STEP_STAGES`], and the step it belongs to.
pub fn parse_step_stage(line: &str) -> Option<(u32, &'static str)> {
    let value: serde_json::Value = serde_json::from_str(line.trim()).ok()?;
    let name = value.get("stage")?.as_str()?;
    let stage = STEP_STAGES.iter().find(|known| **known == name)?;
    Some((value.get("step")?.as_u64()? as u32, stage))
}

/// The trainer's line that its card has no BF16 for the ConvRot8 layers: it trains on the F32 path, several times
/// slower, as on the RTX 20xx cards.
pub fn takes_f32_path(line: &str) -> bool {
    line.contains("ConvRot8 BF16 unsupported") && line.contains("F32 path")
}

/// The part of a step working now: `index` of `of` parts, `of` known once a whole step has been seen.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StepStageNow {
    pub step: u32,
    pub stage: &'static str,
    pub index: u32,
    pub of: Option<u32>,
    /// Milliseconds since the step began.
    pub step_elapsed_ms: u64,
}

/// Follows the parts of the steps of one run as the trainer starts them.
#[derive(Debug, Default)]
pub struct StepStages {
    step: Option<u32>,
    seen: Vec<&'static str>,
    of: Option<u32>,
    step_started_ms: u64,
    now: Option<(&'static str, u32)>,
}

impl StepStages {
    /// A part of `step` started at `now_ms`. A part seen again in the same step (the next song of `--grad-accum`)
    /// keeps its place.
    pub fn started(&mut self, step: u32, stage: &'static str, now_ms: u64) {
        if self.step != Some(step) {
            if self.step.is_some() && self.of.is_none() && !self.seen.is_empty() {
                self.of = Some(self.seen.len() as u32);
            }
            self.step = Some(step);
            self.seen.clear();
            self.step_started_ms = now_ms;
        }
        let index = match self.seen.iter().position(|seen| *seen == stage) {
            Some(at) => at,
            None => {
                self.seen.push(stage);
                self.seen.len() - 1
            }
        };
        self.now = Some((stage, index as u32 + 1));
    }

    pub fn now(&self, now_ms: u64) -> Option<StepStageNow> {
        let (stage, index) = self.now?;
        Some(StepStageNow {
            step: self.step?,
            stage,
            index,
            of: self.of.map(|of| of.max(index)),
            step_elapsed_ms: now_ms.saturating_sub(self.step_started_ms),
        })
    }
}

/// A finished checkpoint: its step and the adapter files generation uses.
#[derive(Debug, Clone, Serialize)]
pub struct TrainingCheckpoint {
    pub step: u32,
    pub files: Vec<PathBuf>,
}

/// The native AR or NAR export of a checkpoint folder (`half` is "ar" or
/// "nar"), by whichever name the trainer wrote it under. Older runs wrote
/// `native-ar.safetensors` / `native-nar.safetensors`; newer ones write
/// `<trigger>_yue2_joint_{ar,nar}_step<N>.safetensors` (#177). The engine
/// reads a checkpoint's tensor keys to place each half, so the file name
/// only has to be found here.
fn native_export(dir: &Path, half: &str) -> Option<PathBuf> {
    let native = dir.join(format!("native-{half}.safetensors"));
    if native.is_file() {
        return Some(native);
    }
    let needle = format!("_joint_{half}_step");
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|entry| {
            entry.file_name().to_str().is_some_and(|name| name.ends_with(".safetensors") && name.contains(&needle))
        })
        .map(|entry| entry.path())
        .max_by_key(|path| newest(path))
}

/// The checkpoints a run has written so far, the latest first. A folder
/// counts once both native exports are in it, under either the older
/// `native-{ar,nar}` names or the newer `*_yue2_joint_{ar,nar}_step<N>` ones.
pub fn checkpoints(run: &Path) -> Vec<TrainingCheckpoint> {
    let mut found: Vec<TrainingCheckpoint> = checkpoint_dirs(run)
        .into_iter()
        .filter_map(|(step, dir)| {
            let ar = native_export(&dir, "ar")?;
            let nar = native_export(&dir, "nar")?;
            Some(TrainingCheckpoint { step, files: vec![ar, nar] })
        })
        .collect();
    // a continuation that retrains steps a stopped run had passed writes them again: the newer one counts
    found.sort_by(|a, b| b.step.cmp(&a.step).then_with(|| newest(&b.files[0]).cmp(&newest(&a.files[0]))));
    found.dedup_by_key(|checkpoint| checkpoint.step);
    found
}

fn newest(file: &Path) -> Option<std::time::SystemTime> {
    std::fs::metadata(file).and_then(|meta| meta.modified()).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("yue-train-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn adapted_loss_reads_both_readings_and_computes_deltas() {
        let text = [
            r#"{"stage":"eval_adapted","item":0,"id":"a.wav","window":1500,"ar_tokens":100,"ar_ce_base":4.0,"ar_ce_adapted":3.8,"nar_mse_base":1.0,"nar_mse_adapted":1.0,"nar_mse_adapted_t":[1,1,1]}"#,
            r#"{"stage":"eval_adapted","item":1,"id":"b.wav","window":1500,"ar_tokens":200,"ar_ce_base":4.2,"ar_ce_adapted":4.0,"nar_mse_base":1.1,"nar_mse_adapted":1.111,"nar_mse_adapted_t":[1,1,1]}"#,
            r#"{"stage":"eval_adapted_summary","items":2,"adapter":"lokr","step":6,"held_out":true,"ar_ce_mean_base":4.1,"ar_ce_mean_adapted":3.9,"nar_mse_mean_base":1.05,"nar_mse_mean_adapted":1.0555,"nar_timesteps":[250,500,750],"nar_window":1500,"ar_targets":"tuned"}"#,
        ].join("\n");
        let report = eval_adapted_report(&text);
        assert_eq!(report.items.len(), 2);
        assert_eq!(report.items[0].id, "a.wav");
        let summary = report.summary;
        assert_eq!(summary.items, 2);
        assert_eq!(summary.step, Some(6));
        assert!((summary.ar_ce_delta_pct.unwrap() - (-4.87804878)).abs() < 1e-4, "delta {:?}", summary.ar_ce_delta_pct);
        assert!((summary.nar_mse_delta_pct.unwrap() - 0.5238095).abs() < 1e-3);
        let partial = eval_adapted_report(&text.lines().take(2).collect::<Vec<_>>().join("\n"));
        assert_eq!(partial.summary.items, 2);
        assert!((partial.summary.ar_ce_mean_base.unwrap() - 4.1).abs() < 1e-9);
        assert!((partial.summary.ar_ce_mean_adapted.unwrap() - 3.9).abs() < 1e-9);
        assert!(partial.summary.ar_ce_delta_pct.unwrap() < -4.0);
    }

#[test]
    fn a_run_goes_on_from_its_latest_checkpoint_with_a_state_across_outputs() {
        let run = scratch("resume");
        for (output, step, state) in [("output", 500, true), ("output", 750, false), ("output-2", 900, true)] {
            let dir = run.join(output).join(format!("checkpoint-step{step}"));
            std::fs::create_dir_all(&dir).unwrap();
            if state {
                std::fs::write(dir.join("optimizer.resume"), include_bytes!("../tests/fixtures/optimizer-v1.resume")).unwrap();
            }
            for file in ["native-ar.safetensors", "native-nar.safetensors"] {
                std::fs::write(dir.join(file), b"w").unwrap();
            }
        }
        let broken = run.join("output-2/checkpoint-step950");
        std::fs::create_dir_all(&broken).unwrap();
        let state = include_bytes!("../tests/fixtures/optimizer-v1.resume");
        std::fs::write(broken.join("optimizer.resume"), &state[..state.len() - 1]).unwrap();
        let (step, state) = resume_point(&run).unwrap();
        assert_eq!(step, 900);
        assert!(state.ends_with("output-2/checkpoint-step900/optimizer.resume"));
        assert_eq!(checkpoints(&run).iter().map(|checkpoint| checkpoint.step).collect::<Vec<_>>(), [900, 750, 500]);
        let _ = std::fs::remove_dir_all(&run);
    }

    #[test]
    fn a_checkpoint_with_the_newer_joint_export_names_is_found() {
        // the trainer now writes <trigger>_yue2_joint_{ar,nar}_step<N>.safetensors (#177)
        let run = scratch("joint-names");
        let dir = run.join("output").join("checkpoint-step200");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("optimizer.resume"), include_bytes!("../tests/fixtures/optimizer-v1.resume")).unwrap();
        for name in ["adapter.safetensors", "anm_yue2_joint_ar_step200.safetensors", "anm_yue2_joint_nar_step200.safetensors"] {
            std::fs::write(dir.join(name), name.as_bytes()).unwrap();
        }
        let found = checkpoints(&run);
        assert_eq!(found.iter().map(|checkpoint| checkpoint.step).collect::<Vec<_>>(), [200]);
        assert_eq!(found[0].files.len(), 2);
        assert!(found[0].files[0].file_name().unwrap().to_str().unwrap().contains("_joint_ar_step"));
        assert!(found[0].files[1].file_name().unwrap().to_str().unwrap().contains("_joint_nar_step"));
        assert_eq!(resume_point(&run).map(|(step, _)| step), Some(200));
        let _ = std::fs::remove_dir_all(&run);
    }

    #[test]
    fn native_ftw_uses_one_gguf_for_preparation_and_training_without_a_stock_companion() {
        let base = Path::new("models/own/YuE2-RS-FTW-4.6B-Q8_0.gguf");
        let inputs = TrainingInputs {
            audio: "audio".into(),
            models: "models".into(),
            checkpoint: base.into(),
            tokenizer: base.into(),
            companion: PathBuf::new(),
            run: "run".into(),
            vocals: "vocals".into(),
            trigger: "sks".into(),
            recipe: Recipe::default().for_songs(6),
        };
        let mut stages = training_stages(&inputs);
        stages.push(continuation_stage(base, &inputs.companion, &inputs.run, &inputs.recipe, Path::new("output-2"), Path::new("optimizer.resume")));
        let mut count = 0;
        for stage in stages.iter().filter(|stage| matches!(stage.id, "prepare" | "train")) {
            let has_base = |flag: &str| stage.args.windows(2).any(|pair| pair[0] == flag && pair[1] == base.as_os_str());
            assert!(has_base("--checkpoint"));
            if stage.id == "prepare" { assert!(has_base("--tokenizer")); }
            assert!(!stage.args.iter().any(|arg| arg == "--companion"));
            count += 1;
        }
        assert_eq!(count, 3);
    }

    #[test]
    fn a_continuation_trains_the_prepared_songs_into_a_new_output_from_the_state() {
        let recipe = Recipe { steps: 1400, target_kl: 0.0, ..Recipe::default() };
        let stage = continuation_stage(Path::new("models/selected-base.safetensors"), Path::new("models/c.safetensors"), Path::new("run"), &recipe, Path::new("run/output-x"), Path::new("run/output/checkpoint-step1000/optimizer.resume"));
        let args: Vec<String> = stage.args.iter().map(|arg| arg.to_string_lossy().replace('\\', "/")).collect();
        let after = |flag: &str| args[args.iter().position(|arg| arg == flag).unwrap() + 1].clone();
        assert_eq!(stage.id, "train");
        assert_eq!(after("--resume"), "run/output/checkpoint-step1000/optimizer.resume");
        assert_eq!(after("--output"), "run/output-x");
        assert_eq!(after("--dataset"), "run/prepared/dataset.json");
        assert_eq!(after("--steps"), "1400");
        assert_eq!(after("--companion"), "models/c.safetensors");
        assert!(!args.iter().any(|arg| arg == "--target-kl"), "a continuation stops by steps");
    }

    #[test]
    fn epochs_become_steps_and_turn_the_likeness_stop_off() {
        let tuned = Recipe { preset: "tuned".into(), ..Recipe::default() };
        let by_epochs = Recipe { stop: "epochs".into(), epochs: 20, ..tuned.clone() }.for_songs(61);
        assert_eq!(by_epochs.steps, 1220);
        assert_eq!(by_epochs.target_kl, 0.0);
        let by_likeness = tuned.for_songs(61);
        assert_eq!((by_likeness.steps, by_likeness.target_kl, by_likeness.grad_accum), (750, 1.4, 1));
    }

    #[test]
    fn a_method_size_sets_the_updates_the_songs_per_update_and_the_warmup() {
        let balanced = Recipe::default().for_songs(61);
        assert_eq!((balanced.steps, balanced.grad_accum, balanced.warmup, balanced.save_every), (200, 4, 6, 20));
        assert_eq!((balanced.adapter.as_str(), balanced.lokr_dim, balanced.lokr_factor, balanced.alpha), ("lokr", 128, 4, 256.0));
        assert!(!balanced.lyric_timing && balanced.target_kl == 0.0);
        let thorough = Recipe { preset: "thorough".into(), ..Recipe::default() }.for_songs(61);
        assert_eq!((thorough.steps, thorough.grad_accum, thorough.warmup, thorough.save_every), (300, 8, 9, 30));
        let fast = Recipe { preset: "fast".into(), ..Recipe::default() }.for_songs(3);
        assert_eq!((fast.steps, fast.grad_accum, fast.warmup, fast.save_every), (100, 4, 3, 10));
        // a preset is a fixed recipe: an adapter set by hand for the previous one does not carry over
        let hand = Recipe { adapter: "lora".into(), lokr_dim: 32, ..Recipe::default() }.for_songs(61);
        assert_eq!((hand.adapter.as_str(), hand.lokr_dim), ("lokr", 128));
        let tuned = Recipe { preset: "tuned".into(), lokr_dim: 32, ..Recipe::default() }.for_songs(61);
        assert_eq!(tuned.lokr_dim, 32);
        assert!(Recipe { preset: "slow".into(), ..Recipe::default() }.check().is_err());
    }

    #[test]
    fn a_run_saved_before_the_methods_was_trained_the_tuned_way() {
        let old: Recipe = serde_json::from_str(r#"{"stop":"kl","steps":750,"target_kl":1.4}"#).unwrap();
        assert_eq!((old.preset.as_str(), old.grad_accum), ("tuned", 1));
    }

    #[test]
    fn a_joint_line_becomes_a_step_and_other_lines_do_not() {
        let step = parse_training_step(r#"{"stage":"joint","step":12,"ar_ce":2.0,"ar_kl":0.5,"nar_mse":0.3,"step_ms":800}"#).unwrap();
        assert_eq!(step.step, 12);
        assert!((step.loss - 2.4).abs() < 1e-9);
        assert_eq!(step.ar_kl, 0.5);
        assert_eq!(step.step_ms, Some(800.0));
        assert!(parse_training_step(r#"{"stage":"AR transformer backward","step":3}"#).is_none());
        assert!(parse_training_step("[YuE2] Unloaded").is_none());
    }

    #[test]
    fn the_parts_of_a_step_are_counted_from_the_first_whole_step() {
        assert_eq!(parse_step_stage(r#"{"stage":"NAR forward","step":3}"#), Some((3, "NAR forward")));
        assert_eq!(parse_step_stage(r#"{"stage":"checkpoint","step":3}"#), None);
        assert_eq!(parse_step_stage(r#"{"stage":"joint","step":3,"ar_ce":1.0}"#), None);
        let mut stages = StepStages::default();
        for (at, stage) in ["AR adapted forward", "AR CE and KL backward", "NAR forward", "AR adapted forward"].into_iter().enumerate() {
            stages.started(1, stage, at as u64 * 100);
        }
        let first = stages.now(500).unwrap();
        assert_eq!((first.step, first.stage, first.index, first.of, first.step_elapsed_ms), (1, "AR adapted forward", 1, None, 500));
        stages.started(2, "AR adapted forward", 1000);
        stages.started(2, "AR CE and KL backward", 1200);
        let second = stages.now(1300).unwrap();
        assert_eq!((second.step, second.index, second.of, second.step_elapsed_ms), (2, 2, Some(3), 300));
    }

    #[test]
    fn the_trainers_f32_path_line_is_recognised() {
        assert!(takes_f32_path("[yue2-aitk] ConvRot8 BF16 unsupported on this backend; using the F32 path (#199)"));
        assert!(!takes_f32_path("[yue2-aitk] CUDA graph warmup complete"));
    }

    #[test]
    fn stages_run_in_order_and_train_last() {
        let inputs = TrainingInputs {
            audio: "a".into(),
            models: "m".into(),
            checkpoint: "alternate/selected.safetensors".into(),
            tokenizer: "t.gguf".into(),
            companion: "c.safetensors".into(),
            run: "r".into(),
            vocals: "v".into(),
            trigger: "sks".into(),
            recipe: Recipe::default().for_songs(10),
        };
        // base-matched: no lyric timing, the recordings as mastered
        let stages = training_stages(&inputs);
        assert_eq!(stages.iter().map(|stage| stage.id).collect::<Vec<_>>(), ["latents", "codes", "scores", "prepare", "train"]);
        let args = |stage: &TrainingStage| -> Vec<String> { stage.args.iter().map(|arg| arg.to_string_lossy().into_owned()).collect() };
        assert!(args(&stages[0]).windows(2).any(|pair| pair == ["--loudness-lufs", "0"]));
        let train = args(&stages[4]);
        for stage in &stages[3..] {
            assert!(args(stage).windows(2).any(|pair| pair == ["--checkpoint", "alternate/selected.safetensors"]));
        }
        for pair in [["--optimizer", "adamw-lm"], ["--lr", "1e-4"], ["--grad-accum", "4"], ["--warmup", "6"], ["--ar-targets", "base"], ["--cursor-weight", "0"], ["--lokr-dim", "128"], ["--nar-crop-frames", "1500"], ["--steps", "200"], ["--save-every", "20"], ["--companion", "c.safetensors"]] {
            assert!(train.windows(2).any(|window| window == pair), "{pair:?}");
        }
        assert!(!train.iter().any(|arg| arg == "--target-kl" || arg == "--prodigy-d0"));
        assert!(args(&stages[3]).windows(2).any(|pair| pair == ["--lyric-timing", "0"]));

        let inputs = TrainingInputs { recipe: Recipe { preset: "tuned".into(), ..Recipe::default() }.for_songs(10), ..inputs };
        let stages = training_stages(&inputs);
        assert_eq!(stages.iter().map(|stage| stage.id).collect::<Vec<_>>(), ["latents", "codes", "align", "scores", "prepare", "train"]);
        let strings = |index: usize| -> Vec<String> { stages[index].args.iter().map(|arg| arg.to_string_lossy().into_owned()).collect() };
        let train = strings(5);
        assert_eq!(train[0], "yue2-joint-train");
        for pair in [["--optimizer", "prodigy"], ["--adapter-type", "lokr"], ["--planner-lr-scale", "0.3"], ["--target-kl", "1.4"], ["--cursor-weight", "0.08"]] {
            assert!(train.windows(2).any(|window| window == pair), "{pair:?}");
        }
        assert!(!train.iter().any(|arg| arg == "--lr"), "Prodigy sets its own step size");
        let prepare = strings(4);
        assert!(prepare.windows(2).any(|pair| pair == ["--trigger", "sks"]));
        assert!(prepare.windows(2).any(|pair| pair == ["--lyric-timing", "1"]));
        assert!(strings(2).windows(2).any(|pair| pair == ["--stems", "v"]));

        let plain = TrainingInputs { recipe: Recipe { preset: "tuned".into(), lyric_timing: false, optimizer: "adamw".into(), adapter: "lora".into(), ..Recipe::default() }, ..inputs };
        let stages = training_stages(&plain);
        assert!(!stages.iter().any(|stage| stage.id == "align"));
        let train: Vec<String> = stages.last().unwrap().args.iter().map(|arg| arg.to_string_lossy().into_owned()).collect();
        assert!(train.windows(2).any(|window| window == ["--cursor-weight", "0"]));
        assert!(train.windows(2).any(|window| window == ["--lr", "0.0002"]));
        assert!(train.windows(2).any(|window| window == ["--companion", "c.safetensors"]));
        assert!(!train.iter().any(|arg| arg == "--lokr-dim"));
    }

    #[test]
    fn every_recipe_setting_has_a_field() {
        let recipe = serde_json::to_value(Recipe::default()).unwrap();
        let keys: Vec<&str> = recipe.as_object().unwrap().keys().map(String::as_str).collect();
        let fields: Vec<&str> = recipe_fields().iter().map(|field| field.key).collect();
        // set by the method, not by hand
        let keys: Vec<&str> = keys.into_iter().filter(|key| !["grad_accum", "warmup"].contains(key)).collect();
        for key in &keys {
            assert!(fields.contains(key), "{key} has no field");
        }
        for field in &fields {
            assert!(keys.contains(field), "{field} is not a recipe setting");
        }
    }

    #[test]
    fn a_planner_window_is_passed_only_when_the_recipe_asks_for_one() {
        let args = |recipe: &Recipe| -> Vec<String> {
            train_args(Path::new("base.safetensors"), Path::new("c.safetensors"), Path::new("r"), recipe, Path::new("o"))
                .iter().map(|arg| arg.to_string_lossy().into_owned()).collect()
        };
        let whole = Recipe { preset: "tuned".into(), lyric_timing: false, ..Recipe::default() }.for_songs(2);
        assert!(!args(&whole).iter().any(|arg| arg == "--ar-crop-frames"), "0 leaves the planner on the whole song");
        let cropped = Recipe { ar_crop_frames: 1500, ..whole.clone() }.for_songs(2);
        assert!(args(&cropped).windows(2).any(|pair| pair == ["--ar-crop-frames", "1500"]));
        // the trainer only takes a planner crop with the cursor off
        let timed = Recipe { preset: "tuned".into(), lyric_timing: true, ar_crop_frames: 1500, ..Recipe::default() };
        assert!(timed.check().is_err());
        // method presets crop the decoder only; a window left from tuned does not follow them
        let balanced = Recipe { preset: "balanced".into(), ar_crop_frames: 1500, ..Recipe::default() }.for_songs(2);
        assert_eq!(balanced.ar_crop_frames, 0);
        assert!(!args(&balanced).iter().any(|arg| arg == "--ar-crop-frames"));
        let field = recipe_fields().into_iter().find(|field| field.key == "ar_crop_frames").expect("the setting has a field");
        assert_eq!((field.group, field.min, field.max), ("window", Some(0.0), Some(15000.0)));
        assert!(matches!(field.kind, FieldKind::Integer));
        let value = serde_json::to_value(Recipe::default()).unwrap();
        assert_eq!(value["ar_crop_frames"], serde_json::json!(0), "a recipe saved without it trains the whole song");
    }

    #[test]
    fn sidecars_put_lyrics_last() {
        let [(ext, text), (style_ext, style)] = sidecars("indie  pop,\nfemale", "[Verse]\nla", false);
        assert_eq!(ext, ".txt");
        assert!(text.starts_with("caption: indie pop, female\n"));
        assert!(text.ends_with("lyrics:\n[Verse]\nla\n"));
        assert_eq!((style_ext, style.as_str()), (".yue2.txt", "indie pop, female\n"));
    }

    /// The shape `ace-train yue2-joint-train --eval-base-loss` actually writes,
    /// from the shipped a67f6cba binary: one eval line per item, then a summary.
    /// Two songs so the ordering is exercised; their numbers are test values.
    const BASE_LOSS_JSONL: &str = concat!(
        r#"{"stage":"preflight"}"#, "\n",
        r#"{"stage":"eval","item":0,"id":"en-pop","frames":4000,"window":1500,"ar_tokens":5000,"ar_ce":4.92,"nar_mse":0.237,"nar_mse_t":[0.21,0.24,0.26],"ms":790}"#, "\n",
        r#"{"stage":"eval","item":1,"id":"cn-guofeng","frames":4558,"window":1500,"ar_tokens":6061,"ar_ce":6.31,"nar_mse":0.337,"nar_mse_t":[0.31,0.34,0.36],"ms":812}"#, "\n",
        r#"{"stage":"eval_summary","items":2,"ar_ce_mean":5.615,"ar_ce_token_mean":5.615,"nar_mse_mean":0.287,"nar_timesteps":[250,500,750],"nar_window":1500,"ar_targets":"tuned","companion":true}"#,
    );

    /// Verbatim output of the real `--eval-base-loss` pass on a Chinese
    /// guofeng song from this studio's library (a67f6cba, RTX 5070 Laptop
    /// 8 GB, 2026-12-15): the album's first measured distance from YuE2.
    const REAL_BASE_LOSS_JSONL: &str = concat!(
        r#"{"stage":"eval","item":0,"id":"cn01.wav","frames":4558,"window":1500,"ar_tokens":6061,"ar_ce":3.34331175,"nar_mse":0.867598542,"nar_mse_t":[0.96778138,0.835954747,0.7990595],"ms":4685.3816}"#, "\n",
        r#"{"stage":"eval_summary","items":1,"ar_ce_mean":3.34331175,"ar_ce_token_mean":3.34331175,"nar_mse_mean":0.867598542,"nar_timesteps":[250,500,750],"nar_window":1500,"ar_targets":"tuned","companion":true}"#,
    );

    #[test]
    fn the_diagnostic_stage_measures_without_training() {
        let stage = base_loss_stage(Path::new("base.safetensors"), Path::new("companion.safetensors"), Path::new("run/prepared/dataset.json"), Path::new("run/diagnostics"), 42);
        let args: Vec<String> = stage.args.iter().map(|arg| arg.to_string_lossy().into_owned()).collect();
        assert_eq!(stage.id, DIAGNOSTIC_STAGE);
        assert_eq!(args[0], "yue2-joint-train");
        for pair in [["--checkpoint", "base.safetensors"], ["--companion", "companion.safetensors"], ["--dataset", "run/prepared/dataset.json"], ["--output", "run/diagnostics"], ["--device", "CUDA0"], ["--seed", "42"], ["--cursor-weight", "0"]] {
            assert!(args.windows(2).any(|window| window == pair), "{pair:?}");
        }
        assert!(args.iter().any(|arg| arg == "--eval-base-loss"), "the pass must ask for the frozen base measurement");
        for training_only in ["--steps", "--save-every", "--optimizer", "--resume", "--grad-accum", "--lr"] {
            assert!(!args.iter().any(|arg| arg == training_only), "{training_only} would start a run");
        }
    }

    #[test]
    fn the_diagnostic_pass_prepares_the_album_then_measures_instead_of_training() {
        let inputs = TrainingInputs {
            audio: "a".into(), models: "m".into(), checkpoint: "base.safetensors".into(),
            tokenizer: "t.gguf".into(), companion: "c.safetensors".into(), run: "r".into(),
            vocals: "v".into(), trigger: String::new(),
            recipe: Recipe { lyric_timing: false, seed: 42, ..Recipe::default() },
        };
        let stages = diagnostic_stages(&inputs);
        assert_eq!(stages.iter().map(|stage| stage.id).collect::<Vec<_>>(), ["latents", "codes", "scores", "prepare", DIAGNOSTIC_STAGE]);
        let last: Vec<String> = stages.last().unwrap().args.iter().map(|arg| arg.to_string_lossy().into_owned()).collect();
        let dataset = Path::new("r").join(PREPARED_DATASET).display().to_string();
        let output = Path::new("r").join(DIAGNOSTIC_OUTPUT_DIR).display().to_string();
        for pair in [["--dataset", dataset.as_str()], ["--output", output.as_str()], ["--seed", "42"]] {
            assert!(last.windows(2).any(|window| window == pair), "{pair:?}");
        }
        assert!(last.iter().any(|arg| arg == "--eval-base-loss"));
        for stage in &stages {
            assert_ne!(stage.id, "train", "a diagnostic must never start a run");
        }
    }

    #[test]
    fn the_report_orders_songs_by_how_unfamiliar_the_planner_is() {
        let report = base_loss_report(BASE_LOSS_JSONL);
        assert_eq!(report.items.iter().map(|item| item.id.as_str()).collect::<Vec<_>>(), ["cn-guofeng", "en-pop"]);
        assert_eq!(report.items[0].ar_ce, 6.31);
        assert_eq!(report.items[0].nar_mse, 0.337);
        assert_eq!(report.items[0].window, Some(1500));
        assert_eq!(report.summary.items, 2);
        assert_eq!(report.summary.ar_ce_mean, Some(5.615));
        assert_eq!(report.summary.nar_mse_mean, Some(0.287));
        assert_eq!(report.summary.ar_targets.as_deref(), Some("tuned"));
    }

    #[test]
    fn the_real_diagnostic_pass_reads_as_a_report() {
        let report = base_loss_report(REAL_BASE_LOSS_JSONL);
        assert_eq!(report.items.len(), 1);
        assert_eq!(report.items[0].id, "cn01.wav");
        assert_eq!(report.items[0].ar_ce, 3.34331175);
        assert_eq!(report.items[0].nar_mse, 0.867598542);
        assert_eq!(report.items[0].ar_tokens, Some(6061));
        assert_eq!(report.items[0].window, Some(1500));
        assert_eq!(report.summary.ar_ce_mean, Some(3.34331175));
        assert_eq!(report.summary.nar_mse_mean, Some(0.867598542));
        assert_eq!(report.summary.ar_targets.as_deref(), Some("tuned"));
    }

    #[test]
    fn an_interrupted_pass_still_gives_means_and_ignores_other_stages() {
        let text = format!("{}\n{}", r#"{"stage":"joint","step":1,"ar_ce":1.0,"ar_kl":0.0,"nar_mse":0.0}"#, "not json");
        let report = base_loss_report(&format!("{}\n{}", BASE_LOSS_JSONL.lines().take(3).collect::<Vec<_>>().join("\n"), text));
        assert_eq!(report.items.len(), 2, "preflight and training progress are not songs");
        assert_eq!(report.summary.items, 2);
        assert!((report.summary.ar_ce_mean.unwrap() - 5.615).abs() < 1e-9, "means come from the items when the summary is missing");
        assert!((report.summary.nar_mse_mean.unwrap() - 0.287).abs() < 1e-9);
        assert_eq!(base_loss_report("not json\n"), BaseLossReport::default());
    }
}
