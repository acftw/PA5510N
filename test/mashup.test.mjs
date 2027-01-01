import assert from 'node:assert/strict';
import { planMashup, mashupAt, mapParts, barsOf, lengthOf, reach, LEAD, STEP } from '../src/mashup.js';
import { planMix } from '../src/automix.js';
import { keyDistance, transpose } from '../src/music.js';
import { test } from './harness.mjs';

const C = { pc: 0, minor: false };
/** A 96-bar song, full from bar 8 to 88, sung in the given [from, to) bars. `early` = beats sung before each line. */
const song = (bpm, key, sung, { early = 0, offset = 0.2, phrase = 0 } = {}) => {
  const bar = 240 / bpm, n = Math.ceil((offset + 96 * bar) / STEP), at = (f) => Uint8Array.from({ length: n }, (_, i) => f(((i + 0.5) * STEP - offset) / bar));
  return { a: { bpm, key, offset, phrase, mixIn: offset, introEnd: offset + 8 * bar, outro: offset + 88 * bar, end: offset + 96 * bar, duration: n * STEP, energy: 5 }, map: { v: at((b) => (sung.some(([x, y]) => b >= x - early / 4 && b < y) ? 90 : 3)), m: at((b) => (b >= 8 && b < 88 ? 120 : 20)), d: at((b) => (b >= 8 && b < 88 ? 100 : 60)) } };
};
const base = (from, o = {}) => ({ from, now: 5, tempo: 1, key: from.a.key, bars: 16, ...o }), near = (x, y, e = 1e-6) => assert.ok(Math.abs(x - y) < e, `${x} is not ${y}`);

test('mashup: new vocal starts with its line, on a phrase, over a full stretch of the old song', () => {
  const from = song(124, C, []), to = song(126, C, [[24, 40], [56, 72]]), p = planMashup({ ...base(from), to });
  assert.equal(p.type, 'mashup'); assert.equal(p.over, 'to'); assert.equal(p.bars, 16);
  near(p.inPos, 0.2 + (24 - LEAD) * 240 / 126); near(((p.start - 0.2) / (240 / 124) + LEAD) % 4, 0); assert.ok((p.start - 0.2) / (240 / 124) + LEAD + 16 <= 88.01); near(p.tempo, 124 / 126);
});
test('mashup: when only the old song is sung, it keeps singing over the new one', () => { const p = planMashup({ ...base(song(124, C, [[64, 84]])), to: song(124, C, []) }); assert.equal(p.over, 'from'); });
test('mashup: words just before the bar are let in, but not the tail of the line before', () => {
  assert.equal(planMashup({ ...base(song(120, C, [])), to: song(120, C, [[24, 40]], { early: 2 }) }).pickup, 2);
  assert.equal(planMashup({ ...base(song(120, C, [])), to: song(120, C, [[24, 40]]) }).pickup, 0);
  assert.equal(planMashup({ ...base(song(120, C, [])), to: song(120, C, [[9, 60]]) }).pickup, 0);
});
test('mashup: says why not, and Auto DJ still gets a normal mix', () => {
  const a = song(124, C, [[24, 40]]), cases = [[song(140, C, [[24, 40]]), /tempo/], [song(62, C, [[24, 40]]), /tempo/], [song(124, { pc: 6, minor: false }, [[24, 40]]), null], [{ a: a.a }, /split/]];
  for (const [to, why] of cases) { const p = planMashup({ ...base(a), to }), q = planMix({ ...base(a), to, style: 'mashup' }); if (why) { assert.match(p.why, why); assert.ok(['bass', 'filter', 'echo', 'lift'].includes(q.type)); assert.equal(q.why, p.why); } }
  assert.match(planMashup({ ...base(song(124, C, [])), to: song(124, C, []) }).why, /singing/);
  assert.match(planMashup({ ...base(a), to: song(124, { pc: 3, minor: false }, [[24, 40]]), matchKey: false }).why, /keys/);
});
test('mashup: key shifts are at most 2 semitones and always end in harmony', () => { let ok = 0; for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) { const k = { pc: i % 12, minor: i > 11 }, t = { pc: j % 12, minor: j > 11 }, s = reach(k, t); if (s !== null) { ok++; assert.ok(Math.abs(s) <= 2 && keyDistance(transpose(k, s), t) <= 1); } } return `${ok} of 576 key pairs reachable`; });
test('mashup: any moment, tempo, length and phrase stays inside both songs and starts in the future', () => {
  let n = 0;
  for (const bpm of [118, 124, 131]) for (const phrase of [0, 1, 2, 3]) for (const bars of [4, 8, 16, 32]) for (const asap of [true, false]) for (const maxPlay of [0, 60]) for (let now = 0; now < 185; now += 9) {
    const from = song(124, C, [[12, 30], [50, 76]], { phrase }), to = song(bpm, C, [[17, 40], [52, 70]], { phrase: 1 }), p = planMashup({ ...base(from), to, now, bars, asap, maxPlay });
    if (p.why) continue; n++;
    const x = 240 / 124, y = 240 / bpm; assert.ok(p.start > now, 'in the past'); assert.ok(p.start + (LEAD + p.bars + 4) * x <= from.a.end + 0.01, 'old song runs out'); assert.ok(p.inPos >= 0 && p.inPos + (LEAD + p.bars + 4) * y < to.a.end, 'new song runs out');
    if (asap) assert.ok(p.start - now < 10 * x, 'waits too long');
  }
  assert.ok(n > 500, String(n)); return `${n} plans`;
});
test('mashup: never two singers or two basslines, never silence, and it ends as the plain new song', () => {
  for (const over of ['to', 'from']) for (const pickup of over === 'to' ? [0, 1, 3] : [0]) for (const bars of [4, 16]) {
    const p = { over, pickup, bars }, end = lengthOf(p);
    for (let x = 0; x <= end; x += 0.01) {
      const { from: f, to: t, cross } = mashupAt(p, x); for (const v of [f.vocals, f.inst, f.beats, t.vocals, t.inst, t.beats, cross]) assert.ok(v >= 0 && v <= 1);
      assert.ok(Math.min(f.vocals, t.vocals) < 0.6, `two singers at ${x}`); assert.ok(Math.min(f.inst * (1 + (f.lo || 0)), t.inst * (1 + (t.lo || 0))) <= 0.51, `two basslines at ${x}`); assert.ok(Math.max(f.inst, t.inst) >= 0.5, `no music at ${x}`);
    }
    const mid = mashupAt(p, LEAD + bars / 2), [s, m] = over === 'to' ? [mid.to, mid.from] : [mid.from, mid.to]; assert.deepEqual([s.vocals, s.inst, s.beats, m.vocals, m.inst, m.beats], [1, 0, 0, 0, 1, 1]);
    const z = mashupAt(p, end); assert.deepEqual([z.to.vocals, z.to.inst, z.to.beats, z.cross], [1, 1, 1, 1]); assert.ok(Math.abs(z.to.lo) < 1e-9 && !(z.to.mid < -1e-9));
  }
});
test('mashup: the map tells sung from unsung audio', () => {
  const sr = 8000, n = sr * 16, tone = (f, amp, on) => Float32Array.from({ length: n }, (_, i) => (on(i / sr) ? amp * Math.sin((6.2832 * f * i) / sr) : 0)), v = tone(500, 0.3, (t) => t >= 8), d = tone(90, 0.3, () => true), m = tone(250, 0.2, () => true), L = v.map((x, i) => x + d[i] + m[i]), int = (x) => Int16Array.from(x, (y) => y * 32767);
  const map = mapParts(L, L, [int(v), int(v), int(d), int(d)], sr), r = barsOf({ map, a: { bpm: 120, offset: 0, end: 16 } });
  assert.deepEqual(r.sung, [0, 0, 0, 0, 1, 1, 1, 1]); assert.ok(r.full.every((x) => x > 0.9)); assert.ok(Math.abs(map.m[20] - 0.2 * 0.7071 * 640) < 3);
});
