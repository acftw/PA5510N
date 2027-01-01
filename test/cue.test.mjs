import assert from 'node:assert/strict';
import { settle, apply, breakBars } from '../src/settle.js';
import { planMix, blendAt } from '../src/automix.js';
import { wayIn, early, STEP } from '../src/mashup.js';
import { test } from './harness.mjs';

const RATE = 150, BPM = 128, BAR = 240 / BPM;
/** A waveform with a new sound every 8 bars and a kick on every beat; bars 32-40 and 72-80 break down. `t0` is where the file starts, in seconds after bar one. */
function wave(t0 = 0, bars = 112) {
  const n = Math.round((bars * BAR - t0) * RATE), mix = (b) => [[80, 60, 70], [120, 90, 110], [150, 120, 90], [130, 140, 150]][Math.floor(b / 8) % 4];
  return [0, 1, 2].map((k) => Uint8Array.from({ length: n }, (_, i) => { const t = i / RATE + t0, b = t / BAR, beat = (b * 4) % 1, down = (b >= 32 && b < 40) || (b >= 72 && b < 80); return k ? mix(b)[k] * (0.7 + 0.3 * (1 - beat)) : down ? 4 : 200 * Math.max(0, 1 - beat * 1.5); }));
}
const a = (offset, extra = {}) => ({ bpm: BPM, offset, phrase: 0, mixIn: offset, introEnd: offset, outro: offset + 96 * BAR, end: 110 * BAR, duration: 112 * BAR, key: { pc: 0, minor: true }, energy: 6, loudness: -10, ...extra });
const near = (x, y, e = 0.03) => assert.ok(Math.abs(x - y) < e, `${x} is not ${y}`);

test('cue: a grid that starts at the second bar is moved to the first', () => {
  near(settle(a(BAR), wave()).offset, 0); near(settle(a(BAR - 0.1), wave(0.1)).offset, -0.1); near(settle(a(0), wave()).offset, 0);
  const g = a(BAR - 0.1, { phrase: 7 }); assert.ok(apply(g, wave(0.1))); near(g.mixIn, 0); assert.equal(g.phrase, 0); near(g.outro, -0.1 + 97 * BAR);
});
test('cue: beat one on the wrong beat is corrected, but not a grid you set yourself', () => {
  for (const k of [1, 2, 3]) near(settle(a((k * BAR) / 4), wave()).offset, 0);
  const g = a(BAR / 4); assert.equal(apply(g, wave(), { fixed: true }), false); assert.equal(g.offset, BAR / 4); assert.ok(g.breaks.length);
});
test('cue: breakdowns are found, on the phrase', () => { const g = a(0); apply(g, wave()); assert.deepEqual(breakBars(g), [32, 72]); });
test('cue: a blend hands over as the new song breaks down, and the old song is gone at that moment', () => {
  const g = a(0, { introEnd: 0 }); apply(g, wave()); g.mixIn = 24 * BAR; const from = { a: a(0), title: 'Old' }, p = planMix({ from, to: { a: g, title: 'New' }, now: 5, tempo: 1, key: from.a.key, style: 'bass' });
  near(p.inPos, 24 * BAR); assert.equal(p.cut, 8); near(blendAt(p, 6).from.vol, 1); assert.ok(blendAt(p, 7).from.vol > 0.6); assert.equal(blendAt(p, 8).from.vol, 0); near(blendAt(p, 4).from.filter, 0); near(blendAt(p, 8).from.filter, 0.6); near(blendAt(p, 8).from.hi, -0.6); assert.ok(blendAt(p, 7).from.lo < -0.4); near(blendAt(p, 5).from.lo, 0); assert.equal(blendAt({ ...p, cut: p.bars }, p.bars).from.vol, 0); for (let x = 0; x < p.bars; x += 1 / 16) { const d = blendAt(p, x).from.vol - blendAt(p, x + 1 / 16).from.vol; assert.ok(d >= -1e-9 && d < 0.2, `jump of ${d} at ${x}`); } near(blendAt(p, 8).to.vol, 1);
  const plain = planMix({ from, to: { a: { ...g, breaks: [] }, title: 'New' }, now: 5, tempo: 1, key: from.a.key, style: 'bass' }); assert.equal(plain.cut, undefined); near(plain.inPos, 24 * BAR); assert.ok(blendAt(plain, plain.bars * 0.625).from.vol > 0.5);
  const cutOff = planMix({ from, to: { a: { ...g, offset: -0.1, mixIn: 0, breaks: [] } }, now: 5, tempo: 1, key: from.a.key, style: 'bass' }); near(cutOff.inPos, -0.1);
});
const voice = (f, words) => ({ a: a(0), words, map: { v: Uint8Array.from({ length: 112 * BAR / STEP }, (_, i) => f(i * STEP)), m: new Uint8Array(2100).fill(50), d: new Uint8Array(2100).fill(50), k: new Uint8Array(2100), b: new Uint8Array(2100) } });
test('cue: a voice that is already singing waits for its next line', () => {
  const t = voice((s) => (s > 10 && s < 16.05) || (s > 16.6 && s < 20) ? 100 : 0, [[10, 'We'], [12, 'go'], [14, 'on'], [16.65, 'Never'], [17.2, 'stop'], [18, 'now']]);
  near(wayIn(t, 14, 30), 16.25, 0.26); assert.equal(wayIn(t, 5, 30), 5); assert.equal(wayIn(voice(() => 100, []), 14, 20), null);
});
test('cue: the dying end of the last word is not taken for the start of a line', () => {
  const at = 32 * BAR; assert.ok(early(voice((s) => (s > at - 0.5 && s < at + 5 ? 100 : 0), []), 32) > 0.15);
  assert.equal(early(voice((s) => (s > at - 0.7 && s < at + 0.4 ? Math.max(28, 100 - (s - at + 0.7) * 160) : s > at + 0.6 && s < at + 5 ? 100 : 0), []), 32), 0);
});
