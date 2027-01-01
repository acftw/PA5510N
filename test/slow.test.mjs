import assert from 'node:assert/strict';
import { planMix, AutoDJ, climbBeats, afterIntro, heardFrom } from '../src/automix.js';
import { matchRatio, beatAt, mod } from '../src/music.js';
import { test } from './harness.mjs';

const song = (bpm, drops, bars, kick = 0, intro = 16) => { const B = 240 / bpm; return { id: `${bpm} ${bars}`, title: `${bpm}`, file: 'x.mp3', mixIn: null, mixOut: null, a: { bpm, offset: 0.1, phrase: 0, mixIn: 0.1, introEnd: 0.1 + intro * B, outro: 0.1 + (bars - 8) * B, end: 0.1 + bars * B, stop: 0.1 + bars * B, duration: (bars + 1) * B, energy: 5, key: { pc: 1, minor: false }, loudness: -10,
  kicks: [[0.1 + kick * B, 0.1 + intro * B]], kick: 0.1 + kick * B, drops: drops.map((d) => [0.1 + d * B, 0.1 + (d + 16) * B]), breaks: [[0.1 + intro * B, 0.1 + (intro + 8) * B]], builds: [] } }; };
const low = song(170, [28, 68], 85, 24, 8), house = song(128, [40, 88], 128), plan = (from, to, o = {}) => planMix({ from, to, now: 5, tempo: 1, key: from.a.key, ...o });
const barOf = (t, a) => ((t - a.offset) * a.bpm) / 240;

test('down to an 85 BPM song: an echo out, and it starts as its intro is over', () => {
  const p = plan(house, low); assert.equal(p.type, 'echo'); assert.equal(p.into, true); assert.equal(p.tempo, 1); assert.ok(Math.abs(barOf(p.inPos, low.a) - 8) < 1e-6); assert.equal(afterIntro(low), 8); assert.ok(Math.abs(barOf(p.start, house.a) - 104) < 1e-6, 'after 64 beats of the second drop');
  assert.ok(!plan(low, song(174, [28, 68], 120)).into); assert.ok(!plan(house, song(128, [32, 80], 130)).into); assert.ok(!plan(house, { ...low, a: { ...low.a, sure: 1.1 } }).into);
});
test('out of it: the new intro runs at 85 and is over exactly as the old song ends', () => {
  for (const bars of [85, 88, 100, 118, 150]) for (const to of [house, song(124, [40, 88], 128), song(128, [60, 100], 140, 0, 32)]) for (const now of [5, 60, 90, 108]) {
    const from = song(170, [28, 68], bars, 24, 8), p = plan(from, to, { now }); if (p.type !== 'climb') { assert.ok(now > 60, `${bars} ${now}`); continue; }
    const end = barOf(p.start, from.a) + 2 * p.bars, heard = heardFrom(p, from.a), into = barOf(p.inPos, to.a);
    assert.ok(Math.abs(p.tempo * to.a.bpm - 85) < 1e-9); assert.ok(Math.abs(into + p.bars - (to.id === '128 140' ? 32 : 16)) < 1e-6, 'ends with the intro'); assert.ok(into >= -1e-6); assert.ok(p.start >= now); assert.ok(end <= bars + 1e-6 && end > heard); assert.ok([8, 16].some((n) => Math.abs(end - heard - n) < 1e-6));
    if (now === 5) { assert.ok(heard >= 76 - 1e-6 && heard <= 92 + 1e-6, `heard from ${heard}`); assert.ok(bars > 92 || bars - end < 4); }
  }
  assert.notEqual(plan(low, song(170, [28, 68], 120, 0)).type, 'climb'); assert.equal(plan(low, house, { asap: true, now: 20 }).type, 'climb');
  for (const [a, b] of [[85, 128], [87, 126], [85, 124], [80, 130]]) { const n = climbBeats(a, b), s = (n * 60 * Math.log(b / a)) / (b - a); assert.ok(s >= 10 && s <= 12, `${a} to ${b}: ${s}`); }
});

class Sim { constructor() { this.t = 0; const sim = this; this.ctx = { sampleRate: 48000, get currentTime() { return sim.t; } }; this.cross = -1; this.decks = [0, 1].map((id) => new Deck(this, id)); } addEventListener() {} emit() {} other(d) { return this.decks[1 - d.id]; } setCross(x) { this.cross = x; } }
class Deck { constructor(e, id) { Object.assign(this, { e, id, p: { tempo: 1, semis: 0, trim: 0, lo: 0, mid: 0, hi: 0, filter: 0, vol: 1 }, state: {}, parts: { state: 'none' }, pos: 0, playing: false, sync: false }); }
  get grid() { return this.track.a; } get bpm() { return this.grid.bpm * this.p.tempo; } get key() { return this.track.a.key; } get duration() { return this.track.a.duration; } time() { return this.pos; } seek(t) { this.pos = t; } set(k, v) { this.p[k] = v; } pushRate() {} pause() { this.playing = false; } play({ at = this.e.t, pos }) { this.pos = pos - (at - this.e.t) * this.p.tempo; this.playing = true; } }
test('played through: on the beat at 85, the old song gone as the intro ends, then up to 128 in 10 to 12 seconds', async () => {
  const e = new Sim(), [a, b] = e.decks, dj = new AutoDJ(e, { tracks: [], get() {} }, null, null); a.track = low; b.track = house; Object.assign(dj, { enabled: true, cur: a, next: b, phase: 'play', startedAt: 0, chosenByUser: true }); a.playing = true; a.pos = 40;
  let worst = 0, gone = null, done = null, asked = 0, loud = false, last = 0; dj.choose = async () => { asked++; return null; };
  for (let i = 0; i < 12000 && done === null; i++) {
    const h = 0.016 + (i % 3) * 0.002; e.t += h; for (const d of e.decks) if (d.playing) d.pos += h * d.p.tempo; if (b.sync) b.p.tempo = b.half ? a.bpm / 2 / b.grid.bpm : matchRatio(b.grid.bpm, a.bpm);
    const was = dj.phase; await dj.tick();
    if (dj.phase === 'mix') { assert.ok(Math.abs(b.bpm - 85) < 1e-6); assert.equal(a.p.tempo, 1); const x = beatAt(a.grid, a.pos) / 2 - beatAt(b.grid, b.pos); worst = Math.max(worst, Math.abs(mod(x + 0.5, 1) - 0.5)); if (b.p.vol > 0.5) loud = true; }
    if (was === 'mix' && dj.phase === 'play') { gone = e.t; assert.ok(loud); assert.equal(a.playing, false); assert.ok(Math.abs(beatAt(b.grid, b.pos) / 4 - 16) < 0.03); assert.ok(Math.abs(beatAt(a.grid, a.pos) / 4 - 84) < 0.06); last = b.bpm; }
    else if (gone !== null) { assert.ok(b.bpm >= last - 1e-9); last = b.bpm; if (b.p.tempo === 1) done = e.t; else assert.equal(asked, 0); }
  }
  assert.ok(done, 'never up to speed'); const s = done - gone; assert.ok(s >= 10 && s <= 12, String(s)); assert.ok(worst < 0.03, String(worst)); for (const k of ['lo', 'mid', 'hi', 'trim', 'filter']) assert.ok(Math.abs(b.p[k]) < 1e-9, k); assert.equal(b.p.vol, 1);
  return `${s.toFixed(1)} s from 85 to 128, ${(worst * 60000 / 85).toFixed(1)} ms apart at worst`;
});
test('one or two 85 BPM songs in a house set, then back up; a set that began there stays there', async () => {
  const S = [0, 1, 2, 3].map((i) => song(170, [28, 68], 110 + i, 24, 8)), H = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => song(128, [40, 88], 128 + i)), lib = { tracks: [...S, ...H], get: (id) => lib.tracks.find((t) => t.id === id) }, dj = new AutoDJ({ decks: [], addEventListener() {} }, lib); dj.sleep = async () => {}; dj.opts.variety = true;
  const at = (t) => { dj.cur = { track: t, bpm: t.a.bpm, key: t.a.key, p: { tempo: 1 }, time: () => 5 }; }, seen = { up: 0, stay: 0 };
  for (let i = 0; i < 40; i++) { dj.played = [H[0].id, S[0].id]; at(S[0]); seen[(await dj.pick()).a.bpm === 128 ? 'up' : 'stay']++; } assert.ok(seen.up > 5 && seen.stay > 5, JSON.stringify(seen));
  for (let i = 0; i < 20; i++) { dj.played = [H[0].id, S[0].id, S[1].id]; at(S[1]); assert.equal((await dj.pick()).a.bpm, 128); dj.played = [S[0].id, S[1].id]; assert.equal((await dj.pick()).a.bpm, 170); }
  dj.always = new Set([S[2].id]); dj.played = H.slice(0, 4).map((t) => t.id); at(H[3]); assert.equal((await dj.pick()).id, S[2].id, 'an 85 BPM song you asked for comes up in a house set');
});
