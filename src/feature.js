// A third song's voice over the song that is playing, which then carries on. Copied from the user's own set: Virus sung over the instrumental of
// Turn Up The Speakers. The voice sings a whole passage on the vocal deck; the playing song's own singer is out while it does.
import { clamp, keyDistance, transpose, matchRatio } from './music.js';
import { barsOf, lineOf, lineStart, balance, stretch, early, wayIn, wayOut, MAX_STRETCH } from './mashup.js';
import { sectionsOf } from './structure.js';
import { notesOf, harmony } from './harmony.js';
import { sameSong, judge, GOOD } from './match.js';
import { partial } from './whole.js';
import { DEFAULTS } from './engine.js';
import { inDrop } from './leave.js';

export const ENOUGH = 66; // below this it is better left alone
const mean = (x, a, n) => { let s = 0; for (let i = a; i < a + n; i++) s += x[i] || 0; return s / n; };
const passages = new WeakMap();
/** Whole passages of singing worth lifting out: they start on a line and end after one. */
function passagesOf(t) {
  const sig = [t.a.bpm, t.a.offset, t.words?.length].join(), old = passages.get(t.map); if (old?.sig === sig) return old.out;
  const B = barsOf(t), secs = sectionsOf(t) || [], out = [], at = (b) => t.a.offset + b * B.bar, edge = (b) => { const x = lineStart(t, at(b)); return x !== null && x <= 1; }, quiet = (b) => B.sungAt(at(b) + B.bar / 16, at(b) + B.bar / 4) < 0.5;
  for (const len of [32, 24, 16]) for (const s of secs) for (let b = Math.max(2, s.bar); b < s.bar + s.bars && b + len <= B.n; b += 4) {
    if (!edge(b) || mean(B.sung, b, len) < 0.5 || mean(B.sung, b, 2) < 0.4 || !(edge(b + len) || quiet(b + len))) continue;
    const { q } = lineOf(t, b, len); if (q < 0.6) continue;
    out.push({ b, len, q: q + (s.bar === b ? 0.05 : 0) });
  }
  passages.set(t.map, { sig, out }); return out;
}
/**
 * The best way to sing `voice` over `bed` between `now` and `until` (seconds in the bed), or null: { a, b, len, at, end, from, shift, voice, music, score }.
 * `at`/`end`: when the voice comes in and is done, `out`/`back`: when the bed's own singer leaves and returns (bed seconds). `from`: where the voice is at `at`.
 */
export function planFeature({ bed, voice, now, until, tempo = 1, key = bed.a.key, matchKey = true }) {
  const SA = sectionsOf(bed), M = notesOf(bed), V = notesOf(voice), off = Math.abs(stretch(bed, voice, tempo) - 1); if (!SA || !M || !V || !voice.words?.length || off > MAX_STRETCH) return null;
  const A = barsOf(bed), g = bed.a, barA = (t) => (t - g.offset) / A.bar, first = Math.ceil(barA(now)), last = Math.floor(barA(Math.min(until, g.stop ?? g.end)) + 0.05), moved = (((key.pc - g.key.pc) % 12) + 18) % 12 - 6;
  const near = 1 - (off / MAX_STRETCH) ** 1.2, energy = 1 - Math.min(1, Math.abs(g.energy - voice.a.energy) / 5), spots = [];
  for (const s of SA) if (!['Intro', 'Outro'].includes(s.name)) for (let a = s.bar; a < s.bar + s.bars; a += 8) if (a >= first) spots.push([a, s]);
  let best = null;
  for (const { b, len, q } of passagesOf(voice)) for (const [a, s] of spots) {
    if (a + len > last || mean(A.sung, a, len) > 0.4 || A.sung[a] > 0.7) continue; // over its instrumental: its own singer has little to give up
    if (inDrop(bed, a, len) || (inDrop(bed, a - 1) && early(voice, b) > 0)) continue; // never over a drop, not even its first word
    if (mean(A.full, a, len) < 0.12) continue;
    const lands = SA.some((x) => x.name === 'Drop' && x.bar === a + len);
    const place = (lands ? 8 : 0) + ({ Groove: 4, Break: 4 }[s.name] || 0) - 12 * mean(A.sung, a, len) + (len > 16 ? 2 : 0);
    for (const k of matchKey ? [0, 1, -1, 2, -2] : [0]) {
      const parts = []; for (let i = 0; i + 8 <= len; i += 8) { const h = harmony(V, b + i, M, a + i, 8, k - moved); if (h !== null) parts.push(h); }
      const clash = keyDistance(transpose(voice.a.key, k), key); if (!parts.length && clash > 0) continue;
      const fit = parts.length ? 0.7 * (parts.reduce((x, y) => x + y, 0) / parts.length) + 0.3 * Math.min(...parts) : 0.5; if (fit < 0.3) continue;
      const score = (45 * (clash <= 1 ? Math.max(0.5, fit) : fit) + 18 * near + 15 * (1 - Math.min(3, clash) / 3) + 10 * energy + 12) * (0.5 + 0.5 * Math.min(1, q)) + place - 3 * Math.abs(k);
      if (!best || score > best.score) best = { a, b, len, shift: k, clash, fit, lands, score };
    }
  }
  if (!best) return null;
  const { voice: up, music, short } = balance(voice, best.b, bed, best.a, best.len); best.score = Math.round(best.score * (1 - 0.05 * Math.min(6, short))); if (best.score < ENOUGH) return null;
  const B = barsOf(voice), lead = early(voice, best.b), at = g.offset + (best.a - lead) * A.bar, end = g.offset + (best.a + best.len) * A.bar, from = voice.a.offset + (best.b - lead) * B.bar, stop = voice.a.offset + (best.b + best.len) * B.bar;
  const done = wayOut(voice, stop - B.bar / 2, stop + (inDrop(bed, best.a + best.len) ? 0 : B.bar / 4)) ?? stop; // its last word is whole, but gone before a drop
  const over = Math.min(end + ((done - stop) * A.bar) / B.bar, Math.max(end, g.stop ?? g.end)), gone = at - A.bar / 16 - 0.03, out = wayOut(bed, at - 2 * A.bar, gone) ?? gone, back = wayIn(bed, over + 0.2, over + 4 * A.bar) ?? over + 4 * A.bar;
  return { ...best, at, end: over, from, out, back, voice: up / 12, music: music / 12 };
}
/** The songs whose voice could go over `bed`, most promising first. */
export async function voicesFor(bed, tracks, { avoid = () => false, rest = async () => {} } = {}) {
  const out = []; let since = performance.now(); if (!bed.map?.tv) return out;
  for (const t of tracks) {
    if (t === bed || !t.map?.tv || !t.words?.length || t.copyOf || partial(t) || avoid(t) || sameSong(t, bed)) continue;
    const j = judge(bed, t, { say: false }); if (j?.score >= GOOD - 10) out.push({ track: t, score: j.score });
    if (performance.now() - since > 6) { await rest(); since = performance.now(); }
  }
  return out.sort((a, b) => b.score - a.score);
}

export const LEAD = 1; // bars the voice runs along unheard first, to lock on to the beat
/** Performs one on the vocal deck. Anything you touch is yours. */
export class Feature {
  constructor(engine, deck, load) { Object.assign(this, { engine, deck, load, plan: null, held: new Set() }); }
  get active() { return !!this.plan; }
  get singing() { return this.phase === 'sing'; }
  free() { const d = this.deck(); return !!d && !d.playing && !d.track; }
  /** Line up `plan` with the voice of `track` over deck `bed`. */
  async set(bed, track, plan) {
    const d = this.deck(); Object.assign(this, { bed, track, plan, d, phase: 'load', song: bed.track, held: new Set() });
    try { await this.load(d, track); } catch { if (this.plan === plan) this.plan = null; return false; }
    if (this.plan !== plan) { if (d.track === track && !d.playing) d.eject(); return false; }
    this.phase = 'wait'; return true;
  }
  touch(deck, name) { if (this.plan && (deck === this.d || deck === this.bed)) this.held.add(deck.id + name); }
  put(d, k, v) { if (!this.held.has(d.id + k) && d.p[k] !== v) d.set(k, v, 'auto'); }
  /** Seconds in the bed left before the voice comes in. */
  left() { return this.plan.at - this.bed.time(); }
  tick() {
    const { plan: p, bed: c, d } = this; if (!p || this.phase === 'load') return;
    if (c.track !== this.song || !c.playing || d.track !== this.track) return this.stop();
    const t = c.time(), bar = 240 / c.grid.bpm, ramp = (a, b) => clamp((t - a) / (b - a), 0, 1);
    if (this.phase === 'wait') {
      if (d.playing) return this.stop(); // you took the deck
      const start = p.at - LEAD * bar; if (t > start + 0.1) { if (d.parts.state !== 'ready') this.missed = this.track.id; return this.stop(); } // too late: it would come in mid-line
      if (d.parts.state === 'error' || d.parts.state === 'missing') return this.stop();
      if (start - t > 0.15 || c.state.pending || c.state.free || c.state.loop) return;
      if (d.parts.state !== 'ready') { this.missed = this.track.id; return this.stop(); } // not there in time: Auto DJ looks for another
      d.with = c; d.region(null); for (const k of ['inst', 'beats']) d.set(k, 0, 'auto'); d.set('vocals.on', true, 'auto'); d.set('vocals', 0, 'auto'); d.set('trim', p.voice, 'auto'); d.set('semis', p.shift, 'auto'); d.set('tempo', matchRatio(d.grid.bpm, c.bpm), 'auto'); this.engine.route();
      this.pace = c.grid.bpm / d.grid.bpm; const pos = p.from - (p.at - Math.max(t, start)) * this.pace, now = this.engine.ctx.currentTime;
      d.play({ at: now + Math.max(0, start - t) / c.p.tempo + Math.max(0, -pos) / d.p.tempo, pos: Math.max(0, pos) }); d.sync = true; this.phase = 'sing'; this.engine.emit('auto'); return;
    }
    if (d.state.pending) return; if (!d.playing) return this.stop();
    if (Math.abs(d.time() - (p.from + (t - p.at) * this.pace)) > 0.5) return this.stop(); // you jumped in one of the two
    const beat = bar / 4, sing = ramp(p.at - beat / 4, p.at), done = ramp(p.end, p.end + beat / 4), level = ramp(p.at - bar, p.at) * (1 - ramp(p.end, p.end + bar));
    this.put(d, 'vocals', sing * (1 - done)); this.put(c, 'vocals', Math.max(1 - ramp(p.out - beat / 4, p.out), ramp(p.back - 0.06, p.back))); this.put(c, 'trim', p.music * level); this.put(c, 'mid', -0.1 * level);
    if (t > Math.max(p.back, p.end + bar)) this.stop();
  }
  /** Over: the playing song has its own voice back, and the vocal deck is empty again. */
  stop() {
    const { plan, bed: c, d, phase } = this; if (!plan) return; this.plan = null; this.phase = '';
    if (phase === 'sing') { if (c.track === this.song) { this.put(c, 'vocals', 1); this.put(c, 'trim', 0); this.put(c, 'mid', 0); } d.sync = false; }
    d.with = null;
    if (d.track === this.track && phase !== 'load' && (phase === 'sing' || !d.playing)) { for (const k of ['vocals', 'trim', 'semis', 'tempo']) d.set(k, DEFAULTS[k], 'auto'); d.eject(); }
    this.engine.route(); this.engine.emit('auto');
  }
}
