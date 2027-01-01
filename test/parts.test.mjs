import assert from 'node:assert/strict';
import { DeckCore } from '../src/deck-core.js';
import { test, sr, sine } from './harness.mjs';

const run = (c, secs) => { const n = Math.floor((secs * sr) / 128) * 128, l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i += 128) c.render(l.subarray(i, i + 128), r.subarray(i, i + 128), 128, i); return l; };
const int = (x) => Int16Array.from(x, (v) => Math.round(v * 32767)), amp = (x, f) => { let a = 0, b = 0; for (let i = 0; i < x.length; i++) { a += x[i] * Math.sin((2 * Math.PI * f * i) / sr); b += x[i] * Math.cos((2 * Math.PI * f * i) / sr); } return (2 * Math.hypot(a, b)) / x.length; };
const V = sine(800, 6), M = sine(300, 6), D = sine(100, 6), mix = V.map((v, i) => (v + M[i] + D[i]) / 2), half = (x) => int(x.map((v) => v / 2)), full = sine(800, 1).reduce((m, v) => Math.max(m, v), 0) / 2;
const deck = (opt) => { const c = new DeckCore(sr); c.load(mix, mix); c.parts = [half(V), half(V), half(D), half(D)]; Object.assign(c, opt); c.play(sr / 2); return c; };
const levels = (c) => { run(c, 0.2); const y = run(c, 1); return [800, 300, 100].map((f) => amp(y, f) / full); };
const near = (got, want) => got.forEach((g, i) => assert.ok(Math.abs(g - want[i]) < 0.02, `levels ${got.map((x) => x.toFixed(3))} wanted ${want}`));

test('parts: full level plays the original track untouched', () => { const y = run(deck(), 1); for (let i = 500; i < 40000; i++) assert.ok(Math.abs(y[i] - mix[sr / 2 + i]) < 1e-6); });
for (const [name, mixTo] of [['vocals only', [1, 0, 0]], ['instruments only', [0, 1, 0]], ['beats only', [0, 0, 1]], ['instrumental', [0, 1, 1]], ['half vocals', [0.5, 1, 1]], ['silence', [0, 0, 0]]]) test('parts: ' + name, () => near(levels(deck({ mixTo })), mixTo));
test('parts: with key lock and a new tempo, position is unchanged and nothing leaks', () => {
  const o = { rate: 1.06, rateTo: 1.06 }, a = deck(o), b = deck({ ...o, mixTo: [1, 0, 0] }); near(levels(b), [levels(a)[0], 0, 0]); assert.equal(a.pos, b.pos);
});
test('parts: muting does not click', () => { const c = deck(); run(c, 0.5); c.mixTo = [0, 0, 1]; const y = run(c, 0.2); let j = 0; for (let i = 1; i < y.length; i++) j = Math.max(j, Math.abs(y[i] - y[i - 1])); assert.ok(j < 0.09, String(j)); });
test('parts: fast enough for live playback', () => { const c = deck({ rate: 1.05, rateTo: 1.05, mixTo: [0.5, 0.8, 0.3] }), t = performance.now(); run(c, 4); const x = (performance.now() - t) / 4000; assert.ok(x < 0.1, `${(x * 100).toFixed(1)}% of real time`); return `${(x * 100).toFixed(1)}% of real time`; });
