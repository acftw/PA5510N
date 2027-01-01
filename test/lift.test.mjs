import assert from 'node:assert/strict';
import { planMix, AutoDJ, liftAt, LIFT } from '../src/automix.js';
import { matchRatio, beatAt, mod } from '../src/music.js';
import { test } from './harness.mjs';

const song = (bpm, x = {}) => ({ ...x, id: String(bpm), title: String(bpm), a: { bpm, offset: 0.1, phrase: 0, mixIn: 0.1, introEnd: 0.1 + (16 * 240) / bpm, outro: 0.1 + (96 * 240) / bpm, end: 0.1 + (112 * 240) / bpm, duration: (113 * 240) / bpm, energy: 5, key: { pc: 1, minor: false }, loudness: -10, ...x.a } });
const plan = (from, to, o = {}) => planMix({ from, to, now: 5, tempo: 1, key: from.a.key, ...o });

test('tempo lift: used for a big step up only, in both songs on the bar', () => {
  const p = plan(song(130), song(150)), at = beatAt(song(130).a, p.start) / 4, b = beatAt(song(150).a, p.inPos) / 4;
  assert.equal(p.type, 'lift'); assert.equal(p.bars, 8); assert.ok(Math.abs(at - 87) < 1e-6, String(at)); assert.ok(Math.abs(b - 7) < 1e-6, String(b)); // drops at bar 96 of the old song and 16 of the new, cut one bar before
  assert.equal(plan(song(150), song(130)).type, 'echo'); assert.equal(plan(song(128), song(130)).type, 'bass'); assert.equal(plan(song(128), song(132), { style: 'lift' }).type, 'lift');
  assert.equal(plan(song(120), song(120 * LIFT + 1)).type, 'echo'); assert.equal(plan(song(130), song(150, { mixIn: 0.1 })).type, 'echo'); // no room before your marker
  const q = plan(song(130), song(150, { a: { introEnd: 0.1 } })); assert.equal(q.type, 'lift'); assert.ok(Math.abs(q.inPos - 0.1 - 7 * 1.6) < 1e-6); // hardly any intro: goes in deeper
  assert.equal(plan(song(130), song(150), { style: 'echo' }).type, 'echo');
});
test('tempo lift: the cut from No Money into Spaceships lands where the user made it', () => {
  const from = song(126, { a: { offset: 1.055, introEnd: 16.29, outro: 260.1, end: 260.1, duration: 261.9 } }), to = song(150, { a: { offset: 1.5765, introEnd: 4.776, outro: 167.98, end: 169.58, duration: 169.6 } });
  const p = plan(from, to, { startedAt: 1.055, maxPlay: 91.43 }), cut = p.start + (p.bars * 240) / 126, at = p.inPos + p.bars * 1.6;
  assert.equal(p.type, 'lift'); assert.equal(p.blend, true); assert.ok(Math.abs(cut - 90.58) < 0.05, String(cut)); assert.ok(Math.abs(at - 25.58) < 0.05, String(at));
  assert.equal(plan(from, { ...to, a: { ...to.a, key: { pc: 10, minor: false } } }).blend, false);
});
test('tempo lift: the old song stays at full level while the new one creeps in, then goes at once', () => {
  const old = (x) => Math.min(1, 1.12 * Math.cos((x * Math.PI) / 2)), neu = (x) => Math.min(1, 1.12 * Math.sin((x * Math.PI) / 2)), at = (beats, blend = true) => liftAt(1 - beats / 32, 8, blend).cross, dB = (g) => 20 * Math.log10(g);
  for (const [beats, want] of [[11, -10], [4, -6], [2, -4], [1, -2.5]]) assert.ok(Math.abs(dB(neu(at(beats))) - want) < 1, `${beats}: ${dB(neu(at(beats)))}`); // as measured in the user's recording
  assert.equal(at(20), 0); assert.ok(old(at(2)) > 0.9); assert.ok(old(at(1)) > 0.8); assert.equal(at(0), 1); assert.equal(at(1, false), 0); assert.equal(at(0, false), 1);
  let last = liftAt(0, 8, true); for (let i = 1; i <= 1000; i++) { const s = liftAt(i / 1000, 8, true); assert.ok(s.cross >= last.cross && s.speed >= last.speed); last = s; } assert.equal(last.speed, 1); assert.equal(liftAt(0, 8, true).trim, -0); assert.equal(last.trim, -0.25);
});
test('tempo lift: your own mix-out marker is where it cuts; "mix now" lifts right away', () => {
  const g = song(130), bar = 240 / 130, out = 0.1 + 40 * bar, p = plan({ ...g, mixOut: out }, song(150)); assert.ok(Math.abs(p.start + 8 * bar - out) < 1e-6);
  const q = plan(g, song(150), { now: 50, asap: true }); assert.ok(q.start > 50 && q.start < 50 + 2 * bar);
});

test('tempo lift: a song sung from the start never comes in deep, whether or not its words are known', () => {
  const bpm = 150, bar = 240 / bpm, n = 105, secs = n * bar, len = Math.ceil(secs / 0.25) + 8, lane = (f) => Uint8Array.from({ length: len }, (_, i) => f(Math.floor((i * 0.25) / bar)));
  const loud = (b) => (b >= 16 && b < 28) || (b >= 48 && b < 72) || b >= 88, map = { v: lane(() => 90), m: lane((b) => (loud(b) ? 110 : 40)), d: lane((b) => (loud(b) ? 110 : 20)), k: lane((b) => (loud(b) ? 90 : 5)), b: lane((b) => (loud(b) ? 90 : 5)) };
  const to = song(bpm, { map, a: { offset: 0, introEnd: 3.2, outro: secs, end: secs, duration: secs } }), words = Array.from({ length: n * 3 }, (_, i) => [i * bar / 3 + 0.1, 'w' + (i % 97)]);
  for (const t of [to, { ...to, words }]) { const p = plan(song(126), t), into = (p.inPos + p.bars * bar) / bar; assert.equal(p.type, 'lift'); assert.ok(into >= 8 && into <= 23.01, `comes in at bar ${into}`); }
});

/** Two decks on a simulated clock, following the real Auto DJ. */
class Sim {
  constructor() { this.t = 0; this.ctx = { sampleRate: 48000, get currentTime() { return sim.t; } }; this.cross = -1; this.decks = [0, 1].map((id) => new SimDeck(this, id)); const sim = this; }
  addEventListener() {} emit() {} other(d) { return this.decks[1 - d.id]; } setCross(x) { this.cross = x; }
}
class SimDeck {
  constructor(e, id) { Object.assign(this, { e, id, p: { tempo: 1, semis: 0, trim: 0, lo: 0, mid: 0, hi: 0, filter: 0, vol: 1 }, state: {}, parts: { state: 'none' }, pos: 0, playing: false, sync: false }); }
  get grid() { return this.track.a; } get bpm() { return this.grid.bpm * this.p.tempo; } get key() { return this.track.a.key; } get duration() { return this.track.a.duration; }
  time() { return this.pos; } seek(t) { this.pos = t; } set(k, v) { this.p[k] = v; } pushRate() {} pause() { this.playing = false; }
  play({ at = this.e.t, pos }) { this.pos = pos - (at - this.e.t) * this.p.tempo; this.playing = true; }
}
test('tempo lift: plays through, stays on the beat, new song creeps in, ends at the new tempo', async () => {
  const e = new Sim(), [a, b] = e.decks, dj = new AutoDJ(e, {}, null, null); a.track = song(130); b.track = song(150);
  Object.assign(dj, { enabled: true, cur: a, next: b, phase: 'play', startedAt: 0, chosenByUser: true }); a.playing = true; a.pos = 150;
  let worst = 0, began = null, cutAt = null, top = 0, last = 1, fader = -1;
  for (let i = 0; i < 6000 && cutAt === null; i++) {
    const h = 0.016 + (i % 3) * 0.002; e.t += h; for (const d of e.decks) if (d.playing) d.pos += h * d.p.tempo;
    if (b.sync) b.p.tempo = matchRatio(b.grid.bpm, a.bpm);
    const was = dj.phase; await dj.tick();
    if (dj.phase === 'mix') { began ??= e.t; assert.ok(e.cross >= fader - 1e-9 && e.cross <= 1); fader = e.cross; assert.ok(a.p.tempo >= last - 1e-9); last = top = a.p.tempo; const x = beatAt(a.grid, a.pos) - beatAt(b.grid, b.pos); worst = Math.max(worst, Math.abs(mod(x + 0.5, 1) - 0.5)); }
    if (was === 'mix' && dj.phase === 'play') cutAt = e.t;
  }
  assert.ok(cutAt, 'never cut'); assert.equal(e.cross, 1); assert.equal(a.playing, false); assert.equal(b.playing, true); assert.equal(dj.cur, b);
  assert.ok(Math.abs(top - 150 / 130) < 1e-3, String(top)); assert.equal(b.p.tempo, 1); assert.equal(a.p.trim, 0); for (const k of ['lo', 'mid', 'hi', 'trim']) assert.ok(Math.abs(b.p[k]) < 1e-9, k); assert.ok(a.p.tempo >= top && a.p.tempo <= 150 / 130 + 1e-9);
  const off = (beatAt(b.grid, b.pos) / 4 - 15) * (240 / 150); assert.ok(off > -0.025 && off < 0.02, `cut ${off}`); assert.ok(worst < 0.05, `drift ${worst} beats`);
  return `${(cutAt - began).toFixed(1)} s lift, cut ${(off * 1000).toFixed(0)} ms from the downbeat, ${(worst * 60000 / 150).toFixed(1)} ms apart at worst`;
});
