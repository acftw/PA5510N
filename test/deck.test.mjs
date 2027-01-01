import assert from 'node:assert/strict';
import { DeckCore } from '../src/deck-core.js';
import { test, sr, sine } from './harness.mjs';

const play = (core, secs) => { const n = Math.floor((secs * sr) / 128) * 128, l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i += 128) core.render(l.subarray(i, i + 128), r.subarray(i, i + 128), 128, i); return l; };
const freq = (x) => { let c = 0, a = -1, b = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) { const t = i - x[i] / (x[i] - x[i - 1]); if (a < 0) a = t; else c++; b = t; } return (c * sr) / (b - a); };
for (const [rate, semis, lock] of [[1, 0, true], [1.05, 0, true], [0.92, 0, true], [1, 3, true], [1.06, -5, true], [1.05, 0, false]]) for (const f0 of [55, 220, 1000]) {
  test(`deck: ${f0} Hz, tempo x${rate}, key ${semis}, key lock ${lock}`, () => {
    const c = new DeckCore(sr); c.load(sine(f0, 6), sine(f0, 6)); Object.assign(c, { rate, rateTo: rate, semis, keylock: lock }); c.play(sr * 0.5);
    const y = play(c, 4), want = f0 * 2 ** (semis / 12) * (lock ? 1 : rate), mid = y.subarray(4410);
    assert.ok(Math.abs(c.pos - (0.5 * sr + y.length * rate)) < 1, 'position drifted');
    const got = freq(mid); assert.ok(Math.abs(1200 * Math.log2(got / want)) < 12, `pitch ${got} wanted ${want}`);
    let lo = 1, jump = 0; for (let i = 0; i + 1000 < mid.length; i += 1000) { let m = 0; for (let k = 0; k < 1000; k++) { m = Math.max(m, Math.abs(mid[i + k])); jump = Math.max(jump, Math.abs(mid[i + k + 1] - mid[i + k])); } lo = Math.min(lo, m); }
    assert.ok(lo > 0.36, `level dips to ${lo.toFixed(2)} of 0.5`); assert.ok(jump < 0.5 * 2 * Math.PI * want / sr * 1.7, `click ${jump}`);
    return `level ${lo.toFixed(2)}`;
  });
}
test('deck: unity playback is bit-clean', () => { const x = sine(330, 2), c = new DeckCore(sr); c.load(x, x); c.play(1000); const y = play(c, 1); let e = 0; for (let i = 500; i < 40000; i++) e = Math.max(e, Math.abs(y[i] - x[1000 + i])); assert.ok(e < 1e-6, String(e)); });
test('deck: scheduled start is sample accurate', () => { const x = new Float32Array(sr).fill(0.5), c = new DeckCore(sr); c.load(x, x); c.start = { frame: 1000, pos: 5000 }; play(c, 4096 / sr); assert.ok(Math.abs(c.pos - (5000 + 4096 - 1000)) <= 1, String(c.pos)); });
test('deck: loop stays inside its bounds', () => { const x = sine(200, 4), c = new DeckCore(sr); c.load(x, x); c.loop = { a: 20000, b: 30000 }; c.play(20000); play(c, 3); assert.ok(c.pos >= 20000 && c.pos < 30000); });


const run = (c, n, l = new Float32Array(n), r = new Float32Array(n)) => { for (let i = 0; i < n; i += 128) c.render(l.subarray(i, i + 128), r.subarray(i, i + 128), 128, i); return l; };
const step = (x) => { let m = 0; for (let i = 1; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
const ready = (at = sr * 2) => { const x = sine(220, 8), c = new DeckCore(sr); c.load(x, x); c.play(at); run(c, 12800); return c; };
test('scratch: follows the hand both ways, is silent when held, resumes cleanly', () => {
  const c = ready(), out = []; const from = c.pos;
  for (let i = 0; i < 20; i++) { c.scratch(from + (i + 1) * 800); out.push(...run(c, 512)); }
  assert.ok(c.fv > 1, 'forward speed ' + c.fv); out.push(...run(c, 12800)); assert.ok(Math.abs(c.pos - (from + 16000)) < 2, 'not under the hand');
  const still = run(c, 2560); out.push(...still); assert.ok(Math.max(...still.map(Math.abs)) < 1e-3, 'hum while held');
  for (let i = 0; i < 20; i++) { c.scratch(from + 16000 - (i + 1) * 800); out.push(...run(c, 512)); }
  assert.ok(c.fv < -1, 'backward speed ' + c.fv); c.release(); out.push(...run(c, 12800));
  assert.ok(c.playing && Math.abs(c.pos - (from + 12800)) < 2, 'resume position'); assert.ok(step(out) < 0.09, 'click ' + step(out));
});
test('scratch: works while paused and stays paused', () => { const c = ready(); c.pause(); run(c, 1280); const p = c.pos; c.scratch(p + 5000); const y = run(c, 5120); assert.ok(Math.max(...y) > 0.2); c.release(); run(c, 5120); assert.ok(!c.playing && Math.abs(c.pos - p - 5000) < 2); });
test('brake and backspin end stopped', () => { for (const k of ['brake', 'spin']) { const c = ready(), p = c.pos; c.grab(k); run(c, sr * 1.1 / 128 * 128 | 0); assert.ok(!c.playing && !c.free); assert.ok(k === 'brake' ? c.pos > p : c.pos < p); } });
test('reverse goes back; censor and roll land where the track would have been', () => {
  let c = ready(), p = c.pos; c.grab('reverse'); run(c, 12800); assert.ok(c.pos < p - 10000); c.release(); run(c, 1280); assert.ok(c.playing);
  c = ready(); p = c.pos; c.grab('censor'); run(c, 12800); assert.ok(c.fp < p); c.release(); assert.ok(Math.abs(c.pos - (p + 12800)) < 2);
  c = ready(); p = c.pos; c.roll({ a: p, b: p + 3000 }); run(c, 12800); assert.ok(c.pos < p + 3000); c.rollEnd(); assert.ok(Math.abs(c.pos - (p + 12800)) < 2); assert.equal(c.loop, null);
});
// What you actually hear: kick times in the output against where a perfect sync would put them.
test('key lock: kicks land on time over two minutes of stretched playback', () => {
  const notes = [];
  for (const [bpm, rate] of [[124, 128 / 124], [128, 124 / 128], [135, 124 / 135], [124, 1.06]]) {
    const spb = (60 / bpm) * sr, n = 130 * sr | 0, x = new Float32Array(n);
    for (let b = 0; b * spb < n; b++) { const a = Math.round(b * spb); for (let i = 0; i < 14000 && a + i < n; i++) { const t = i / sr; x[a + i] = 0.7 * Math.sin(2 * Math.PI * (48 * t + 6 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 14); } }
    for (let i = 0; i < n; i++) x[i] += 0.06 * Math.sin((2 * Math.PI * 233 * i) / sr);
    const c = new DeckCore(sr); c.load(x, x); Object.assign(c, { rate, rateTo: rate, grid: { bpm, offset: 0 } }); c.play(0);
    const y = run(c, Math.floor((120 * sr) / 128) * 128), errs = [], ref = 0.2;
    let quiet = 0; const lead = (() => { for (let i = 0; i < 4000; i++) if (Math.abs(x[i]) > ref) return i; })();
    for (let i = 0; i < y.length; i++) { if (Math.abs(y[i]) > ref) { if (quiet > 6000) { const at = i - lead, k = Math.round((at * rate) / spb); if (k > 0) errs.push(Math.abs(at - (k * spb) / rate) / sr * 1000); } quiet = 0; } else quiet++; }
    assert.ok(errs.length > 200, 'found ' + errs.length); notes.push(`${bpm}x${rate.toFixed(3)} worst ${Math.max(...errs).toFixed(1)}ms avg ${(errs.reduce((a, b) => a + b, 0) / errs.length).toFixed(1)}ms`);
    if (Math.max(...errs) > 1.5) notes.bad = true;
  }
  assert.ok(!notes.bad, notes.join('; ')); return notes.join('; ');
});

test('slip: scratching and looping land where the track would have been; off, they do not', () => {
  for (const on of [true, false]) {
    let c = ready(), p = c.pos; c.slipOn = on; c.scratch(p + 3000); run(c, 12800); c.release();
    assert.ok(Math.abs(c.pos - (on ? p + 12800 : p + 3000)) < 2, `scratch, slip ${on}`); assert.ok(c.playing); const y = run(c, 5120); assert.ok(step(y) < 0.09, 'click');
    c = ready(); p = c.pos; c.slipOn = on; c.setLoop({ a: p, b: p + 3000 }); run(c, 12800); assert.ok(c.pos < p + 3000); const at = c.pos; c.setLoop(null);
    assert.ok(Math.abs(c.pos - (on ? p + 12800 : at)) < 2, `loop, slip ${on}`);
  }
  const c = ready(), p = c.pos; c.slipOn = true; c.setLoop({ a: p, b: p + 3000 }); run(c, 6400); c.seek(p + 60000); assert.equal(c.slip, null); // a jump out of the loop wins
});
