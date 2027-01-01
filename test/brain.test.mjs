import assert from 'node:assert/strict';
import { think } from '../src/brain.js';
import { planVerse, mashupAt, early, LEAD, STEP } from '../src/mashup.js';
import { test } from './harness.mjs';

/** Songs whose voice and music carry real notes, so harmony can be judged. */
const LEVEL = { intro: [0, 40, 60, 60, 0], groove: [0, 110, 100, 90, 90], drop: [0, 120, 120, 100, 100], break: [0, 60, 10, 3, 3], verse: [90, 60, 40, 35, 35], light: [0, 90, 80, 35, 35], outro: [0, 30, 60, 60, 0] };
const TONE = 0.4;
function song(title, bpm, parts, { voice = [0, 3, 7], music = [0, 3, 7], key = { pc: 0, minor: true }, lead = 0 } = {}) {
  const bar = 240 / bpm, off = 0.1, rows = parts.flatMap(([p, n]) => Array(n).fill(p)), n = rows.length, len = Math.ceil((off + n * bar) / STEP) + 4, at = (t) => rows[Math.min(n - 1, Math.max(0, Math.floor((t - off) / bar)))];
  const lane = (k) => Uint8Array.from({ length: len }, (_, i) => { const t = i * STEP + 0.05; return Math.max(LEVEL[at(t)][k], k ? 0 : LEVEL[at(t + lead * bar)][0]); }), r = Math.ceil((off + n * bar) / 0.4) + 4;
  const notes = (set) => Uint8Array.from({ length: r * 12 }, (_, i) => (set.includes(i % 12) ? 200 : 0));
  const words = rows.flatMap((p, b) => (LEVEL[p][0] ? [0.02, 0.2, 0.4, 0.6].map((x, i) => [off + (b + x) * bar, (i ? 'w' : 'W') + title + (b * 4 + i)]) : []));
  return { title, artist: title, words, map: { v: lane(0), m: lane(1), d: lane(2), k: lane(3), b: lane(4), tv: notes(voice), ti: notes(music) }, a: { bpm, offset: off, phrase: 0, key, energy: 6, loudness: -10, mixIn: off, introEnd: off + 16 * bar, outro: off + (n - 8) * bar, end: off + n * bar, duration: off + n * bar } };
}
const bed = (o) => song('Bed', 128, [['intro', 16], ['groove', 24], ['verse', 24], ['groove', 8], ['break', 16], ['drop', 16], ['light', 16], ['outro', 16]], o);
const guest = (o) => song('Guest', 126, [['intro', 36], ['verse', 24], ['groove', 24], ['break', 4], ['verse', 24], ['drop', 24], ['outro', 24]], o);

test('brain: judges a pair that fits, and turns down tempos and tunes that do not', () => {
  const good = think({ from: bed(), to: guest(), now: 5 }); assert.ok(good.length && good[0].score >= 70, JSON.stringify(good.map((x) => [x.move, x.score]))); assert.ok(good.every((x, i) => !i || x.score <= good[i - 1].score)); assert.ok(good[0].why.length >= 3 && good[0].plan.start > 5);
  assert.deepEqual(think({ from: bed(), to: song('Guest', 150, [['intro', 36], ['verse', 24], ['drop', 40]]), now: 5 }), []);
  const off = { from: bed(), to: guest({ voice: [1, 4, 6, 8] }), now: 5 }, moved = think(off), kept = think({ ...off, matchKey: false }); assert.ok(moved[0].plan.shift !== 0 && moved[0].harmony > 0.8, 'a semitone would fix it'); assert.ok(!kept.length || kept[0].score < good[0].score - 15, `clash scored ${kept[0]?.score}`);
  assert.deepEqual(think({ from: bed(), to: { ...guest(), map: null }, now: 5 }), []);
});
test('brain: a line that starts before the bar is let in whole, with the old singer out of the way', () => {
  const g = guest({ lead: 0.375 }); assert.ok(Math.abs(early(g, 36) - 0.375) <= 0.125); assert.equal(early(guest(), 36), 0); assert.equal(early(g, 40), 0);
  const p = planVerse({ from: bed(), to: g, now: 5 }); assert.ok(p.verse.lead > 0.2 && p.verse.lead2 > 0.2);
  for (const [at, lead] of [[0, p.verse.lead], [p.verse.back, p.verse.lead2]]) { const s = mashupAt(p, LEAD + at - lead); assert.equal(s.to.vocals, 1); assert.equal(s.from.vocals, 0); assert.ok(s.cross >= 0.499); assert.equal(mashupAt(p, LEAD + at - lead - 0.2).to.vocals, 0); }
});
