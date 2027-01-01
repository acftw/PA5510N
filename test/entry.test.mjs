import assert from 'node:assert/strict';
import { planEntry, mashupAt, lengthOf, LEAD, STEP } from '../src/mashup.js';
import { planMix } from '../src/automix.js';
import { test } from './harness.mjs';

/** A song from a list of [name, bars]; the names say what plays. */
const LEVEL = { intro: [0, 40, 60, 60, 0], groove: [0, 110, 100, 90, 90], drop: [0, 120, 120, 100, 100], break: [0, 60, 10, 3, 3], verse: [90, 60, 40, 35, 35], sungBreak: [90, 60, 10, 3, 3], light: [0, 90, 80, 35, 35], outro: [0, 30, 60, 60, 0] };
function song(bpm, parts, key = { pc: 5, minor: true }, offset = 0.1) {
  const bar = 240 / bpm, rows = parts.flatMap(([p, n]) => Array(n).fill(p)), n = rows.length, len = Math.ceil((offset + n * bar) / STEP) + 4;
  const lane = (k) => Uint8Array.from({ length: len }, (_, i) => LEVEL[rows[Math.min(n - 1, Math.max(0, Math.floor((i * STEP + 0.05 - offset) / bar)))]][k]);
  const words = rows.flatMap((p, b) => (LEVEL[p][0] ? [0.02, 0.2, 0.4, 0.6].map((x, i) => [offset + (b + x) * bar, (i ? 'w' : 'W') + ((b * 7 + i * 3) % 41)]) : []));
  return { words, map: { v: lane(0), m: lane(1), d: lane(2), k: lane(3), b: lane(4), tv: 1, ti: 1 }, a: { bpm, offset, phrase: 0, key, mixIn: offset, introEnd: offset + 16 * bar, outro: offset + (n - 8) * bar, end: offset + n * bar, duration: len * STEP, loudness: -10, energy: 6 } };
}
const old = () => song(128, [['intro', 32], ['break', 16], ['groove', 24], ['light', 32], ['outro', 8]], { pc: 0, minor: true });
const fresh = () => song(126, [['intro', 16], ['verse', 16], ['drop', 24], ['light', 16], ['groove', 16], ['outro', 8]], { pc: 0, minor: true });
const barAt = (s, t) => (t - s.a.offset) / (240 / s.a.bpm), go = (o = {}) => planEntry({ from: old(), to: fresh(), now: 5, ...o });

test('vocal first: the verse starts where the old drop ends, and leads into the new drop', () => {
  const p = go(); assert.ok(p, 'no plan'); assert.ok(Math.abs(barAt(old(), p.start) + LEAD - 72) < 1e-6, `at ${barAt(old(), p.start) + LEAD}`); assert.ok(Math.abs(barAt(fresh(), p.inPos) + LEAD - 16) < 1e-6); assert.equal(p.entry, 16); assert.equal(lengthOf(p), LEAD + 16);
  for (const style of ['auto', 'vocal']) assert.equal(planMix({ from: old(), to: fresh(), now: 5, tempo: 1, key: old().a.key, style }).entry, 16);
});
test('vocal first: only when both songs are split and have the places for it', () => {
  const late = 80 * (240 / 128); assert.equal(go({ now: late }), null); assert.equal(go({ to: { ...fresh(), words: null } }), null); assert.equal(go({ to: song(140, [['intro', 16], ['verse', 16], ['drop', 40]], { pc: 0, minor: true }) }), null);
  assert.equal(go({ to: song(126, [['intro', 40], ['drop', 40], ['outro', 8]], { pc: 0, minor: true }) }), null);
  const base = { from: old(), to: fresh(), now: 5, tempo: 1, key: old().a.key }; for (const o of [{ split: false }, { asap: true }, { style: 'bass' }]) assert.ok(!planMix({ ...base, ...o }).entry); assert.ok(!planMix({ ...base, from: { ...old(), mixOut: 100 } }).entry);
});
test('vocal first: voice full from its first word, music grows in, one singer, one bassline, no jumps, build and drop alone', () => {
  const p = go(), g = (c) => Math.min(1, 1.12 * c), n = lengthOf(p); let was = null;
  for (let i = 0; i <= n * 32; i++) {
    const x = i / 32, y = x - LEAD, s = mashupAt(p, x), turn = (s.cross * Math.PI) / 2, voice = s.to.vocals * g(Math.sin(turn)) * 10 ** ((12 * (s.to.trim + 0.3 * s.to.lo)) / 20), bed = g(Math.cos(turn)) * 10 ** ((12 * s.from.trim) / 20);
    if (y >= 0) assert.ok(Math.abs(voice - 1) < 0.01, `voice ${voice} at ${y}`); if (y >= 0 && y <= 4) assert.ok(Math.abs(bed - 1) < 0.01, `old song ${bed} at ${y}`); if (y >= 8) assert.ok(bed < 0.01, `old song still there at ${y}`);
    assert.ok(s.from.vocals + s.to.vocals < 1.01); assert.ok(s.from.lo < -0.45 || s.to.lo < -0.45 || !s.to.beats);
    if (was && y > 0) for (const [k, now, then] of [['cross', s.cross, was.cross], ['to.lo', s.to.lo, was.to.lo], ['from.lo', s.from.lo, was.from.lo], ['to.trim', s.to.trim, was.to.trim]]) assert.ok(Math.abs(now - then) < 0.05, `${k} jumps at ${y}`);
    if (was) assert.ok(s.to.inst >= was.to.inst && s.cross >= was.cross - 1e-9); was = s;
  }
  const at = (y) => mashupAt(p, LEAD + y).to.inst; assert.equal(at(0), 0); assert.ok(at(1) > 0.3 && at(1) < 0.6); assert.equal(at(4), 1);
  const z = mashupAt(p, n); assert.deepEqual([z.cross, z.to.vocals, z.to.inst, z.to.beats], [1, 1, 1, 1]); assert.ok(Math.abs(z.to.lo) < 1e-9 && Math.abs(z.to.trim) < 1e-9);
});
