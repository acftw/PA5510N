import assert from 'node:assert/strict';
import { test } from './harness.mjs';
import { lineStart, lineOf, balance, mashupAt, lengthOf, LEAD } from '../src/mashup.js';

// 120 BPM, so a bar is 2 s and a beat 0.5 s. `sung` lists the bars with a voice in them.
const song = (words, { sung = [...Array(32).keys()], v = 100, m = 100 } = {}) => {
  const n = 256, map = Object.fromEntries('vmdkb'.split('').map((k) => [k, new Uint8Array(n).fill(k === 'v' ? 0 : m)]));
  for (const b of sung) map.v.fill(v, b * 8, b * 8 + 8);
  return { a: { bpm: 120, offset: 0, end: 64, loudness: -13 }, words, map };
};
const say = (t, line) => line.split(' ').map((s, i) => [t + i * 0.3, s]), verse = [...say(16, 'We could bathe in all the lights'), ...say(20, 'Would you rise up and be with me'), ...say(24, 'High in the evening sky tonight')];

test('line: finds where a line starts, before or on the bar', () => {
  assert.ok(Math.abs(lineStart(song(verse), 16)) < 0.01); assert.ok(Math.abs(lineStart(song(verse), 16.8) - 1.6) < 0.01);
});
test('line: the middle of a long line is not a start', () => { const long = say(12, 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'); assert.equal(lineStart(song(long), 15), null); assert.ok(lineOf(song(long), 7.5, 8).q < 0.6); });
test('line: a whole verse is fine; holes, missing words and endless repeats are not', () => {
  assert.equal(lineOf(song(verse), 8, 8).q, 1);
  assert.match(lineOf(song(verse, { sung: [8, 9, 10, 14, 15] }), 8, 8).faults.join(), /3 bars without singing/);
  assert.match(lineOf(song([[60, 'x']]), 8, 8).faults.join(), /No clear words/);
  assert.match(lineOf(song([0, 1, 2, 3, 4, 5].flatMap((i) => say(16 + i * 2, 'Name of love'))), 8, 8).faults.join(), /same few words/);
});
test('balance: a quiet voice comes up, within reason, and says what is missing', () => {
  const at = (v) => balance(song(verse, { v }), 8, song(verse), 8, 8), near = at(100), low = at(50), lost = at(12);
  assert.ok(near.voice < 1 && near.music === 0 && near.short === 0); assert.ok(low.voice > 5 && low.short === 0, JSON.stringify(low)); assert.ok(lost.voice === 8 && lost.music === -3 && lost.short > 3);
});
test('balance: only lasts as long as the voice stands alone', () => {
  for (const over of ['to', 'from']) { const p = { over, pickup: 0, bars: 8, mix: { voice: 0.5, music: -0.2 } }, mid = mashupAt(p, LEAD + 4), end = mashupAt(p, lengthOf(p)), [s, m] = over === 'to' ? ['to', 'from'] : ['from', 'to'];
    assert.equal(mid[s].trim, 0.5); assert.equal(mid[m].trim, -0.2); assert.ok(Math.abs(end.to.trim) < 1e-9); }
});
