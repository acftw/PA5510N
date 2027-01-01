import assert from 'node:assert/strict';
import { planFeature, Feature } from '../src/feature.js';
import { STEP } from '../src/mashup.js';
import { sectionsOf } from '../src/structure.js';
import { DEFAULTS } from '../src/engine.js';
import { AutoDJ } from '../src/automix.js';
import { test } from './harness.mjs';

const LEVEL = { intro: [0, 40, 60, 60, 0], groove: [0, 110, 100, 90, 90], drop: [0, 120, 120, 100, 100], break: [0, 60, 10, 3, 3], verse: [90, 60, 40, 35, 35], outro: [0, 30, 60, 60, 0] };
/** A split song from a list of [name, bars], all in one chord; the words of a verse are a new line every two bars. */
function song(title, bpm, parts, pc = 0) {
  const bar = 240 / bpm, rows = parts.flatMap(([p, n]) => Array(n).fill(p)), n = rows.length, len = Math.ceil((n * bar) / STEP) + 4, lane = (k) => Uint8Array.from({ length: len }, (_, i) => LEVEL[rows[Math.min(n - 1, Math.floor((i * STEP + 0.05) / bar))]][k]);
  const tone = () => { const x = new Uint8Array(Math.ceil(len / 2) * 12); for (let i = 0; i < x.length; i += 12) for (const k of [0, 3, 7]) x[i + ((k + pc) % 12)] = 100; return x; };
  const words = rows.flatMap((p, b) => (LEVEL[p][0] ? [0.02, 0.25, 0.45, 0.65].map((x, i) => [(b + x) * bar, (i || b % 2 ? 'w' : 'W') + b + i]) : []));
  return { id: title, title, artist: title, words, map: { v: lane(0), m: lane(1), d: lane(2), k: lane(3), b: lane(4), tv: tone(), ti: tone() }, a: { bpm, offset: 0, phrase: 0, key: { pc, minor: true }, mixIn: 0, introEnd: 16 * bar, outro: (n - 16) * bar, end: n * bar, duration: len * STEP, loudness: -10, energy: 6, breaks: [], builds: [] } };
}
const BAR = 240 / 128, bed = () => song('Speakers', 128, [['intro', 16], ['groove', 24], ['break', 24], ['drop', 32], ['verse', 24], ['drop', 32], ['outro', 16]]), voice = (pc) => song('Virus', 126, [['intro', 32], ['verse', 24], ['drop', 32], ['outro', 16]], pc);
test('third song: a whole passage over an instrumental stretch, ending where the drop lands', () => {
  const b = bed(), v = voice(0), p = planFeature({ bed: b, voice: v, now: 20, until: 160 * BAR }); assert.ok(p, 'no plan'); assert.ok(p.len >= 16); assert.equal(p.b + p.len <= 56, true); assert.ok(p.lands, JSON.stringify(p)); assert.equal(p.a + p.len, 64); assert.equal(p.shift, 0);
  assert.ok(sectionsOf(b).some((s) => s.name === 'Drop' && s.bar === 64)); assert.ok(p.out <= p.at && p.back >= p.end);
  assert.equal(planFeature({ bed: b, voice: v, now: 170 * BAR, until: 178 * BAR }), null, 'no room'); assert.equal(planFeature({ bed: b, voice: song('Fast', 150, [['intro', 32], ['verse', 24], ['drop', 32]]), now: 20, until: 160 * BAR }), null, 'tempo');
  const up = planFeature({ bed: b, voice: voice(1), now: 20, until: 160 * BAR }); assert.ok(!up || up.shift === -1);
});
class Sim {
  constructor() { const s = this; this.t = 0; this.ctx = { get currentTime() { return s.t; } }; this.decks = [0, 1, 2, 3].map((id) => new Deck(id)); } emit() {} route() {}
  run(sec, f, each = () => {}) { for (const end = this.t + sec; this.t < end; ) { this.t += 0.016; for (const d of this.decks) if (d.playing) { if (d.at > this.t) continue; d.pos += (d.at ? this.t - d.at : 0.016) * d.p.tempo; d.at = 0; } f.tick(); each(); } }
}
class Deck {
  constructor(id) { Object.assign(this, { id, p: { ...DEFAULTS }, parts: { state: 'none' }, state: {}, pos: 0, track: null, playing: false }); }
  get grid() { return this.track.a; } get bpm() { return this.track.a.bpm * this.p.tempo; } put(t) { this.track = t; this.playing = false; this.parts = { state: 'ready' }; } eject() { this.track = null; this.playing = false; }
  time() { return this.pos; } set(k, v) { this.p[k] = v; } region() {} pause() { this.playing = false; } play({ at = 0, pos }) { this.pos = pos; this.at = at; this.playing = true; }
}
async function setup() { const e = new Sim(), a = e.decks[0], d = e.decks[3], b = bed(), v = voice(0); a.put(b); a.playing = true; a.pos = 20; const f = new Feature(e, () => d, async (x, t) => x.put(t)), p = planFeature({ bed: b, voice: v, now: 20, until: 160 * BAR }); assert.ok(f.free()); await f.set(a, v, p); return { e, a, d, f, p, b }; }
test('third song: never two singers, voice full from its first word, in step, and everything is put back', async () => {
  const { e, a, d, f, p } = await setup(); let sang = 0; const lag = [];
  e.run(p.back + 6 - 20, f, () => { assert.ok(!(d.playing && d.p.vocals > 0.01 && a.p.vocals > 0.01)); if (d.p.vocals === 1 && d.track && a.pos > p.at + 0.1 && a.pos < p.end) { sang++; lag.push(Math.abs(d.pos - p.from - ((a.pos - p.at) * 128) / 126)); assert.equal(d.p.inst, 0); assert.equal(d.p.beats, 0); } });
  assert.ok(sang * 0.016 > p.len * BAR - 1.5, String(sang)); assert.ok(Math.max(...lag) < 0.03, String(Math.max(...lag))); assert.equal(f.active, false); assert.equal(d.track, null); assert.equal(a.playing, true); for (const k of ['vocals', 'trim', 'mid']) assert.equal(a.p[k] + 0, DEFAULTS[k]);
});
test('third song: what you do wins', async () => {
  for (const act of [(s) => s.d.pause(), (s) => s.a.pause(), (s) => (s.a.pos += 9), (s) => s.d.put(voice(3))]) { const s = await setup(); s.e.run(s.p.at + 5 - 20, s.f); assert.ok(s.f.singing); act(s); s.e.run(0.1, s.f); assert.equal(s.f.active, false); assert.equal(s.a.p.vocals, 1); }
  const s = await setup(); s.f.touch(s.a, 'vocals'); s.a.p.vocals = 0.4; s.e.run(s.p.at + 5 - 20, s.f); assert.equal(s.a.p.vocals, 0.4);
  const late = await setup(); late.d.parts.state = 'working'; late.e.run(late.p.at + 1 - 20, late.f); assert.equal(late.f.active, false, 'not split in time: left out'); assert.equal(late.a.p.vocals, 1); assert.equal(late.f.missed, 'Virus', 'so another one is looked for');
});
test('third song: a voice that is at hand goes before a better one that still has to be split; one that was late, or is done, makes room for another', async () => {
  const run = async (hand) => { const b = bed(), vs = ['Virus', 'Second', 'Third'].map((n) => ({ ...voice(0), id: n, title: n, artist: n })), e = Object.assign(new Sim(), { addEventListener() {} }), dj = new AutoDJ(e, { tracks: [b, ...vs], get: () => null }, async (x, t) => x.put(t), async () => {}, async () => {});
    dj.vocalDeck = () => e.decks[3]; dj.voices = async () => new Set(hand); e.decks[0].put(b); e.decks[0].playing = true; e.decks[0].pos = 20; Object.defineProperty(e.decks[0], 'key', { get: () => b.a.key }); Object.assign(dj, { enabled: true, cur: e.decks[0], phase: 'play', plan: { start: 160 * BAR } }); dj.rand = () => 0.5; await dj.lookForVoice(); return { dj, e, b }; };
  for (const id of ['Virus', 'Second', 'Third']) { const { dj } = await run([id]); assert.equal(dj.feature.track?.id, id); assert.ok(dj.feature.plan.at < 130 * BAR); }
  const { dj, e } = await run(['Virus', 'Second']), one = dj.feature.track.id; assert.equal(dj.again(dj.cur), false); e.decks[3].parts.state = 'working'; e.run(dj.feature.plan.at - 20, dj.feature); assert.equal(dj.feature.missed, one); e.decks[0].pos = 20; await dj.lookForVoice(); assert.ok(dj.feature.active); assert.notEqual(dj.feature.track.id, one);
  const far = await run([]); if (far.dj.feature.active) assert.ok(far.dj.feature.plan.at >= 130, 'time enough to split it');
});
