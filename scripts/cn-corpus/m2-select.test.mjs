#!/usr/bin/env node
// Gate tests for m2-select: leak/duplicate/content-invalid/retired candidates must be
// rejected, Val/Test must stay byte-identical, and only Train slots may grow.
//   node scripts/cn-corpus/m2-select.test.mjs
import assert from 'node:assert/strict';
import { selectM2, normKey, lyricHashOf } from './m2-select.mjs';

const packsDoc = { packs: [
  { id: 'P1', name: 'active pack', retired: false },
  { id: 'P2', name: 'retired pack', retired: true },
] };
const mkMeta = (slug, title, artist, split, sha) => ({ slug, title, artist, split, audio_sha256: sha });
const metas = {
  t1: mkMeta('t1', '歌一', '甲', 'train', 'sha-t1'),
  t2: mkMeta('t2', '歌二', '乙', 'train', 'sha-t2'),
  v1: mkMeta('v1', '情歌', 'ValArtist', 'val', 'sha-v1'),
  e1: mkMeta('e1', '尾歌', 'TestArtist', 'test', 'sha-e1'),
  c1: mkMeta('c1', '新歌一', '新人一', 'train', 'sha-c1'),
  c2: mkMeta('c2', '新歌二', 'ValArtist', 'train', 'sha-c2'), // leaks val artist
  c3: mkMeta('c3', '新歌三', '新人三', 'train', 'sha-c3'), // content invalid
  c4: mkMeta('c4', '新歌四', '新人四', 'train', 'sha-t1'), // duplicate audio sha
  c5: mkMeta('c5', '不同歌', '新人五', 'train', 'sha-c5'), // leaks val lyric only
  c6: mkMeta('c6', '被删歌', '新人六', 'train', 'sha-c6'), // duplicate title+artist? no: dup pair with t1 via same title+artist
  c7: mkMeta('c7', '新歌七', '新人七', 'train', 'sha-c7'),
  c8: mkMeta('c8', '新歌八', '新人八', 'train', 'sha-c8'),
  c9: mkMeta('c9', '新歌九', '新人九', 'train', 'sha-c9'),
  c10: mkMeta('c10', '新歌十', '新人十', 'train', 'sha-c10'),
  c11: mkMeta('c11', '情歌', '新人十一', 'train', 'sha-c11'), // leaks val title only
  r1: mkMeta('r1', '退役歌', '退役人', 'train', 'sha-r1'),
};
metas.c6 = mkMeta('c6', '歌一', '甲', 'train', 'sha-c6'); // duplicate title+artist of train t1
const lyrics = {
  t1: '第一行\n第二行', t2: '第三行\n第四行', v1: '第五行\n第六行', e1: '第七行\n第八行',
  c1: '新词一\n新词二', c2: '新词三\n新词四', c3: '新词五\n新词六', c4: '新词七\n新词八',
  c5: '第五行\n第六行', // same lyric as val
  c6: '新词九\n新词十', c7: '新词十一\n新词十二', c8: '新词十三\n新词十四',
  c9: '新词十五\n新词十六', c10: '新词十七\n新词十八', c11: '新词十九\n新词二十', r1: '退役词\n退役词二',
};
const seeds = [
  ...['t1', 't2', 'v1', 'e1', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11'].map((s) => ({ slug: s, pack: 'P1' })),
  { slug: 'r1', pack: 'P2' },
];
const validation = { songs: [
  ...['t1', 't2', 'v1', 'e1', 'c1', 'c2', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'r1'].map((slug) => ({ slug, errors: [], flags: [] })),
  { slug: 'c3', errors: ['clipping run 120 samples >= -0.1 dBFS'], flags: [] },
  { slug: 'c1', errors: ['split leak with stale'], flags: [] }, // shadowed by earlier; irrelevant duplicates not allowed
] };
validation.songs = validation.songs.filter((s, i, arr) => arr.findIndex((x) => x.slug === s.slug) === i);
const selected = {
  generated_at: '2026-12-20T00:00:00.000Z', total: 4,
  selected: ['t1', 't2', 'v1', 'e1'],
  by_pack: { P1: { train: ['t1', 't2'], val: ['v1'], test: ['e1'] }, P2: { train: ['r1'], val: [], test: [] } },
  pack_valid_pool: { P1: 2, P2: 1 },
};
const res = selectM2({
  packsDoc, seeds, validation, selected,
  metaOf: (slug) => metas[slug], lyricsOf: (slug) => lyrics[slug] || '', min: 5, max: 6,
});

// 1. frozen val/test unchanged for active and retired packs
assert.deepEqual(res.nextSelected.by_pack.P1.val, ['v1']);
assert.deepEqual(res.nextSelected.by_pack.P1.test, ['e1']);
assert.deepEqual(res.nextSelected.by_pack.P2, selected.by_pack.P2);
assert.equal(res.errors.length, 0, res.errors.join('; '));
// 2. retired pack untouched (no additions recorded for P2)
assert.equal(res.additions.P2, undefined);
// 3. candidate outcomes: leak/invalid/duplicate rejected; valid ones added up to max (6 => +4)
const a = res.additions.P1;
assert.equal(a.before, 2);
assert.equal(a.after, 6);
assert.equal(a.added.length, 4);
assert.ok(a.rejected.val_test_artist >= 1, 'val artist leak must be rejected');
assert.ok(a.rejected.val_test_title >= 1, 'val title leak must be rejected');
assert.ok(a.rejected.val_test_lyric >= 1, 'val lyric leak must be rejected');
assert.ok(a.rejected.duplicate_audio_sha >= 1, 'duplicate sha must be rejected');
assert.ok(a.rejected.duplicate_title_artist >= 1, 'duplicate title+artist must be rejected');
assert.ok(!a.added.includes('c3'), 'content-invalid song must never be added');
assert.ok(!a.added.includes('c2') && !a.added.includes('c5') && !a.added.includes('c11'), 'val leaks must never be added');
assert.ok(!a.added.includes('r1'), 'retired song must never be added');
// 4. added slugs are valid, distinct, never in any Val/Test slot
for (const slug of a.added) {
  assert.ok(!selected.selected.includes(slug));
  const lh = lyricHashOf(lyrics[slug]);
  assert.notEqual(lh, lyricHashOf(lyrics.v1));
  assert.notEqual(normKey(metas[slug].artist), normKey(metas.v1.artist));
}
// 5. determinism: same inputs -> same result
const res2 = selectM2({ packsDoc, seeds, validation, selected, metaOf: (s) => metas[s], lyricsOf: (s) => lyrics[s] || '', min: 5, max: 6 });
assert.deepEqual(res2.additions, res.additions);
assert.deepEqual(res2.nextSelected.by_pack, res.nextSelected.by_pack);
// 6. shortfall reported when pool exhausted below min
const res3 = selectM2({ packsDoc, seeds, validation, selected, metaOf: (s) => metas[s], lyricsOf: (s) => lyrics[s] || '', min: 10, max: 12 });
assert.ok(res3.shortfalls.includes('P1: 7/10'), JSON.stringify(res3.shortfalls));
console.log('m2-select.test: PASS (leak/duplicate/content/retired gates, frozen Val/Test, determinism, shortfall)');
