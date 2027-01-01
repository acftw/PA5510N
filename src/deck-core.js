// Sample playback with independent tempo and pitch. Runs inside an AudioWorklet; has no browser dependencies.
//
// `pos` is where the track should be (it advances by `rate` per output sample). What you hear is read by "voices",
// which advance by `p`, the pitch ratio. When the two drift apart, a new voice is cross-faded in at the nearby spot
// whose waveform best matches the old one. With no tempo/pitch mismatch no splicing happens and playback is clean.

export class DeckCore {
  constructor(sr) {
    this.sr = sr;
    this.L = this.R = new Float32Array(0);
    this.len = 0;
    this.pos = 0;
    this.playing = false;
    this.rate = this.rateTo = 1;
    this.semis = 0;
    this.keylock = true;
    this.voices = [];
    this.loop = null;
    this.start = null;
    this.ended = false;
    this.grid = { bpm: 120, offset: 0 };
    this.gate = 0; this.gateBeats = 0.5; this.gateEnv = 1;
    this.crush = 0; this.hold = [0, 0]; this.holdN = 0;
    // Free movement (hand on the platter, brake, backspin, reverse): one reader at `fp` moving at velocity `fv`.
    this.free = null; this.fp = 0; this.fv = 0; this.fg = 0;
    this.slip = null; this.slipOn = false; // where the track would be by now, while something else is heard
    // Split track: vocals and drums as 16-bit channels [vL, vR, dL, dR]. Everything else is the mix minus those two.
    this.parts = null; this.mix = [1, 1, 1]; this.mixTo = [1, 1, 1]; // vocals, instruments, beats
    this.fade = Math.round(sr * 0.006);
    this.trigger = sr * 0.010;
    this.range = Math.round(sr * 0.015);
  }

  load(L, R) {
    for (const a of [this.L, this.R, ...(this.parts || [])]) if (a?.length > 4) a.buffer.transfer?.(0); // hand the last song's memory back at once: hundreds of megabytes would wait here for a clean-up that seldom comes
    this.L = L; this.R = R; this.len = L.length; this.parts = null; this.mix = [...this.mixTo];
    this.pos = 0; this.playing = false; this.voices = []; this.loop = null; this.start = null; this.ended = false;
    this.free = null; this.fg = 0; this.fv = 0; this.slip = null;
  }

  /** True while the parts are not all at full level. Otherwise the original track is played untouched. */
  get remixed() { const m = this.mix; return !!this.parts && (m[0] !== 1 || m[1] !== 1 || m[2] !== 1); }
  /** One channel (0 left, 1 right) at position k + f, with the parts at their current levels. */
  tap(ch, k, f, remixed) {
    const x = ch ? this.R : this.L, y = cubic(x[k - 1], x[k], x[k + 1], x[k + 2], f);
    if (!remixed) return y;
    const [v, m, d] = this.mix, a = this.parts[ch], b = this.parts[ch + 2];
    return m * y + ((v - m) * cubic(a[k - 1], a[k], a[k + 1], a[k + 2], f) + (d - m) * cubic(b[k - 1], b[k], b[k + 1], b[k + 2], f)) / 32768;
  }

  /** Fade out whatever sounds now and, if given, fade in at `pos`. Gains always sum to one. */
  jump(pos, fade = this.fade) {
    for (const v of this.voices) v.d = -Math.max(v.g, 1e-3) / fade;
    if (pos !== null) this.voices.push({ pos, g: 0, d: 1 / fade });
  }

  seek(pos) {
    this.pos = Math.max(0, Math.min(this.len, pos));
    this.ended = false;
    if (this.loop && (this.pos < this.loop.a || this.pos >= this.loop.b)) this.loop = this.slip = null;
    if (this.playing) this.jump(this.pos);
  }

  play(pos) {
    if (!this.len) return;
    if (pos !== undefined) this.pos = Math.max(0, pos);
    if (this.playing && pos === undefined) return;
    this.playing = true; this.ended = false; this.start = null;
    this.rate = this.rateTo;
    this.jump(this.pos, this.fade / 4);
  }

  pause() { this.playing = false; this.start = null; this.jump(null); }

  /** kind: hand (follows `to`), brake, spin (backspin), reverse, or censor (reverse while the track runs on underneath). */
  grab(kind) {
    if (!this.len) return;
    if (this.slipOn && this.playing && this.slip === null) this.slip = this.pos;
    if (!this.free) { this.jump(null); this.fp = this.pos; this.fv = this.playing ? this.rate : 0; }
    this.free = { kind, v: this.playing ? this.rate : 0, to: this.fp, mid: this.fp, t: 0 };
  }
  scratch(to) { if (this.free?.kind !== 'hand') this.grab('hand'); if (this.free) this.free.to = Math.max(0, Math.min(this.len - 1, to)); }
  release(stop = false) {
    if (!this.free) return;
    if (this.free.kind !== 'censor') this.pos = this.free.kind === 'hand' ? this.free.to : this.fp;
    this.free = null;
    if (stop) { this.playing = false; this.slip = null; }
    if (this.slipOn && this.slip !== null && !this.loop) { this.pos = Math.min(this.len, this.slip); this.slip = null; }
    if (this.loop && (this.pos < this.loop.a || this.pos >= this.loop.b)) this.loop = null;
    if (this.playing) this.jump(this.pos);
  }

  /** Loop, or stop looping. In slip mode the track runs on underneath and is picked up again afterwards. */
  setLoop(loop) {
    const back = this.slipOn && !loop ? this.slip : null;
    this.slip = this.slipOn && loop && this.playing ? this.slip ?? this.pos : null; this.loop = loop;
    if (back !== null) this.seek(back);
  }
  /** Loop roll: repeat a slice while held, then land where the track would have been. */
  roll(loop) { if (this.slip === null) this.slip = this.pos; this.loop = loop; if (this.pos >= loop.b) this.seek(loop.a); }
  rollEnd() { if (this.slip === null) return; const p = this.slip; this.slip = null; this.loop = null; this.seek(p); }

  /** Is there a drum hit (a sudden rise in level) at this position? Sustained notes are left alone. */
  hitAt(pos) {
    const power = (a, z) => { let s = 0, n = 0; for (let i = Math.max(0, a | 0); i < z && i < this.len; i += 2, n++) { const v = this.L[i] + this.R[i]; s += v * v; } return n ? s / n : 0; };
    const w = this.sr / 1000, after = power(pos, pos + 22 * w);
    return after > 1e-5 && after > 2.5 * power(pos - 26 * w, pos - 4 * w);
  }

  splice(cur, p, tight = 0, aim = 0) {
    const { L, R } = this, [v, m, d] = this.mix, [vL, vR, dL, dR] = this.parts || [], gv = (v - m) / 32768, gd = (d - m) / 32768;
    const mono = this.remixed ? (k) => (k >= 0 && k < this.len ? m * (L[k] + R[k]) + gv * (vL[k] + vR[k]) + gd * (dL[k] + dR[k]) : 0) : (k) => (L[k] || 0) + (R[k] || 0); // match what is audible
    const range = tight || this.range, n = Math.round(this.fade * 1.3), step = 3;
    const dir = cur.pos > this.pos ? 1 : -1;
    const a = new Float32Array(Math.ceil(n / step));
    let ea = 1e-9;
    for (let i = 0; i < a.length; i++) { a[i] = mono((cur.pos + i * step * p) | 0); ea += a[i] * a[i]; }
    const score = (d) => {
      let xy = 0, yy = 1e-9;
      const base = this.pos + aim + d;
      for (let i = 0; i < a.length; i++) { const y = mono((base + i * step * p) | 0); xy += a[i] * y; yy += y * y; }
      return xy / Math.sqrt(ea * yy) - 0.08 * Math.abs(d / range);
    };
    // Only look on the far side of the target, otherwise the best match is where we already are.
    const near = Math.round(this.trigger * 0.3), lo = tight || dir > 0 ? -range : -near, hi = tight || dir < 0 ? range : near;
    let best = 0, top = -Infinity;
    for (let d = lo; d <= hi; d += 4) { const s = score(d); if (s > top) { top = s; best = d; } }
    for (let d = best - 3, e = best + 3; d <= e; d++) { const s = score(d); if (s > top) { top = s; best = d; } }
    this.jump(this.pos + aim + best, tight ? this.fade * 0.8 : this.fade);
  }

  render(outL, outR, n, frame) {
    const level = 1 - Math.exp(-1 / (this.sr * 0.004)), tune = 2 ** (this.semis / 12);
    const hand = 1 - Math.exp(-1 / (this.sr * 0.008));
    const slew = 1 - Math.exp(-1 / (this.sr * 0.012));
    const spb = (this.sr * 60) / this.grid.bpm, off = this.grid.offset * this.sr, ahead = this.sr * 0.018; // further than a voice can ever run ahead
    for (let i = 0; i < n; i++) {
      if (this.start && frame + i >= this.start.frame) this.play(this.start.pos + (frame + i - this.start.frame) * this.rateTo);
      if (this.rate !== this.rateTo) {
        this.rate += (this.rateTo - this.rate) * slew;
        if (Math.abs(this.rate - this.rateTo) < 1e-6) this.rate = this.rateTo;
      }
      for (let j = 0; j < 3; j++) if (this.mix[j] !== this.mixTo[j]) { this.mix[j] += (this.mixTo[j] - this.mix[j]) * level; if (Math.abs(this.mix[j] - this.mixTo[j]) < 1e-4) this.mix[j] = this.mixTo[j]; }
      const remixed = this.remixed;
      const p = this.keylock ? tune : this.rate * tune;
      let l = 0, r = 0, dead = false;
      for (const v of this.voices) {
        const k = Math.floor(v.pos);
        if (k >= 1 && k + 2 < this.len) {
          const f = v.pos - k;
          l += v.g * this.tap(0, k, f, remixed);
          r += v.g * this.tap(1, k, f, remixed);
        }
        v.pos += p;
        if (v.d) {
          v.g += v.d;
          if (v.d > 0 && v.g >= 1) { v.g = 1; v.d = 0; } else if (v.d < 0 && v.g <= 0) dead = true;
        }
      }
      if (dead) this.voices = this.voices.filter((v) => v.g > 0 || v.d > 0);

      if (this.free) {
        const f = this.free;
        if (f.kind === 'hand') { f.mid += (f.to - f.mid) * hand; this.fv = (f.mid - this.fp) * hand; }
        else if (f.kind === 'brake') { f.t += 1 / (this.sr * 0.9); this.fv = f.v * Math.max(0, 1 - f.t); }
        else if (f.kind === 'spin') { f.t += 1 / (this.sr * 0.8); this.fv = -6 * Math.max(0, 1 - f.t) ** 1.6; }
        else this.fv += (-this.rate - this.fv) * slew;
        if (f.kind === 'censor') this.pos += this.rate;
      }
      if (this.free || this.fg > 0) {
        this.fg += ((this.free ? 1 : 0) - this.fg) * 0.008;
        if (!this.free && this.fg < 1e-3) this.fg = 0;
        const k = Math.floor(this.fp), g = this.fg * Math.min(1, Math.abs(this.fv) * 15); // a still platter is silent
        if (k >= 1 && k + 2 < this.len) {
          l += g * this.tap(0, k, this.fp - k, remixed);
          r += g * this.tap(1, k, this.fp - k, remixed);
        }
        this.fp = Math.max(0, Math.min(this.len - 1, this.fp + this.fv));
        if (this.free) {
          if (this.free.kind !== 'censor') this.pos = this.fp;
          if (this.free.t >= 1) this.release(true);
        }
      }
      if (this.slip !== null && this.playing) this.slip += this.rate;

      if (this.playing && !this.free) {
        const before = this.pos;
        this.pos += this.rate;
        if (this.loop && before < this.loop.b && this.pos >= this.loop.b) {
          this.pos -= this.loop.b - this.loop.a;
          this.jump(this.pos, this.fade / 2);
        } else if (Math.abs(p - this.rate) >= 1e-7 && Math.floor((this.pos + ahead - off) / spb) !== Math.floor((before + ahead - off) / spb)) {
          // Just before every beat, line the audio up exactly so kicks land on time however much we are stretching.
          const cur = this.voices.at(-1);
          if (cur && Math.abs(cur.pos - this.pos) > this.sr * 0.0004 && this.hitAt(this.pos + ahead)) this.splice(cur, p, Math.round(this.sr * 0.0007), ((this.rate - p) * ahead) / this.rate); // aim to be exact at the hit, not now
        } else if (this.voices.length === 1 && !this.voices[0].d) {
          const drift = Math.abs(this.voices[0].pos - this.pos);
          if (Math.abs(p - this.rate) < 1e-7) { if (drift > 1) this.jump(this.pos); }
          else if (drift > this.trigger) this.splice(this.voices[0], p);
        }
        if (this.pos >= this.len) { this.playing = false; this.ended = true; this.jump(null); }
      }

      if (this.crush > 0) {
        if (--this.holdN <= 0) { this.holdN = 1 + this.crush * 22; const q = 2 ** (12 - this.crush * 8); this.hold = [Math.round(l * q) / q, Math.round(r * q) / q]; }
        l = this.hold[0]; r = this.hold[1];
      }
      let target = 1;
      if (this.gate > 0) { const b = (this.pos - off) / spb / this.gateBeats; if (b - Math.floor(b) >= 0.5) target = 1 - this.gate; }
      this.gateEnv += (target - this.gateEnv) * 0.01;
      outL[i] = l * this.gateEnv; outR[i] = r * this.gateEnv;
    }
  }
}

function cubic(a, b, c, d, t) {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
