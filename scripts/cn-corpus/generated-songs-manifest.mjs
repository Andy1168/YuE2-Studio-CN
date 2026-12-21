#!/usr/bin/env node
// Lists every generated evaluation song still present in the app library and
// checks that its FLAC exists on disk. Rule (2026-12-18): generated songs,
// especially complete-lyrics ones, are never deleted; evaluation/blind packs
// only derive copies. Usage:
//   node scripts/cn-corpus/generated-songs-manifest.mjs
import { statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const CORPUS = process.env.CN_CORPUS || 'E:/YuE2Studio/research/cn-corpus';
const DB = process.env.MUSIC_LIBRARY_DB || 'E:/YuE2Studio/data/library.sqlite';
const db = new DatabaseSync(DB, { readOnly: true });
const rows = db.prepare('SELECT id, title, audio_path, lyrics, metadata_json, generation_settings_json, created_at FROM songs ORDER BY created_at').all();
const parsed = (s) => { try { return JSON.parse(s || '{}'); } catch (_) { return {}; } };
const prefixes = ['评测-base33-', '评测-pack33-', '评测-general33-', '评测-base-', '评测-general-', '评测-holdout-', '评测-pilot-full-', '评测-full24-', '评测-p2-dialect-pack-', '评测-m2pack-'];
const evalSongs = rows.filter((r) => (r.title || '').startsWith('评测-'));
const items = evalSongs.map((r) => {
  const meta = parsed(r.metadata_json);
  const gs = parsed(r.generation_settings_json);
  let bytes = null;
  try { bytes = statSync(r.audio_path).size; } catch (_) {}
  const lyrics = r.lyrics || '';
  const sections = (lyrics.match(/\[(Verse|Pre-Chorus|Chorus|Bridge|Outro|Intro)[^\]]*\]/g) || []).length;
  return {
    id: r.id, title: r.title, audio_path: r.audio_path, audio_exists: bytes != null, bytes,
    duration_seconds: meta.duration_seconds ?? null, seed: meta.seed ?? null,
    lyrics_chars: lyrics.length, section_tags: sections, lyrics_ends_with_outro: /\[Outro\]/.test(lyrics),
    adapters: (gs.adapters || []).map((a) => ({ id: a.id, trigger: a.trigger, weight: a.weight })),
    created_at: r.created_at,
  };
});
const byPrefix = Object.fromEntries(prefixes.map((p) => [p, items.filter((x) => x.title.startsWith(p)).length]));
const manifest = {
  generated_at: new Date().toISOString(),
  library_db: DB,
  rule: '所有生成歌曲（含完整歌词）保留在曲库与 media；评测/盲听只做副本，不删除正本；2026-12-18 用户要求。',
  library_songs_total: rows.length,
  eval_songs_total: items.length,
  eval_audio_present: items.filter((x) => x.audio_exists).length,
  eval_audio_missing: items.filter((x) => !x.audio_exists).map((x) => ({ id: x.id, title: x.title, audio_path: x.audio_path })),
  eval_lyrics_complete_outro: items.filter((x) => x.lyrics_ends_with_outro).length,
  by_prefix: byPrefix,
  items,
};
writeFileSync(path.join(CORPUS, 'reports', 'generated-songs-manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify({ library_songs_total: manifest.library_songs_total, eval_songs_total: manifest.eval_songs_total, eval_audio_present: manifest.eval_audio_present, missing: manifest.eval_audio_missing.length, by_prefix: byPrefix }, null, 0));
