import assert from 'node:assert/strict';
import { judge, pair, partners, guesses, sameSong, planOf, PairFinder } from '../src/match.js';
import { harmony, notesOf } from '../src/harmony.js';
import { toneOf, TONE } from '../src/tone.js';
import { planMashup, STEP } from '../src/mashup.js';
import { AutoDJ } from '../src/automix.js';
import { test, sine, sr } from './harness.mjs';

const CHORDS = [[0, 4, 7], [9, 0, 4], [5, 9, 0], [7, 11, 2]], mod = (x) => ((x % 12) + 12) % 12;
/** 96 bars: intro, sung verse, drop at 32, break, sung 48-64, drop at 64. The tune follows the chords; `key` moves everything, `tune` only the voice, `wild` sings a different wrong note each bar. */
const song = (title, { bpm = 124, key = 0, tune = 0, wild = false, sung = true, energy = 6, artist = '' } = {}) => {
  const bar = 240 / bpm, n = Math.ceil((96 * bar) / STEP), at = (f) => Uint8Array.from({ length: n }, (_, i) => f(((i + 0.5) * STEP) / bar)), voice = (b) => sung && ((b >= 16 && b < 32) || (b >= 48 && b < 64)), drop = (b) => (b >= 32 && b < 48) || (b >= 64 && b < 88);
  const rows = Math.ceil((96 * bar) / TONE), tv = new Uint8Array(rows * 12), ti = new Uint8Array(rows * 12);
  for (let i = 0; i < rows; i++) { const b = ((i + 0.5) * TONE) / bar, c = CHORDS[Math.floor(b) % 4], off = wild ? (Math.floor(b) * 7 + 6) % 11 : tune; for (const k of c) ti[i * 12 + mod(k + key)] = 200; if (voice(b)) { tv[i * 12 + mod(c[0] + key + off)] = 220; tv[i * 12 + mod(c[1] + key + off)] = 120; } }
  return { id: title, title, artist, a: { bpm, key: { pc: mod(key), minor: false }, offset: 0, phrase: 0, mixIn: 0, introEnd: 8 * bar, outro: 88 * bar, end: 96 * bar, duration: n * STEP, energy }, map: { v: at((b) => (voice(b) ? 100 : 0)), m: at((b) => (b < 8 || b >= 88 ? 40 : 100)), d: at(() => 100), k: at((b) => (drop(b) ? 120 : 10)), b: at((b) => (drop(b) ? 120 : 10)), tv, ti } };
};

test('tone: finds the note that is sounding', () => { const t = toneOf(sine(440, 4), sr), row = [...t.slice(4 * 12, 5 * 12)]; assert.equal(row.indexOf(Math.max(...row)), 9); assert.equal(t.length, 8 * 12); });
test('harmony: high for the right key, low a semitone away, and follows a key shift', () => {
  const a = notesOf(song('a')), b = notesOf(song('b', { key: 2 }));
  assert.ok(harmony(a, 16, a, 32, 16) > 0.7); assert.ok(harmony(a, 16, a, 32, 16, 1) < 0.35); assert.ok(harmony(a, 16, b, 32, 16, 2) > 0.7);
});
test('judge: a good pair scores high and says why; voice and music that disagree score low', () => {
  const good = judge(song('bed'), song('voice')), bad = judge(song('bed'), song('voice', { wild: true }));
  assert.ok(good.score >= 75, String(good.score)); assert.match(good.why.join(), /fits the chords/); assert.match(good.why.join(), /drop/); assert.equal(good.shift, 0);
  assert.ok(bad.score < 60, String(bad.score)); assert.equal(bad.verdict, 'Avoid'); assert.match(bad.why.join(), /clash|rub/);
});
test('judge: shifts the key when that is what it takes, and it costs a little', () => { const p = judge(song('bed', { key: 2 }), song('voice')), q = judge(song('bed'), song('voice')); assert.equal(p.shift, 2); assert.ok(p.score < q.score); });
test('judge: says what makes a pair impossible', () => {
  assert.match(judge(song('x'), song('y', { bpm: 150 })).why[0], /Tempos/); assert.match(judge(song('x'), song('y', { sung: false })).why[0], /singing/);
  assert.match(judge(song('Same Tune (Extended Mix)'), song('Same Tune (Radio Edit)')).why[0], /same song/); assert.equal(judge(song('x'), { ...song('y'), map: null }), null);
});
test('same song: goes by the words when there are some, not only the name', () => {
  const words = (s) => s.repeat(12).trim().split(' ').map((w, i) => [i, w]), A = 'free your mind and the rest will follow tonight ', B = 'nothing here sounds anything like that other tune does ';
  const t = (title, w, artist) => ({ title, artist, words: w && words(w) });
  assert.ok(!sameSong(t('Free Your Mind', A), t('Free Your Mind', B))); assert.ok(sameSong(t('One Name', A), t('Another', A)));
  assert.ok(!sameSong(t('Free Your Mind', null, 'Prospa'), t('Free Your Mind', null, 'Tiesto'))); assert.ok(sameSong(t('Free Your Mind', null, 'Prospa'), t('Free Your Mind (Edit)', null, 'Prospa')));
  assert.ok(!sameSong(t('In The Night', null), t('Shadows Within The Nights', null)));
});
test('pair: picks the way round that works', () => { const p = pair(song('sung'), song('bare', { sung: false })); assert.equal(p.voice.title, 'sung'); assert.equal(p.bed.title, 'bare'); });
test('partners: best first, copies once, and guesses only for songs not analysed', async () => {
  const me = song('me'), list = [me, song('far', { key: 2 }), song('near'), song('near'), song('fast', { bpm: 170 }), { ...song('new one'), map: null }], r = await partners(me, list);
  assert.deepEqual(r.well.map((p) => p.track.title), ['near', 'far']); assert.deepEqual(guesses(me, list).map((g) => g.track.title), ['new one']);
});
test('pair finder: finishes in small steps, finds what judge finds, keeps up with new songs', () => {
  const list = [song('a'), song('b'), song('c', { bpm: 170 })], f = new PairFinder(); let n = 0; while (f.step(list, 0)) assert.ok(++n < 99);
  assert.equal(f.top(9, list).length, 2); list.push(song('d', { bpm: 170 })); while (f.step(list, 0)); assert.ok(f.top(9, list).some((p) => p.bed.title === 'd' || p.voice.title === 'd'));
  assert.ok(f.top(9, list.slice(1)).every((p) => p.bed.title !== 'a' && p.voice.title !== 'a'));
});
test('plan: a judged pair plays the parts it was judged on', () => { const bed = song('bed'), voice = song('voice'), j = judge(bed, voice), p = planOf(bed, voice, j), bar = 240 / 124; assert.equal(p.over, 'to'); assert.ok(Math.abs(p.start - (j.part.bed.bar - 1) * bar) < 1e-6); assert.ok(Math.abs(p.inPos - (j.part.voice.bar - 1) * bar) < 1e-6); });
test('auto mashup: leaves a pair alone when the voice clashes everywhere', () => { const from = song('x', { sung: false }), p = planMashup({ from, to: song('y', { tune: 6 }), now: 5, tempo: 1, key: from.a.key, bars: 16, matchKey: false }); assert.match(p.why || '', /clash|singing/); });
test('auto DJ: picks the best mashup partner without holding up the screen', async () => {
  const me = song('me'), list = [me, song('fast', { bpm: 170 }), song('near'), song('far', { key: 2 })], e = Object.assign(new EventTarget(), { emit() {} }); let rests = 0;
  const a = new AutoDJ(e, { tracks: list, get: () => null }, null, null, async () => { rests++; }); a.cur = { track: me, bpm: 124, key: me.a.key }; a.opts.style = 'mashup';
  assert.equal((await a.choose()).title, 'near'); assert.equal(a.choosing, false);
});
