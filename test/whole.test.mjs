import assert from 'node:assert/strict';
import { partial, bassOf } from '../src/whole.js';
import { leaving, dropsOf, kickIn, introOf } from '../src/leave.js';
import { kickRuns, kickBar } from '../src/settle.js';
import { planMix } from '../src/automix.js';
import { AutoDJ } from '../src/automix.js';
import { test } from './harness.mjs';

const BAR = 1.875, song = (o = {}) => ({ id: o.title || 'x', title: 'x', file: 'x.mp3', mixIn: null, mixOut: null, a: { bpm: 128, offset: 0, phrase: 0, mixIn: 0, introEnd: 16 * BAR, outro: 200 * BAR, end: 232 * BAR, duration: 232 * BAR, key: { pc: 0, minor: true }, energy: 5, loudness: -10, breaks: [], builds: [], ...o.a }, ...o, ...(o.a && { a: { bpm: 128, offset: 0, phrase: 0, mixIn: 0, introEnd: 16 * BAR, outro: 200 * BAR, end: 232 * BAR, duration: 232 * BAR, key: { pc: 0, minor: true }, energy: 5, loudness: -10, breaks: [], builds: [], ...o.a } }) });
test('whole: acapellas and stems are told apart by name, by sound, and once split', () => {
  for (const t of ['Latch (Acapella)', 'Rhythm of the Night (Acappella)', 'Bad Habits - Vocals Only', 'Birds (Isolated Vocals)', 'Quantum (Extended Mix) [vocals]', 'FINALLY_ACAPELLA_JOINSTEMS']) assert.equal(partial(song({ title: t })), 'voice', t);
  assert.equal(partial(song({ title: 'Quantum', file: 'Quantum%20%5Bvocals%5D.mp3' })), 'voice'); assert.equal(partial(song({ title: 'Love Parade - STEMS - 04 - Lead' })), 'part');
  for (const t of ['Fade Into Darkness (Vocal Club Mix)', 'Calling (Original Instrumental Mix)', 'System', 'Vocals of Fire']) assert.equal(partial(song({ title: t, a: { bass: 0.8 } })), '', t);
  assert.equal(partial(song({ a: { bass: 0.12 } })), 'part'); assert.equal(partial(song({ map: { v: [90, 80], m: [5, 5], d: [0, 0] } })), 'voice'); assert.equal(partial(song({ map: { v: [90, 80], m: [90, 5], d: [80, 90] } })), '');
  const lane = (v) => Uint8Array.from({ length: 18000 }, () => v); assert.ok(bassOf([lane(15), lane(100), lane(40)]) < 0.2); assert.ok(bassOf([lane(90), lane(100), lane(40)]) > 0.8);
});
test('whole: Auto DJ does not pick an acapella while there are songs, but plays one you queue', async () => {
  const tracks = [song({ title: 'Now' }), song({ title: 'Beta' }), song({ title: 'Gamma (Acapella)' })]; for (const t of tracks) t.id = t.title; const e = new EventTarget(); e.emit = () => {}; e.decks = [{ id: 0 }, { id: 1 }];
  const dj = new AutoDJ(e, { tracks, get: (id) => tracks.find((t) => t.id === id) }, null, null, async () => {}); dj.cur = { track: tracks[0], bpm: 128, key: tracks[0].a.key };
  for (let i = 0; i < 20; i++) assert.equal((await dj.pick()).title, 'Beta'); dj.queue = ['Gamma (Acapella)']; assert.equal((await dj.pick()).title, 'Gamma (Acapella)');
});
test('intro: extended or not, how long, and what comes after it decide how the song is brought in', () => {
  const from = song(), at = (a) => song({ a: { kick: 0, ...a } }), plan = (to) => planMix({ from, to, now: 5, tempo: 1, key: from.a.key, bars: 16 });
  for (const [bars, mix] of [[8, 8], [16, 16], [32, 32], [64, 32]]) { const to = at({ breaks: [bars * BAR] }), i = introOf(to), p = plan(to); assert.deepEqual([i.from, i.bars, i.then, i.extended], [0, bars, 'breakdown', bars >= 16]); assert.equal(p.bars, mix); assert.equal(p.inPos, 0); if (bars < 64) assert.equal(p.cut, bars, 'the old song is gone as it breaks down'); }
  assert.equal(introOf(at({ builds: [[24 * BAR, 32 * BAR]] })).then, 'drop'); assert.equal(introOf(at({})).then, 'song'); assert.equal(introOf(song()), null);
});
const builds = (...d) => d.map((b) => [(b - 8) * BAR, b * BAR]);
test('leave: the mix starts 64 beats after the second drop, never more than 96; only songs that can are picked', () => {
  const from = song({ a: { builds: builds(40, 88) } }), to = song(), o = { from, to, now: 5, tempo: 1, key: from.a.key }; assert.deepEqual(dropsOf(from), [40, 88]); assert.deepEqual(leaving(from), { second: 88, from: 104, to: 112, at: 104, ok: true });
  for (const style of ['bass', 'filter', 'auto']) { const p = planMix({ ...o, style }); assert.equal(Math.round(p.start / BAR) + p.pre, 104, 'heard 64 beats in'); assert.ok(p.pre >= 8, 'and runs by unheard before that'); }
  const short = song({ a: { builds: builds(40, 88), outro: 136 * BAR, end: 144 * BAR } }); const p = planMix({ ...o, from: short }); assert.equal(Math.round(p.start / BAR) + p.pre, 104); assert.equal(leaving(song({ a: { builds: [] } })), null); const one = leaving(song({ a: { builds: builds(40) } })); assert.equal(one.second, 40, 'a song with one drop is left by that one'); assert.equal(one.ok, false, 'and only plays when asked for'); assert.equal(leaving(song({ a: { builds: builds(40, 88), end: 104 * BAR } })).ok, false);
  assert.equal(Math.round(planMix({ ...o, from: { ...from, mixOut: 190 * BAR } }).start / BAR), 190, 'your own marker wins');
});
test('first kick: found in the waveform, and it is the first beat of the mix', () => {
  const wave = (first) => { const low = new Uint8Array(150 * 240).fill(8); for (let b = first * 4; b < 500; b++) for (let i = 0; i < 18; i++) { const j = Math.round(b * 0.46875 * 150) + i; if (j < low.length) low[j] = 200 - i * 9; } return [low, low, low]; }, a = song({ a: { end: 230 } }).a;
  for (const k of [0, 4, 8, 16]) assert.equal(kickBar({ ...a, kick: kickRuns(a, wave(k))[0][0] }), k); assert.deepEqual(kickRuns(a, [new Uint8Array(36000)]), []);
  const gap = wave(8); for (const p of gap) p.fill(8, Math.round(24 * BAR * 150), Math.round(40 * BAR * 150)); const runs = kickRuns(a, gap).map((r) => r.map((t) => Math.round(t / BAR))); assert.deepEqual(runs.slice(0, 1), [[8, 24]]); assert.equal(runs[1][0], 40);
  const cut = introOf(song({ a: { kick: 8 * BAR, kicks: [[8 * BAR, 24 * BAR]], introEnd: 40 * BAR } })); assert.deepEqual([cut.from, cut.end, cut.bars], [8, 24, 16], 'the intro is over where its kick stops');
  assert.equal(kickBar({ ...a, kick: 7.5 * BAR }), 8); assert.equal(kickBar({ ...a, kick: 8.25 * BAR }), 8);
  const from = song(), key = from.a.key; for (const [k, intro] of [[0, 32], [8, 8], [16, 40]]) for (const bars of [8, 16, 32]) { const to = song({ a: { kick: k * BAR, introEnd: intro * BAR } }), p = planMix({ from, to, now: 5, tempo: 1, key, bars }); assert.equal(p.inPos, k * BAR); assert.equal(Math.round(p.start / BAR) % 4, 0); }
  assert.equal(kickIn(song({ a: { kick: 40 * BAR } })), null, 'the beat only comes with the drop');
  const to = song({ a: { kick: 0, breaks: [16 * BAR] } }); assert.equal(planMix({ from, to, now: 5, tempo: 1, key, bars: 16 }).cut, 16);
});
test('asked for: a song you named is played although it has one drop, and its drop is heard before it goes', async () => {
  const two = (n) => song({ title: 'Tune ' + 'abcdefghij'[n], a: { builds: builds(40, 88) } }), all = [...'0123456'].map((n) => two(+n)), one = song({ title: 'Wanted', a: { bpm: 120, builds: builds(40), outro: 48 * BAR, end: 51 * BAR } }), lib = { tracks: [...all, one], get: (id) => lib.tracks.find((t) => t.id === id) };
  const dj = new AutoDJ({ decks: [], addEventListener() {} }, lib); dj.sleep = async () => {}; dj.cur = { track: all[0], bpm: 128, key: all[0].a.key, p: { tempo: 1 }, time: () => 0 }; dj.played = all.slice(0, 4).map((t) => t.id); assert.notEqual((await dj.pick())?.id, one.id, 'not by itself');
  dj.always = new Set([one.id]); one.a.bpm = 100; assert.notEqual((await dj.pick()).id, one.id, 'its beats cannot be matched'); one.a.bpm = 120; assert.equal((await dj.pick()).id, one.id); dj.played.push(one.id); assert.notEqual((await dj.pick()).id, one.id, 'once, then others again');
  one.a.bpm = 112; const p = planMix({ from: one, to: all[1], now: 5, tempo: 1, key: one.a.key, bars: 16, style: 'auto' }), d = dropsOf(one).pop(); assert.equal(p.type, 'echo'); assert.ok(p.start / (240 / 112) >= d + 7, `${p.start / (240 / 112)} after ${d}`);
});

test('"Mix now" waits for the next 8-bar line and starts the new song on its first kick', () => {
  const from = song({ a: { builds: builds(40, 88) } }), to = song({ a: { kick: 8 * BAR, kicks: [[8 * BAR, 40 * BAR]] } });
  for (const at of [50.2, 57, 63.9, 95]) { const p = planMix({ from, to, now: at * BAR, tempo: 1, key: from.a.key, asap: true }); assert.equal((Math.round(p.start / BAR) - 40) % 8, 0); assert.ok(p.start > at * BAR); assert.equal(p.inPos, 8 * BAR); }
});

test('the next song is one whose beats can be matched: 85 with 170 too, another tempo only when there is none of those left', async () => {
  const at = (bpm, i, more = {}) => { const k = 128 / bpm, t = song({ title: 'Tempo ' + bpm + 'abcdefghij'[i], a: { builds: builds(40, 88) } }); t.a = { ...t.a, bpm, outro: t.a.outro * k, end: t.a.end * k, duration: t.a.duration * k, builds: t.a.builds.map((x) => x.map((v) => v * k)), ...more }; return t; };
  const slow = [0, 1].map((i) => at(85, i)), fast = [0, 1].map((i) => at(170, i)), house = [...'01234567'].map((n) => at(128, +n)), lost = at(170, 5, { sure: 1.1 }), lib = { tracks: [...house, ...slow, ...fast, lost], get: (id) => lib.tracks.find((t) => t.id === id) };
  const dj = new AutoDJ({ decks: [], addEventListener() {} }, lib); dj.sleep = async () => {}; dj.cur = { track: slow[0], bpm: 85, key: slow[0].a.key, p: { tempo: 1 }, time: () => 0 }; const ids = new Set([slow[1], ...fast].map((t) => t.id));
  for (let i = 0; i < 30; i++) assert.ok(ids.has((await dj.pick()).id)); dj.played = [...ids]; assert.ok(!ids.has((await dj.pick()).id)); dj.played = [];
  dj.cur = { ...dj.cur, track: house[0], bpm: 128 }; for (let i = 0; i < 30; i++) assert.equal((await dj.pick()).a.bpm, 128);
  const p = (from, to) => planMix({ from, to, now: 5, tempo: 1, key: from.a.key, bars: 16, style: 'auto' }); assert.notEqual(p(slow[0], fast[0]).type, 'echo'); assert.equal(p(fast[0], lost).type, 'echo', 'never run together with a song of unknown tempo'); assert.notEqual(p(fast[0], { ...lost, mine: 170 }).type, 'echo', 'unless you said what it is');
});
