import assert from 'node:assert/strict';
import { beatStop, dropRuns } from '../src/settle.js';
import { lastBar, dropsOf, leaving, onCue } from '../src/leave.js';
import { planMix, blendAt } from '../src/automix.js';
import { waysOf } from '../src/vary.js';
import { follows, heardFrom, AutoDJ } from '../src/automix.js';
import { test } from './harness.mjs';

const BAR = 1.875, song = (a = {}, o = {}) => ({ id: 'x', title: 'x', artist: 'x', mixIn: null, mixOut: null, ...o, a: { bpm: 128, offset: 0, phrase: 0, mixIn: 0, introEnd: 16 * BAR, outro: 120 * BAR, end: 136 * BAR, duration: 136 * BAR, key: { pc: 0, minor: true }, energy: 5, loudness: -10, breaks: [], builds: [], ...a } });
const builds = (...d) => d.map((b) => [(b - 8) * BAR, b * BAR]), breaks = (...b) => b.map((x) => x * BAR), at = (t) => Math.round(t / BAR), go = (from, to, o = {}) => planMix({ from, to, now: 5, tempo: 1, key: from.a.key, bars: 16, ...o });
test('ending: found where the beat stops, not where the file does', () => {
  const low = new Uint8Array(150 * 136 * BAR).fill(3); for (let i = 0; i < 100 * BAR * 150; i++) low[i] = 150; assert.equal(at(beatStop(song().a, [low, low, low])), 100); assert.equal(lastBar(song({ stop: 100 * BAR })), 100); assert.equal(lastBar(song()), 136);
});
test('ending: no mix goes on after the old song has stopped', () => {
  let n = 0; for (const stop of [70, 88, 100, 113, 136]) for (const d of [[], [40], [32, 64], [40, 88]]) for (const intro of [[8], [16], [32], [64], []]) for (const kick of [0, null]) for (const o of [{}, { bars: 32 }, { bars: 8 }, { style: 'filter' }, { style: 'lift' }, { style: 'mashup' }, { asap: true, now: (stop - 3) * BAR }, { now: (stop - 20) * BAR }]) {
    const from = song({ stop: stop * BAR, outro: Math.min(120, stop) * BAR, builds: builds(...d.filter((x) => x < stop - 8)) }), to = song({ kick, breaks: breaks(...intro) }), p = go(from, to, o); n++;
    assert.ok(p.type === 'echo' || p.start / BAR + p.bars <= stop + 1e-6, JSON.stringify([stop, d, intro, o, p]));
    for (const w of waysOf({ from, to, now: 5, tempo: 1, key: from.a.key, bars: 16, ...o }, planMix, follows)) assert.ok(w.plan.type === 'echo' || w.plan.start / BAR + w.plan.bars <= stop + 1e-6, w.key);
  } return `${n} mixes`;
});
test('drops: where kick and bass come in together and stay, not a kick alone, a bass alone or a fill', () => {
  const wave = (plan) => { const low = new Uint8Array(Math.round(150 * plan.reduce((n, p) => n + p[1], 0) * BAR)); let b = 0; for (const [k, n] of plan) { for (let i = Math.round(b * BAR * 150); i < Math.min(low.length, Math.round((b + n) * BAR * 150)); i++) { const x = ((i / 150) / (BAR / 4)) % 1; low[i] = k === 'both' ? (x < 0.2 ? 220 : 170) : k === 'kick' ? Math.max(4, 220 - 700 * x) : k === 'bass' ? 70 : 4; } b += n; } return [low, low, low]; };
  const p = wave([['kick', 32], ['bass', 8], ['none', 8], ['both', 32], ['bass', 16], ['none', 8], ['both', 15], ['kick', 1], ['both', 48], ['kick', 24]]), a = song({ end: 192 * BAR, outro: 176 * BAR }).a, d = dropRuns(a, p).map((x) => x.map(at)); assert.deepEqual(d, [[48, 80], [104, 168]]);
  assert.deepEqual(dropsOf({ a: { ...a, drops: dropRuns(a, p) } }), [48, 104]);
});
const two = (end, intro, o = {}) => [song({ builds: builds(40, 88), breaks: breaks(32, 80), stop: end * BAR, end: end * BAR, outro: (end - 8) * BAR }, o), song({ kick: 0, breaks: breaks(intro) })];
test('second drop: nothing of the new song is heard before 64 beats into it, whatever its intro', () => {
  for (const intro of [16, 24, 32, 48, 64, 80, 96]) for (const end of [128, 168, 240]) for (const style of ['auto', 'bass', 'filter']) {
    const [from, to] = two(end, intro), p = go(from, to, { style }); assert.ok(p.spot); assert.equal(at(p.start) + p.pre, 104); assert.equal(at(p.inPos), 0); assert.ok(p.bars <= intro, 'over before its breakdown'); assert.equal(p.spot, 'cue'); assert.equal(at(p.start), { 16: 96, 24: 88 }[intro] ?? 80, 'a 64 beat intro starts 32 beats into the drop, 96 as it lands, 128 or more 32 beats before it'); assert.equal(p.bars - p.pre, intro > 32 ? 16 : 8); assert.ok(blendAt(p, p.pre).to.filter < -0.7 && blendAt(p, p.pre).to.vol < 0.01, 'filter closed, volume down'); assert.ok(blendAt(p, p.pre + (p.bars - p.pre) / 2).to.filter > -0.01, 'open by the bass change');
    for (let x = 0; x < p.pre - 0.01; x += 0.25) { const s = blendAt(p, x); assert.equal(s.to.vol, 0); assert.equal(s.cross, 0); assert.equal(s.from.vol, 1); assert.ok(Math.abs(s.from.lo) < 1e-9); }
    const s = blendAt(p, p.pre + (p.bars - p.pre) * 0.4); assert.ok(s.to.vol > 0.3 && s.to.lo === -1); const e = blendAt(p, p.bars); assert.equal(e.cross, 1); assert.equal(e.from.vol, 0); assert.equal(e.to.lo, 0);
    for (const w of waysOf({ from, to, now: 5, tempo: 1, key: from.a.key, bars: 16, style }, planMix, follows)) assert.ok(at(w.plan.start) + (w.plan.pre || 0) >= 104 && at(w.plan.start) + (w.plan.pre || 0) <= 112, w.key);
  }
});
test('second drop: a song that is over sooner is left as late as a mix fits, and the mix is over before the beat stops', () => {
  for (const [end, t] of [[160, 104], [120, 104], [112, 104], [108, 104]]) { const [from, to] = two(end, 32), p = go(from, to); assert.equal(at(p.start) + (p.pre || 0), t, `ends at ${end}`); assert.ok(at(p.start) + p.bars <= end); }
  const [from, to] = two(240, 32, { mixOut: 60 * BAR }); assert.equal(at(go(from, to).start), 60, 'your own marker wins'); assert.equal(leaving(song()), null);
});
/** A deck and an Auto DJ, without sound, to play a song against the clock. */
function stage(from, to, pos = 0) {
  const deck = (track, id) => ({ id, track, grid: track.a, bpm: track.a.bpm, key: track.a.key, duration: track.a.end + 5, playing: !id, pos: id ? 0 : pos, p: { tempo: 1 }, parts: { state: 'none' }, state: { loop: null, rate: 1 }, time() { return this.pos; }, seek(t) { this.pos = t; }, set() {}, play() { this.playing = true; },
    region(a, b) { this.state.loop = this.asked = a == null ? null : { a, b }; if (a != null && (this.pos >= b || this.pos < a)) this.pos = a + (((this.pos - a) % (b - a)) + (b - a)) % (b - a); } });
  const decks = [deck(from, 0), deck(to, 1)], e = { decks, ctx: { currentTime: 0, sampleRate: 1 }, cross: -1, setCross() {}, other: (d) => decks[1 - d.id], emit() {}, addEventListener() {} };
  const dj = new AutoDJ(e, { tracks: [from, to], get: () => null }); clearInterval(dj.timer); dj.lookForVoice = () => {}; dj.mash = () => {}; dj.changed = () => {};
  dj.opts.variety = false; dj.enabled = true; dj.cur = decks[0]; dj.next = decks[1]; dj.phase = 'play'; dj.chosenByUser = true; dj.note = (x) => (dj.told = x); return { dj, c: decks[0] };
}
/** Plays on until the mix starts, jumping where `jumps` says: { seconds played: bar }. Returns the bars of the drop heard. */
async function play({ dj, c }, second, jumps = {}, act = {}) {
  let bars = 0; const todo = Object.entries(jumps), acts = Object.entries(act);
  for (let t = 0; t < 900; t += 0.05) {
    if (todo.length && t >= +todo[0][0]) { c.pos = dj.cur.grid.offset + todo.shift()[1] * BAR; const l = c.state.loop; if (l && (c.pos < l.a || c.pos > l.b)) c.state.loop = null; } // as the sound engine does
    if (acts.length && t >= +acts[0][0]) acts.shift()[1](dj, c);
    await dj.whilePlaying(); if (dj.phase === 'mix') return bars; c.pos += 0.05; if (c.pos > c.duration) return -1; if ((c.pos - c.grid.offset) / BAR >= second) bars += 0.05 / BAR; const l = c.state.loop; if (l && c.pos >= l.b) c.pos -= l.b - l.a;
  }
  return -2;
}
const songs = (end) => { const [a, b] = two(end, 32); return [{ ...a, id: 'x', title: 'x' }, { ...b, id: 'y', title: 'y' }]; };
test('hard rule: 64 beats of the second drop, at most 96, and the song is never looped', async () => {
  const again = { 130: (d) => d.replan(), 150: (d) => d.replan(), 180: (d) => { d.plan = null; } };
  for (const end of [112, 120, 136, 150, 176, 200]) for (const [name, jumps, act] of [['played', {}], ['jump near the end', { 20: end - 9 }], ['jump into the drop', { 20: 95 }], ['replanned', {}, again]]) {
    const s = stage(...songs(end)); let loops = 0; s.c.region = () => loops++; await play(s, 88, jumps, act); assert.equal(loops, 0, `${end}, ${name}: no loop`); assert.ok(s.dj.told, `${end}, ${name}: a mix`);
    if (!jumps[20]) assert.ok(s.dj.told.heard >= 15.5 && s.dj.told.heard <= 24.5, `${end}, ${name}: ${s.dj.told.heard}`);
  }
});
test('second drop: a short intro still starts 32 beats in when there are bars before its first kick', () => {
  const [from] = two(240, 32), late = song({ kick: 8 * BAR, breaks: breaks(16) }), p = go(from, late); assert.ok(onCue(from, late)); assert.equal(at(p.start), 96); assert.equal(at(p.inPos), 0); assert.equal(p.pre, 8, 'its first kick lands as the transition starts');
  const short = song({ kick: 0, breaks: breaks(8) }), q = go(from, short); assert.ok(!onCue(from, short)); assert.equal(at(q.start) + (q.pre || 0), 104); assert.equal(at(q.inPos), 0, 'its first beat is not lost');
});
test('second drop, hard rule: 96 beats of intro start as it lands, 128 start 32 beats before it, heard 64 beats in; a buildup is not intro', () => {
  const [from] = two(240, 32), when = (a) => { const p = go(from, song({ kick: 0, ...a })); assert.equal(at(p.start) + p.pre, 104); return at(p.start) - 88; };
  assert.deepEqual([16, 24, 32].map((n) => when({ breaks: breaks(n) })), [8, 0, -8]); assert.deepEqual([15, 23, 31].map((n) => when({ breaks: breaks(n) })), [8, 0, -8]);
  assert.equal(when({ builds: builds(24), breaks: [] }), 8, '64 beats, then its buildup'); assert.equal(when({ builds: builds(40), breaks: [] }), -8);
  const late = planMix({ from, to: song({ kick: 0, breaks: breaks(32) }), now: 85 * BAR, tempo: 1, key: from.a.key, bars: 16 }); assert.equal(at(late.start) + late.pre, 104, 'chosen too late for that: still heard on time');
});

test('hard rule: it also holds when you jump about in the song', async () => {
  // where you jump to, and the bar the next song must be heard from: 64 beats into the drop (bar 88), or 96 when that has passed
  for (const [to, want] of [[70, 104], [80, 104], [84, 104], [89, 104], [92, 104], [97, 104], [102, 104], [106, 112]]) {
    const s = stage(...songs(240)); await play(s, 88, { 20: to }); assert.ok(s.dj.told, `to ${to}: a mix`); assert.equal(Math.round(heardFrom(s.dj.plan, s.c.track.a)), want, `jumped to bar ${to}`); assert.equal(s.dj.told.by, 'plan');
  }
  const twice = stage(...songs(240)); await play(twice, 88, { 20: 60, 30: 95, 31: 98 }); assert.equal(Math.round(heardFrom(twice.dj.plan, twice.c.track.a)), 104, 'jumped three times');
});
test('hard rule: a drop with hardly anything after it still plays its 64 beats, then echoes out, whatever the variety', () => {
  for (const end of [105, 106, 108, 110]) { const [from, to] = two(end, 32); for (const w of waysOf({ from, to, now: 5, tempo: 1, key: from.a.key, bars: 16, style: 'auto', split: false }, planMix, follows)) { assert.equal(w.plan.type, 'echo', `ends at ${end}`); assert.equal(at(w.plan.start), 104); } }
});
