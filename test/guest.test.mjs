import assert from 'node:assert/strict';
import { AutoDJ } from '../src/automix.js';
import { Guest, silent } from '../src/guest.js';
import { DEFAULTS } from '../src/engine.js';
import { test } from './harness.mjs';

const BAR = 240 / 128;
/** Sung all the time, apart from the seconds in `gaps`. */
const song = (title, gaps = []) => ({ id: title, title, a: { bpm: 128, offset: 0, phrase: 0, mixIn: 0, introEnd: 16 * BAR, outro: 80 * BAR, end: 96 * BAR, duration: 96 * BAR, key: { pc: 0, minor: true }, energy: 5, loudness: -10, breaks: [], builds: [] }, map: { v: Array.from({ length: 800 }, (_, i) => (gaps.some(([a, b]) => i / 4 >= a && i / 4 < b) ? 0 : 60)) } });
class Sim {
  constructor() { const s = this; this.t = 0; this.cross = -1; this.on = []; this.ctx = { sampleRate: 48000, get currentTime() { return s.t; } }; this.decks = [0, 1, 2, 3].map((id) => new Deck(this, id)); }
  addEventListener(k, f) { if (k === 'tick') this.on.push(f); } emit() {} route() {} other(d) { return this.decks[1 - d.id]; } setCross(x) { this.cross = x; }
  run(sec, each = () => {}) { for (const end = this.t + sec; this.t < end; ) { this.t += 0.016; for (const d of this.decks) if (d.playing) d.pos += 0.016 * d.p.tempo; for (const f of this.on) f(); each(); } }
}
class Deck {
  constructor(e, id) { Object.assign(this, { e, id, p: { ...DEFAULTS }, parts: { state: 'none' }, state: { playing: false }, pos: 0, sync: false, track: null }); }
  get playing() { return this.state.playing; } get grid() { return this.track.a; } get bpm() { return 128 * this.p.tempo; } get key() { return this.track.a.key; }
  put(t) { this.track = t; this.state.playing = false; this.parts = { state: 'ready' }; this.p = { ...DEFAULTS }; return this; }
  time() { return this.pos; } seek(t) { this.pos = t; } set(k, v) { this.p[k] = v; } pushRate() {} region() {} pause() { this.state.playing = false; } play({ pos }) { this.pos = pos; this.state.playing = true; }
}
function setup(gaps, deck) { const e = new Sim(), [a, b, , d] = e.decks; a.put(song('old')); b.put(song('new', gaps)); const g = new Guest(e, deck || (() => d), async (x, t) => x.put(t), () => new Set()); e.on.push(() => g.tick()); return { e, a, b, d, g }; }

test('vocal deck: the voice is on D, the rest on its own deck, together one song at every moment', async () => {
  const { e, b, d, g } = setup([[20, 21]]); await g.want(b); assert.ok(g.ready(b)); b.play({ pos: 10 }); g.start(b, { pos: 10 }); let both = 0;
  b.p.lo = -0.6; b.p.trim = 0.3; g.sing(1); g.apply(); e.run(6, () => { assert.ok(Math.abs(d.p.vocals + b.p.vocals - 1) < 1e-9); assert.equal(d.p.lo, b.p.lo); assert.equal(d.p.trim, b.p.trim); assert.ok(Math.abs(d.pos - b.pos) < 1e-6); });
  assert.equal(d.p.vocals, 1); assert.equal(b.p.vocals, 0); assert.equal(d.p.inst, 0); assert.equal(d.p.beats, 0); g.release(); e.run(3); assert.equal(d.p.vocals, 1, 'waits while a line is sung');
  e.run(3, () => { if (d.playing && d.p.vocals > 0 && b.p.vocals > 0) both++; }); assert.equal(both, 0, 'changes in the gap'); assert.equal(b.p.vocals, 1); assert.equal(d.playing, false); assert.equal(d.p.lo, 0); assert.equal(g.active, false); assert.equal(d.with, null);
});
test('vocal deck: no gap for 16 bars, then it changes over half a beat without a dip', async () => {
  const { e, b, d, g } = setup([]); await g.want(b); b.play({ pos: 10 }); g.start(b, { pos: 10 }); g.sing(1); g.release(); e.run(16 * BAR - 0.1); assert.equal(d.p.vocals, 1); e.run(1, () => assert.ok(!d.playing || Math.abs(d.p.vocals + b.p.vocals - 1) < 1e-9)); assert.equal(b.p.vocals, 1); assert.equal(g.active, false);
  assert.ok(silent(song('x', [[4, 6]]), 4.2) && !silent(song('x', [[4, 6]]), 5.9) && !silent({}, 1));
});
test('vocal deck: what you do wins', async () => {
  let s = setup([]); s.d.put(song('yours')); await s.g.want(s.b); assert.equal(s.d.track.title, 'yours'); assert.equal(s.g.ready(s.b), false);
  s = setup([], () => null); await s.g.want(s.b); assert.equal(s.g.ready(s.b), false, 'two decks on screen: as before');
  for (const act of [(x) => x.d.pause(), (x) => x.d.put(song('yours')), (x) => x.b.pause()]) { s = setup([]); await s.g.want(s.b); s.b.play({ pos: 10 }); s.g.start(s.b, { pos: 10 }); s.g.sing(1); s.e.run(0.5); act(s); s.e.run(0.1); assert.equal(s.g.active, false); assert.equal(s.b.p.vocals, 1, 'the song has its voice'); assert.ok(!s.d.playing); }
  s = setup([]); await s.g.want(s.b); s.b.play({ pos: 10 }); s.g.start(s.b, { pos: 10 }); s.b.seek(60); s.e.run(0.1); assert.ok(Math.abs(s.d.pos - s.b.pos) < 0.02, 'the voice comes along');
});
for (const over of ['to', 'from']) test(`vocal deck: Auto DJ uses it for a whole mashup (${over === 'to' ? 'new' : 'old'} voice) and leaves it free`, async () => {
  const e = new Sim(), [a, b, , d] = e.decks, dj = new AutoDJ(e, { tracks: [], get: () => null }, async (x, t) => x.put(t), () => {}); dj.vocalDeck = () => d; a.put(song('old')); b.put(song('new', [[60, 61]])); a.play({ pos: 40 });
  Object.assign(dj, { enabled: true, cur: a, next: b, phase: 'play', startedAt: 0, chosenByUser: true, plan: { type: 'mashup', over, bars: 16, pickup: 0, start: 24 * BAR, inPos: 8 * BAR, tempo: 1, shift: 0 } }); let sang = 0;
  const owner = over === 'to' ? b : a; for (let i = 0; i < 100; i++) { await 0; e.run(0.5, () => { if (dj.phase === 'mix' && d.playing && d.p.vocals > 0.9) { sang++; assert.ok(owner.p.vocals < 0.11); assert.ok(Math.abs(d.pos - owner.pos) < 0.02); } }); }
  assert.ok(sang > 1000, String(sang)); assert.equal(dj.cur, b); assert.equal(b.p.vocals, 1); assert.equal(a.p.vocals, 1); assert.equal(d.playing, false); assert.equal(dj.guest.active, false); for (const k of ['vocals', 'trim', 'lo', 'filter', 'vol']) assert.equal(d.p[k] + 0, DEFAULTS[k], `${k} ${d.p[k]}`);
});
