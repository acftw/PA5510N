// In a mashup Auto DJ sings on the vocal deck: deck D plays the voice, and the deck the song is really on plays the rest of it.
// D runs in step with that deck, with the same knobs and the same side of the crossfader, so together they sound exactly like the one song.
import { clamp } from './music.js';
import { DEFAULTS } from './engine.js';

const SAME = ['trim', 'lo', 'mid', 'hi', 'filter', 'vol', 'semis', 'keylock', 'reverb', 'reverb.amt', 'echo', 'echo.amt', 'echo.beats'];
const WAIT = 16; // bars to wait for a gap in the singing before the voice changes decks anyway
/** Is nobody singing here, nor in the next moment? Then the voice can change decks unheard. */
export function silent(track, t) { const v = track.map?.v; if (!v) return false; const i = Math.floor(t * 4); return [i, i + 1].every((k) => (v[k] || 0) < 6); }

export class Guest {
  /** `deck()`: the vocal deck, or null when it is not on screen. `load(deck, track)` puts a song on it. */
  constructor(engine, deck, load, held) { Object.assign(this, { engine, deck, load, held, owner: null, loaded: null, loading: null }); }
  get active() { return !!this.owner; }
  /** Yours comes first: a song you put on the vocal deck, or are playing there, is left alone. */
  free(d) { return !!d && !this.owner && !d.playing && (!d.track || d.track === this.loaded); }
  ready(owner) { const d = this.deck(); return this.free(d) && !this.loading && d.track === owner.track && d.parts.state === 'ready'; }
  /** Get the song of `owner` on the vocal deck in time. */
  async want(owner) {
    const d = this.deck(), t = owner.track; if (!this.free(d) || this.loading || d.track === t || this.failed === t) { if (this.free(d) && d.track === t) this.asked = this.engine.ctx.currentTime; return; }
    this.loading = t;
    try { await this.load(d, t); if (d.track === t) { this.loaded = t; this.asked = this.engine.ctx.currentTime; } } catch { this.failed = t; /* then it sings where it always did */ } finally { this.loading = null; }
  }
  /** From now on `owner` sings on the vocal deck. `share`: 1 when nothing has been sung yet, 0 when it is singing already and has to be taken over by `by` (seconds in the song). */
  start(owner, { at, pos, share = 1, voice = 0, by = 0 }) {
    const d = this.deck(); Object.assign(this, { owner, d, share, to: 1, by, voice, last: this.engine.ctx.currentTime });
    d.with = owner; d.region(null); d.set('vocals.on', true, 'auto'); d.set('inst', 0, 'auto'); d.set('beats', 0, 'auto');
    this.mirror(); d.set('tempo', owner.p.tempo, 'auto'); this.engine.route(); d.play({ at, pos }); d.sync = true; this.apply();
  }
  /** Give the voice back, in a gap between the lines if there is one soon. */
  release() { if (!this.owner || this.to === 0) return; this.to = 0; this.by = this.owner.time() + (WAIT * 240) / this.owner.grid.bpm; }
  /** How loud the voice should be; returns what is left of it for its own deck. */
  sing(v) { this.voice = v; this.put('vocals', this.owner.p['vocals.on'] ? v * this.share : 0); return v * (1 - this.share); }
  put(k, v) { if (this.d.p[k] !== v && !this.held().has(this.d.id + k)) this.d.set(k, v, 'auto'); }
  mirror() { for (const k of SAME) this.put(k, this.owner.p[k]); }
  apply() { const o = this.owner, v = this.sing(this.voice); if (o.p.vocals !== v && !this.held().has(o.id + 'vocals')) o.set('vocals', v, 'auto'); }
  tick() {
    const { owner: o, d } = this; if (!o) return this.tidy();
    const now = this.engine.ctx.currentTime, dt = now - this.last; this.last = now;
    if (d.track !== o.track || !o.playing || !d.playing || d.parts.state !== 'ready') return this.stop(); // someone stopped or changed one of the two
    if (this.share !== this.to && !o.state.pending) {
      if (this.voice === 0 || silent(o.track, o.time())) this.share = this.to;
      else if (o.time() >= this.by) this.share = clamp(this.share + Math.sign(this.to - this.share) * dt * (o.bpm / 30), 0, 1); // no gap: over half a beat
    }
    this.mirror(); this.apply();
    if (this.to === 0 && this.share === 0) { this.idle ??= now; if (now - this.idle > 0.15) return this.stop(); } else this.idle = null;
    if (o.state.playing && d.state.playing && !o.state.pending && !d.state.pending && !o.state.free && !d.state.free && !o.rolling && Math.abs(d.time() - o.time()) > 0.06) d.seek(o.time()); // you moved in the song: the voice comes along
  }
  /** A song takes a few hundred megabytes on a deck: take ours off the vocal deck when its singing is over. */
  tidy() {
    const d = this.loaded && this.deck(), now = this.engine.ctx.currentTime; if (!d || this.loading || now - Math.max(this.asked ?? 0, this.ended ?? 0) < 6) return;
    if (d.track === this.loaded && !d.playing) d.eject?.(); this.loaded = null;
  }
  /** The vocal deck is yours again, and the song has its own voice back. */
  stop() {
    const { owner: o, d } = this; if (!o) return; this.owner = this.idle = null; d.with = null; this.ended = this.engine.ctx.currentTime;
    if (o.track && this.share && !this.held().has(o.id + 'vocals')) o.set('vocals', this.voice, 'auto');
    if (d.track === this.loaded && d.playing) d.pause(); d.sync = false;
    for (const k of [...SAME, 'vocals']) if (d.p[k] !== DEFAULTS[k]) d.set(k, DEFAULTS[k], 'auto');
    this.engine.route();
  }
}
