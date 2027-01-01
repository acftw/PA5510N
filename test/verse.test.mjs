import assert from 'node:assert/strict';
import { planVerse, mashupAt, lengthOf, LEAD, STEP } from '../src/mashup.js';
import { planMix } from '../src/automix.js';
import { analyze } from '../src/analysis.js';
import { test } from './harness.mjs';

/** A song from a list of [name, bars]; the names say what plays. */
const LEVEL = { intro: [0, 40, 60, 60, 0], groove: [0, 110, 100, 90, 90], drop: [0, 120, 120, 100, 100], break: [0, 60, 10, 3, 3], verse: [90, 60, 40, 35, 35], sungBreak: [90, 60, 10, 3, 3], light: [0, 90, 80, 35, 35], outro: [0, 30, 60, 60, 0] };
function song(bpm, parts, key = { pc: 5, minor: true }, offset = 0.1) {
  const bar = 240 / bpm, rows = parts.flatMap(([p, n]) => Array(n).fill(p)), n = rows.length, len = Math.ceil((offset + n * bar) / STEP) + 4;
  const lane = (k) => Uint8Array.from({ length: len }, (_, i) => LEVEL[rows[Math.min(n - 1, Math.max(0, Math.floor((i * STEP + 0.05 - offset) / bar)))]][k]);
  const words = rows.flatMap((p, b) => (LEVEL[p][0] ? [0.02, 0.2, 0.4, 0.6].map((x, i) => [offset + (b + x) * bar, (i ? 'w' : 'W') + ((b * 7 + i * 3) % 41)]) : []));
  return { words, map: { v: lane(0), m: lane(1), d: lane(2), k: lane(3), b: lane(4), tv: 1, ti: 1 }, a: { bpm, offset, phrase: 0, key, mixIn: offset, introEnd: offset + 16 * bar, outro: offset + (n - 8) * bar, end: offset + n * bar, duration: len * STEP, loudness: -10, energy: 6 } };
}
const bed = () => song(130, [['intro', 16], ['groove', 24], ['verse', 24], ['light', 8], ['break', 16], ['drop', 16], ['light', 16], ['outro', 16]]);
const guest = () => song(126, [['intro', 36], ['verse', 24], ['groove', 24], ['break', 4], ['verse', 24], ['drop', 24], ['outro', 24]], { pc: 8, minor: false });
const barAt = (s, t) => (t - s.a.offset) / (240 / s.a.bpm);

test('verse mashup: the verse ends on the old drop, the next verse returns 64 beats after it, once the drop is over', () => {
  const from = bed(), to = guest(), p = planVerse({ from, to, now: 5 }); assert.ok(p, 'no plan');
  const a = barAt(from, p.start) + LEAD, b = barAt(to, p.inPos) + LEAD, len = p.verse.drop;
  assert.ok(Math.abs(a + len - 88) < 1e-6, `ends at ${a + len}`); assert.ok(Math.abs(b + len - 60) < 1e-6); assert.ok(Math.abs(a + p.verse.back - 104) < 1e-6);
  assert.ok(Math.abs(b + p.verse.back + p.jump.bars - 88) < 1e-6, 'second verse'); assert.ok(p.jump.at > LEAD + len && p.jump.at < LEAD + p.verse.back); assert.ok(a + p.verse.end <= 136 + 1e-6);
  assert.equal(planMix({ from, to, now: 5, tempo: 1, key: from.a.key, style: 'mashup' }).verse?.drop, len);
});
test('verse mashup: only when it fits; otherwise the usual mashup', () => {
  const from = bed(), to = guest(), late = from.a.offset + 90 * (240 / 130);
  assert.equal(planVerse({ from, to, now: late }), null); assert.equal(planVerse({ from, to: { ...to, words: null }, now: 5 }), null);
  assert.equal(planVerse({ from, to: song(126, [['intro', 36], ['verse', 24], ['drop', 60]], { pc: 8, minor: false }), now: 5 }), null); // no second verse
  for (const o of [{ asap: true }, { maxPlay: 60 }]) assert.ok(!planMix({ from, to, now: 5, tempo: 1, key: from.a.key, style: 'mashup', ...o }).verse);
  assert.ok(!planMix({ from: { ...from, mixOut: 100 }, to, now: 5, tempo: 1, key: from.a.key, style: 'mashup' }).verse);
});
test('verse mashup: never two singers or two basslines, never silence, no jump you could hear, ends as the plain new song', () => {
  const p = planVerse({ from: bed(), to: guest(), now: 5 }), n = lengthOf(p); let last = 0;
  for (let i = 0; i <= n * 64; i++) {
    const x = i / 64, s = mashupAt(p, x); assert.ok(s.from.vocals * s.to.vocals < 0.26, `two singers at ${x}`); assert.ok(s.from.lo < -0.45 || s.to.lo < -0.45 || !s.to.beats, `two basslines at ${x}`); assert.ok(s.from.inst > 0.99); assert.ok(s.cross >= last - 1e-9); last = s.cross;
    if (x < LEAD + p.verse.full) { const g = Math.min(1, 1.12 * Math.cos((s.cross * Math.PI) / 2)) * 10 ** ((12 * s.from.trim) / 20); assert.ok(Math.abs(g - 1) < 0.01, `the groove drops to ${g} at ${x}`); }
    if (Math.abs(x - p.jump.at) < 1) assert.equal(s.to.vocals + s.to.inst + s.to.beats, 0, 'jump is heard');
  }
  const z = mashupAt(p, n); assert.equal(z.cross, 1); assert.deepEqual([z.to.vocals, z.to.inst, z.to.beats, z.to.lo], [1, 1, 1, 0]); assert.ok(Math.abs(z.to.trim) < 1e-9);
  const drop = mashupAt(p, LEAD + p.verse.drop + 1); assert.equal(drop.from.vocals, 0); assert.equal(mashupAt(p, LEAD + p.verse.drop + 5).from.vocals, 1); assert.equal(drop.to.vocals, 0); assert.equal(drop.from.reverb, false); assert.equal(mashupAt(p, LEAD + p.verse.drop - 1).from.reverb, true);
});
test('verse mashup: the voice is at full volume from its first word, both times', () => {
  const p = planVerse({ from: bed(), to: guest(), now: 5 }), V = p.verse, gain = (x) => { const s = mashupAt(p, x); return s.to.vocals * Math.min(1, 1.12 * Math.sin((s.cross * Math.PI) / 2)) * 10 ** ((12 * s.to.trim) / 20); };
  assert.equal(mashupAt(p, LEAD).to.vocals, 1); assert.equal(mashupAt(p, LEAD + V.back).to.vocals, 1); assert.ok(Math.abs(gain(LEAD) - gain(LEAD + 10)) < 0.01);
  const quiet = { ...p, mix: { voice: -0.2, music: 0 } }, at = (x) => { const s = mashupAt(quiet, x); return Math.min(1, 1.12 * Math.sin((s.cross * Math.PI) / 2)) * 10 ** ((12 * (s.to.trim + 0.3 * s.to.lo)) / 20); };
  for (let x = LEAD + V.back; x <= lengthOf(p); x += 0.25) assert.ok(at(x) > 0.99 && at(x) < 1.01, `voice at ${at(x)} at ${x}`);
});
test('verse mashup: the new music grows in, nothing switches on at once', () => {
  const p = planVerse({ from: bed(), to: guest(), now: 5 }), V = p.verse, step = 1 / 16; let was = mashupAt(p, LEAD + V.back + 1);
  for (let x = LEAD + V.back + 1 + step; x <= lengthOf(p); x += step) { const s = mashupAt(p, x); for (const k of ['inst', 'beats', 'lo', 'trim']) assert.ok(Math.abs(s.to[k] - was.to[k]) < 0.06, `${k} jumps at ${x}`); assert.ok(s.to.inst >= s.to.beats - 1e-9 && s.to.inst >= was.to.inst - 1e-9); was = s; }
  const early = mashupAt(p, LEAD + V.full - 3); assert.ok(early.to.inst > 0.2 && early.to.inst < 0.6, `${early.to.inst} three bars before`);
});
test('analysis: beat one is where the bass comes back, when nothing else decides it', () => {
  const sr = 22050, bpm = 130, spb = 60 / bpm, secs = 96 * 4 * spb, x = new Float32Array(Math.ceil(secs * sr));
  for (let b = 0; b < 96 * 4; b++) { // each 16 bars: 14 full, 2 without kick and bass; a loud fill on the last beat of the gap pulls the change one beat early
    const bar = Math.floor(b / 4) % 16, gap = bar >= 14, fill = gap && bar === 15 && b % 4 === 3, a = Math.floor(b * spb * sr);
    for (let i = 0; i < spb * sr && a + i < x.length; i++) { const t = i / sr; let v = 0.06 * Math.sin(2 * Math.PI * 440 * t); if (!gap) v += 0.7 * Math.exp(-t * 14) * Math.sin(2 * Math.PI * 55 * t) + 0.25 * Math.sin(2 * Math.PI * 65 * t); if (fill) v += 0.25 * Math.sin(2 * Math.PI * 660 * t) + 0.2 * (((i * 7919) % 200) / 100 - 1) * Math.exp(-t * 6); x[a + i] = v; }
  }
  const r = analyze(x, x, sr), bar = 4 * spb, off = Math.min(r.offset % bar, bar - (r.offset % bar)); assert.ok(off < 0.03, `beat one is ${(r.offset / spb).toFixed(2)} beats in`);
});
