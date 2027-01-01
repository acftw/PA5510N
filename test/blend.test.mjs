import assert from 'node:assert/strict';
import { blendAt, planMix, turnOf } from '../src/automix.js';
import { test } from './harness.mjs';

const g = (c) => Math.min(1, 1.12 * c), db = (x) => 20 * Math.log10(x + 1e-9);
/** How loud each song is, without what its low control does, and with the low cut's make-up gain taken off. */
const levels = (s) => { const a = (s.cross * Math.PI) / 2; return { old: g(Math.cos(a)) * s.from.vol ** 2 * 10 ** ((12 * s.from.trim) / 20), fresh: g(Math.sin(a)) * s.to.vol ** 2 * 10 ** ((12 * (s.to.trim + 0.3 * s.to.lo)) / 20) }; };

test('blend: the old song stays full while the new one comes up, one bassline, then the old one fades away', () => {
  for (const type of ['bass', 'filter']) for (const bars of [4, 8, 16, 32]) {
    let was = null; const hush = { from: true, to: true }, step = bars / 1024;
    for (let i = 0; i <= 1024; i++) {
      const x = i * step, s = blendAt({ type, bars, hush }, x), l = levels(s), z = ((x - bars / 2) * 16) / bars;
      if (z <= 1) assert.ok(Math.abs(l.old - 1) < 0.02, `old song ${l.old} at ${x}`); if (z >= 7) assert.ok(l.old < 0.001);
      if (z >= -1) assert.ok(Math.abs(l.fresh - 1) < 0.02, `new song ${l.fresh} at ${x}`);
      assert.ok(Math.abs(s.from.lo - s.to.lo + 1 + 2 * s.to.lo) < 1e-9 && Math.min(1 + s.from.lo, 1 + s.to.lo) <= 0.5); assert.ok(s.from.vocals + s.to.vocals < 1.001);
      if (was) { assert.ok(l.old <= was.old + 0.02 && l.fresh >= was.fresh - 0.02 && s.cross >= was.cross); if (z > -7.4) assert.ok(Math.abs(l.fresh - was.fresh) < 0.03 && Math.abs(l.old - was.old) < 0.03, `jump at ${x}`); }
      was = { ...l, cross: s.cross };
    }
    const end = blendAt({ type, bars }, bars); assert.equal(end.cross, 1); for (const [k, v] of [['vol', 1], ['lo', 0], ['trim', 0], ['filter', 0]]) assert.ok(Math.abs(end.to[k] - v) < 1e-9, k);
  }
  const at = (x) => db(levels(blendAt({ type: 'bass', bars: 16 }, x)).fresh); assert.ok(at(2) < -10 && at(5) > -8 && at(5) < -2);
});
const song = (o = {}) => ({ a: { bpm: 126, offset: 0.1, phrase: 0, key: { pc: 0, minor: true }, mixIn: 0.1, introEnd: 0.1 + 16 * 240 / 126, outro: 0.1 + 96 * 240 / 126, end: 0.1 + 112 * 240 / 126, duration: 214, energy: 0.7, ...o } });
test('blend: the new song gets going as the bass changes, as the old one reaches its outro', () => {
  const bar = 240 / 126, plan = (from, to, o = {}) => planMix({ from, to, now: 5, tempo: 1, key: from.a.key, ...o }), at = (t) => (t - 0.1) / bar;
  const p = plan(song(), song()); assert.equal(p.type, 'bass'); assert.ok(Math.abs(at(p.start) - 88) < 1e-6 && Math.abs(at(p.inPos)) < 1e-6); // from its first bar: bar 8 is only the middle of its intro
  const q = plan(song(), song({ introEnd: 0.1 })); assert.ok(Math.abs(at(q.inPos)) < 1e-6); // no intro: from the top
  const m = plan({ ...song(), mixOut: 0.1 + 60 * bar }, { ...song(), mixIn: 0.1 + 20 * bar }); assert.ok(Math.abs(at(m.start) - 60) < 1e-6 && Math.abs(at(m.inPos) - 20) < 1e-6); // your markers win
});

test('blend: every hand-over keeps one bassline, moves without jumps and ends with only the new song', () => {
  const low = (v) => 10 ** ((v < 0 ? -40 * (-v) ** 1.5 : 0) / 20);
  for (const touch of ['lows', 'pass', 'wash', 'echo']) for (const cut of [null, 0, 2]) for (const type of ['bass', 'filter']) for (const [bars, pre, swap] of [[8, 0, 4], [16, 8, 12], [24, 8, 16], [40, 24, 32]]) {
    const p = { type, bars, pre, swap, touch, apart: true, ...(cut !== null && { cut: bars - cut }) }; let was = null;
    for (let x = 0; x <= bars; x += 1 / 64) {
      const s = blendAt(p, x), on = low(s.from.lo) + low(s.to.lo); assert.ok(on > 0.9 && on < 1.1 || touch !== 'lows', `lows ${on} at ${x}`); if (x < pre) { assert.equal(s.to.vol, 0); assert.equal(s.from.vol, 1); assert.ok(Math.abs(s.from.filter) < 1e-9 && Math.abs(s.from.lo) < 1e-9); }
      if (touch === 'echo') { assert.equal(s.from.filter, 0); assert.equal(s.from.vol, x < turnOf(p) ? 1 : 0); assert.equal(s.from.echo, x >= turnOf(p) - 1); }
      if (was) for (const [d, k, most] of [['from', 'filter', 0.06], ['to', 'filter', 0.06], ...(touch === 'echo' ? [] : [['from', 'vol', 0.2]])]) assert.ok(Math.abs(s[d][k] - was[d][k]) < most, `${touch} ${k} jumps at ${x}`);
      if (touch === 'pass' || touch === 'echo') assert.ok(s.from.vol < 0.5 || s.to.filter < -0.6, `two voices at ${x}`); was = s;
    }
    for (const q of [p, { ...p, apart: undefined }]) assert.ok(blendAt(q, swap + 0.5).to.filter > -0.01, `${touch}: still muffled after it took over`); // the user: the filter of the new song came off too late
    const e = blendAt(p, bars); assert.equal(e.from.vol, 0); assert.ok(Math.abs(e.to.lo) < 1e-9); assert.ok(Math.abs(e.to.filter) < 1e-9 && Math.abs(e.to.trim) < 1e-9 && e.cross === 1); 
  }
});
