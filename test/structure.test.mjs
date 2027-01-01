import assert from 'node:assert/strict';
import { sectionsOf, cuePoints, repeats } from '../src/structure.js';
import { planMashup, STEP, LEAD } from '../src/mashup.js';
import { planMix } from '../src/automix.js';
import { inDrop } from '../src/leave.js';
import { test } from './harness.mjs';

const KIND = { // kick, bass, music, beats, voice
  Intro: [100, 5, 10, 110, 2], Verse: [5, 30, 45, 25, 90], Chorus: [8, 40, 60, 40, 110], Build: [15, 10, 60, 60, 2], Drop: [100, 100, 110, 120, 2], Break: [2, 10, 50, 8, 2], Outro: [100, 5, 10, 110, 2] };
const PLAN = [['Intro', 16], ['Verse', 16], ['Chorus', 8], ['Drop', 16], ['Break', 8], ['Verse', 16], ['Chorus', 8], ['Drop', 16], ['Outro', 16]];
const LINE = { Chorus: 'hold me now under the lights tonight we run', 0: 'walking home alone in rain again thinking about yesterday', 1: 'morning came too early for us both leaving nothing behind' };
/** A made-up song with known sections; `words` false for one nobody has listened to. */
function song({ bpm = 126, offset = 0.3, plan = PLAN, words = true, noise = 8, key = { pc: 0, minor: false } } = {}) {
  const bar = 240 / bpm, total = plan.reduce((s, p) => s + p[1], 0), n = Math.ceil((offset + total * bar) / STEP), map = Object.fromEntries('kbmdv'.split('').map((c) => [c, new Uint8Array(n)]));
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2, truth = [], text = [];
  let b = 0, verse = 0;
  for (const [name, bars] of plan) {
    for (let i = Math.round((offset + b * bar) / STEP); i < Math.min(n, Math.round((offset + (b + bars) * bar) / STEP)); i++) [...'kbmdv'].forEach((c, j) => { map[c][i] = Math.max(0, KIND[name][j] + rnd() * noise); });
    if (LINE[name] || name === 'Verse') for (let l = 0; l < bars; l += 8) { const s = (LINE[name] || LINE[verse]).split(' '); s.forEach((w, i) => text.push([offset + (b + l + 0.1 + (i * 7.5) / s.length) * bar, w + (i ? ',' : '')])); }
    if (name === 'Verse') verse++;
    truth.push({ name, bar: b, bars }); b += bars;
  }
  return { truth, map, ...(words && { words: text }), a: { bpm, offset, key, phrase: 0, mixIn: offset, introEnd: offset + 16 * bar, outro: offset + (total - 8) * bar, end: offset + total * bar, duration: offset + total * bar, energy: 5 } };
}
const brief = (s) => s.map((x) => `${x.name}@${x.bar}+${x.bars}`).join(' ');

test('structure: finds every section of a known song, at several tempos and offsets', () => {
  for (const bpm of [100, 124, 128, 140, 174]) for (const offset of [0, 0.31, 1.4]) { const t = song({ bpm, offset }); assert.equal(brief(sectionsOf(t)), brief(t.truth), `${bpm} ${offset}`); }
});
test('structure: a song that slips in 4 extra bars is still followed', () => { const plan = PLAN.map((p, i) => (i === 4 ? ['Break', 12] : p)), t = song({ plan }); assert.equal(brief(sectionsOf(t)), brief(t.truth)); });
test('structure: a short radio edit has its drops found too', () => { const plan = [['Verse', 8], ['Chorus', 8], ['Drop', 8], ['Verse', 8], ['Chorus', 8], ['Drop', 8]], t = song({ plan }); assert.equal(brief(sectionsOf(t)), brief(t.truth)); });
test('structure: without the words it does not claim to know the chorus', () => { const names = sectionsOf(song({ words: false })).map((s) => s.name); assert.ok(!names.includes('Chorus') && !names.includes('Verse')); assert.equal(names.filter((n) => n === 'Drop').length, 2); });
test('structure: knows when singing starts, even if the first line was not heard', () => {
  const t = song(), bar = 240 / 126, v = sectionsOf(t).find((s) => s.name === 'Verse'); assert.ok(Math.abs(v.vocal - (0.3 + 16.1 * bar)) < 0.02);
  const late = song(); late.words = late.words.filter(([x]) => x > 0.3 + 22 * bar); assert.ok(Math.abs(sectionsOf(late).find((s) => s.vocal != null).vocal - (0.3 + 16 * bar)) < 0.6);
});
test('structure: silence, no map and very short tracks are safe', () => { assert.equal(sectionsOf({ a: song().a }), null); const t = song(); for (const c in t.map) t.map[c].fill(0); sectionsOf(t); cuePoints(t); assert.equal(sectionsOf(song({ plan: [['Drop', 4]] })), null); });
test('structure: repeated words are found, one-off words are not', () => { const { rep } = repeats([[0, 'one'], [1, 'two'], [2, 'three'], [30, 'One,'], [31, 'TWO'], [32, 'three!'], [50, 'four'], [51, 'five'], [52, 'six'], [66, 'four'], [67, 'five'], [68, 'six']], 0, 2, 40); assert.ok(rep[0] === 1 && rep[15] === 1 && rep[25] === 0 && rep[33] === 0); });
test('cues: eight at most, in order, on the beat, with the vocal, chorus and drops', () => {
  const t = song(), c = cuePoints(t), beat = 60 / 126; assert.ok(c.length <= 8); for (const n of ['Intro', 'Vocal in', 'Chorus 1', 'Drop 1', 'Drop 2', 'Outro']) assert.ok(c.some((x) => x.name === n), n + ' missing from ' + c.map((x) => x.name));
  c.forEach((x, i) => { const b = (x.at - 0.3) / beat; assert.ok(Math.abs(b - Math.round(b)) < 1e-6); assert.ok(!i || x.at > c[i - 1].at); });
});
test('mashup: never puts a voice over a drop', () => {
  const from = song({ bpm: 124 }), to = song({ bpm: 126 }), p = planMashup({ from, to, now: 5, tempo: 1, key: from.a.key, bars: 8 }), at = Math.round((p.inPos - 0.3) / (240 / 126)) + LEAD;
  const a = Math.round((p.start - 0.3) / (240 / 124)) + LEAD;
  if (p.type) assert.ok(p.over === 'to' ? !inDrop(from, a, p.bars) : !inDrop(to, at, p.bars), JSON.stringify(p)); assert.ok(sectionsOf(from).some((s) => s.name === 'Drop' && inDrop(from, s.bar, s.bars)));
});
test('mix: the new song\'s first verse arrives as the old one leaves, once its second drop is over', () => {
  const from = song({ bpm: 126 }), to = song({ bpm: 126 }), p = planMix({ from, to, now: 5, tempo: 1, key: from.a.key, bars: 16, style: 'bass' }), bar = 240 / 126;
  assert.ok(Math.abs(p.start - (0.3 + 96 * bar)) < 1e-6); assert.equal(p.pre, 8); assert.ok(Math.abs(p.inPos - 0.3) < 1e-6); assert.ok(Math.abs(p.inPos + p.bars * bar - (0.3 + 16 * bar)) < 1e-6); // from its first bar, and its verse comes as the old one is gone
});
