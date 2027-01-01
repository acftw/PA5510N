import assert from 'node:assert/strict';
import { analyze, sameTempo, SURE } from '../src/analysis.js';
import { DEMOS, renderDemo } from '../src/demo.js';
import { planMix, keyShift } from '../src/automix.js';
import { camelotName, keyDistance, matchRatio, mod } from '../src/music.js';
import { test } from './harness.mjs';

test('camelot wheel', () => {
  assert.equal(camelotName({ pc: 9, minor: true }), '8A'); assert.equal(camelotName({ pc: 0 }), '8B'); assert.equal(camelotName({ pc: 6, minor: true }), '11A');
  assert.equal(keyDistance({ pc: 9, minor: true }, { pc: 4, minor: true }), 1); assert.equal(matchRatio(174, 87), 1);
  assert.equal(keyShift({ pc: 1, minor: true }, { pc: 0, minor: true }), -1);
});

const infos = DEMOS.map((d) => ({ d, ...renderDemo(d) })).map((x) => { const t = Date.now(); return { ...x, a: analyze(x.L, x.R, x.sr), ms: Date.now() - t }; });
for (const { d, a, ms } of infos) test(`analysis: ${d.title}`, () => {
  const bar = 240 / d.bpm, err = mod(a.offset - 0.12 + bar / 2, bar) - bar / 2;
  const note = `bpm ${a.bpm} grid ${(err * 1000).toFixed(1)}ms key ${camelotName(a.key)} intro ${((a.introEnd - 0.12) / bar).toFixed(2)} outro ${((a.outro - 0.12) / bar).toFixed(2)} end ${((a.end - 0.12) / bar).toFixed(2)} phrase ${a.phrase} energy ${a.energy} ${ms}ms`;
  assert.ok(Math.abs(a.bpm - d.bpm) < 0.02, note); assert.ok(Math.abs(err) < 0.008, note);
  assert.ok(keyDistance(a.key, { pc: d.root, minor: d.minor }) <= 1, note); // relative major/minor share the same notes assert.equal(Math.round((a.introEnd - 0.12) / bar), 16, note);
  return note;
});
test('analysis: fractional tempo at 48 kHz', () => {
  const { L, R } = renderDemo({ ...DEMOS[0], bpm: 121.37 }, 48000), a = analyze(L, R, 48000);
  assert.ok(Math.abs(a.bpm - 121.37) < 0.02, String(a.bpm)); return a.bpm;
});
test('analysis: no tempo is favoured, and half and double are one pulse', () => {
  const sr = 22050, rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1; })(), out = [];
  for (const bpm of [85, 75, 100, 112, 140, 174]) { // half-time: kick on one, snare on three of the double count, hats on the eighths
    const spb = 60 / bpm, slow = bpm < 100, L = new Float32Array(Math.round(64 * 4 * spb * sr * (slow ? 0.5 : 1))), put = (t, f, len) => { for (let i = 0, a = Math.round(t * sr); i < len * sr && a + i < L.length; i++) L[a + i] += f(i / sr); };
    for (let b = 0; b * spb < L.length / sr; b++) { if (!slow || b % 2 === 0) put(b * spb, (x) => 0.7 * Math.sin(2 * Math.PI * 52 * x) * Math.exp(-x * 14), 0.25); if (b % 2) put(b * spb, () => 0.3 * rnd(), 0.08); for (const e of [0, 0.25, 0.5, 0.75]) put((b + e) * spb, () => 0.1 * rnd(), 0.02); }
    const a = analyze(L, L, sr); assert.ok(sameTempo(a.bpm, bpm, 0.001), `${bpm} read as ${a.bpm}`); assert.ok(a.sure > SURE, `${bpm} sure ${a.sure}`); assert.ok(Math.abs(analyze(L, L, sr, 90).bpm - 90) < 0.6, 'the tempo you type wins'); out.push(`${bpm}→${a.bpm}`);
  }
  return out.join(' ');
});
test('analysis: silence and very short files do not crash', () => { for (const n of [0, 100, 44100, 441000]) { const z = new Float32Array(n); const a = analyze(z, z, 44100); assert.ok(Number.isFinite(a.bpm + a.offset + a.mixIn + a.end + a.energy)); } });

test('mix plans: every demo pair, style and length', () => {
  let n = 0;
  for (const x of infos) for (const y of infos) if (x !== y) for (const style of ['auto', 'bass', 'filter', 'echo']) for (const bars of [4, 8, 16, 32]) for (const maxPlay of [0, 60]) for (const now of [0, 60, 110]) {
    const from = { a: x.a }, to = { a: y.a }, p = planMix({ from, to, now, tempo: 1, key: x.a.key, bars, style, maxPlay });
    const bar = 240 / x.a.bpm, at = (p.start - x.a.offset) / bar;
    assert.ok(p.start > now && p.start < x.a.duration, `start ${p.start}`); assert.ok(Math.abs(at - Math.round(at)) < 1e-6, 'not on a bar');
    if (p.type !== 'echo') assert.ok(p.start + p.bars * bar <= x.a.end + bar + 0.1, `runs past the end: ${JSON.stringify(p)}`);
    const b = ((p.inPos - y.a.offset) * y.a.bpm) / 60; assert.ok(Math.abs(b - Math.round(b)) < 1e-6, 'incoming off beat'); n++;
  }
  return `${n} plans`;
});

