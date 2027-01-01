import assert from 'node:assert/strict';
import { analyze } from '../src/analysis.js';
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

