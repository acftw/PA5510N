// The mixer: four decks (A and B for mixing, C as an extra, D for vocals), EQ, filter, effects, crossfader and tempo sync, on top of Web Audio.
import { wavHeader } from './formats.js';
import { clamp, mod, beatAt, timeOf, matchRatio, transpose } from './music.js';
import { guideOf, EXTRA } from './guide.js';

export const DEFAULTS = {
  trim: 0, hi: 0, mid: 0, lo: 0, filter: 0, vol: 1, tempo: 1, semis: 0, keylock: true, slip: false,
  vocals: 1, inst: 1, beats: 1, 'vocals.on': true, 'inst.on': true, 'beats.on': true,
};
export const PARTS = { vocals: 'Vocals', inst: 'Instruments', beats: 'Beats' };
/** `beats` marks effects whose speed follows the track; the number is the starting value. */
export const EFFECTS = {
  echo: { name: 'Echo', beats: 0.5 }, reverb: { name: 'Reverb' }, flanger: { name: 'Flanger', beats: 16 }, phaser: { name: 'Phaser', beats: 4 },
  sweep: { name: 'Filter LFO', beats: 2 }, gate: { name: 'Gate', beats: 0.5 }, crush: { name: 'Bitcrush' },
};
for (const [k, f] of Object.entries(EFFECTS)) Object.assign(DEFAULTS, { [k]: false, [k + '.amt']: 0.5 }, f.beats && { [k + '.beats']: f.beats });
const eqDb = (v) => (v < 0 ? -40 * (-v) ** 1.5 : v * 6);

class Deck {
  constructor(engine, id) {
    this.engine = engine; this.id = id; this.p = { ...DEFAULTS }; this.voice = id === 3; if (this.voice) this.p.inst = this.p.beats = 0; this.side = [-1, 1, -1, 0][id]; // side: which end of the crossfader it is on, 0 = always heard
    this.parts = { state: 'none' };
    this.track = null; this.duration = 0; this.synced = false; this.bend = 0; this.fix = 0; this.cue = 0; this.seq = 0;
    this.state = { pos: 0, frame: 0, rate: 1, playing: false, loop: null };
    const c = engine.ctx, gain = (v = 1) => new GainNode(c, { gain: v });
    const n = (this.n = {
      src: new AudioWorkletNode(c, 'deck', { numberOfInputs: 0, outputChannelCount: [2] }),
      auto: gain(), trim: gain(),
      flSend: gain(0), flDelay: new DelayNode(c, { delayTime: 0.003, maxDelayTime: 0.05 }), flBack: gain(0.55), flLfo: new OscillatorNode(c, { frequency: 0.18 }), flDepth: gain(0.0022),
      lo: new BiquadFilterNode(c, { type: 'lowshelf', frequency: 190 }),
      mid: new BiquadFilterNode(c, { type: 'peaking', frequency: 1000, Q: 0.6 }),
      hi: new BiquadFilterNode(c, { type: 'highshelf', frequency: 3600 }),
      lp: new BiquadFilterNode(c, { type: 'lowpass', frequency: 20000, Q: 0.7 }),
      hp: new BiquadFilterNode(c, { type: 'highpass', frequency: 10, Q: 0.7 }),
      phSend: gain(0), phLfo: new OscillatorNode(c, { frequency: 0.5 }), phDepth: gain(1400), ph: [0, 1, 2, 3].map(() => new BiquadFilterNode(c, { type: 'allpass', frequency: 1000, Q: 0.6 })),
      sw: new BiquadFilterNode(c, { type: 'lowpass', frequency: 20000, Q: 0.7 }), swLfo: new OscillatorNode(c, { frequency: 1 }), swDepth: gain(0),
      vol: gain(), meter: new AnalyserNode(c, { fftSize: 1024 }), xf: gain(),
      echoSend: gain(0), echoDelay: new DelayNode(c, { maxDelayTime: 4 }), echoTone: new BiquadFilterNode(c, { type: 'highpass', frequency: 220 }), echoBack: gain(0.4),
      revSend: gain(0), rev: new ConvolverNode(c, { buffer: engine.impulse }),
    });
    const chain = (...x) => x.reduce((a, b) => (a.connect(b), b));
    chain(n.src, n.auto, n.trim, n.lo, n.mid, n.hi, n.lp, n.hp, n.sw, n.vol, n.xf, engine.master);
    n.vol.connect(n.meter);
    chain(n.trim, n.flSend, n.flDelay, n.lo); chain(n.flDelay, n.flBack, n.flDelay); chain(n.flLfo, n.flDepth).connect(n.flDelay.delayTime); n.flLfo.start();
    chain(n.trim, n.phSend, ...n.ph, n.lo); chain(n.phLfo, n.phDepth); for (const a of n.ph) n.phDepth.connect(a.detune); n.phLfo.start();
    chain(n.swLfo, n.swDepth).connect(n.sw.detune); n.swLfo.start();
    // Echo and reverb sit after the faders, so their tails keep ringing when a deck is cut.
    chain(n.xf, n.echoSend, n.echoDelay, n.echoTone, engine.master); chain(n.echoTone, n.echoBack, n.echoDelay);
    chain(n.xf, n.revSend, n.rev, engine.master);
    this.buf = new Float32Array(1024);
    n.src.port.onmessage = ({ data }) => {
      if (data.seq !== undefined && data.seq < this.seq) return; // sent before our latest command
      const was = this.state.playing;
      this.state = data;
      if (was !== data.playing || data.ended) engine.emit('transport', this);
      engine.tick();
    };
  }

  send(m) { this.n.src.port.postMessage({ ...m, seq: ++this.seq }, m.cmd === 'load' ? [m.L.buffer, m.R.buffer] : []); }

  // Any change to sync clears the phase correction in progress, so a deck is never left running slightly fast or slow.
  get sync() { return this.synced; }
  set sync(on) { if (!on) this.half = false; if (on === this.synced) return; this.synced = on; if (this.track) this.pushRate(); this.engine.emit('param', { deck: this, name: 'sync' }); }

  /** The tempo that keeps this deck in step with `o`. `half`: one of its beats to two of the other's, however slow that makes it (a 128 song under an 85 one). */
  inStep(o) { return this.half ? o.bpm / 2 / this.grid.bpm : matchRatio(this.grid.bpm, o.bpm); }

  get grid() { return this.track?.a; }
  get playing() { return this.state.playing || !!this.state.pending; }
  get bpm() { return this.track ? this.grid.bpm * this.p.tempo : 0; }
  get key() { return this.track && transpose(this.track.a.key, this.p.semis); }

  /** Position in seconds at a given audio-clock time (default: now). */
  time(at = this.engine.ctx.currentTime) {
    const s = this.state, sr = this.engine.ctx.sampleRate;
    if (s.pending) return s.pos / sr;
    let pos = s.pos + (s.playing || s.free ? (at * sr - s.frame) * s.rate : 0);
    if (s.loop && !s.free && s.pos < s.loop.b && pos >= s.loop.b) pos = s.loop.a + mod(pos - s.loop.a, s.loop.b - s.loop.a);
    return clamp(pos / sr, 0, this.duration);
  }

  /** `copied`: its two channels, if you have a copy to give away. */
  load(track, buffer, peaks, copied) {
    this.peaks = peaks || [new Uint8Array(1), new Uint8Array(1), new Uint8Array(1)];
    const [L, R] = copied || [buffer.getChannelData(0).slice(), buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0).slice()];
    this.parts = { state: 'none' };
    this.track = track; this.duration = buffer.duration; this.sync = false; this.bend = 0;
    this.cue = track.a.mixIn;
    for (const k in PARTS) { this.set(k, this.voice && k !== 'vocals' ? 0 : 1, 'load'); this.set(k + '.on', true, 'load'); } // on the vocal deck the music and the beats are down until you raise them
    this.engine.route();
    this.send({ cmd: 'load', L, R });
    this.state = { pos: 0, frame: 0, rate: 1, playing: false, loop: null };
    this.n.auto.gain.value = clamp(10 ** ((-13 - track.a.loudness) / 20), 0.35, 2.2);
    for (const k of ['tempo', 'semis']) this.set(k, DEFAULTS[k], 'load');
    this.sendGrid();
    this.seek(this.cue); this.inPoint = this.lastLoop = null; this.loopBeats = 0;
    this.engine.emit('load', this);
  }

  /** Take the track off the deck. */
  eject() {
    if (!this.track) return;
    this.pause(); this.sync = false; for (const o of this.engine.decks) if (o !== this && o.sync && this.engine.guide(o) === this) o.sync = false;
    this.send({ cmd: 'load', L: new Float32Array(2), R: new Float32Array(2) });
    this.peaks = null; this.track = this.inPoint = this.lastLoop = null; this.duration = this.cue = this.loopBeats = 0; this.parts = { state: 'none' };
    this.state = { pos: 0, frame: 0, rate: 1, playing: false, loop: null };
    this.engine.emit('transport', this);
  }

  /** Channels from the splitter: vocals L, R, drums L, R. */
  setParts(ch) { this.n.src.port.postMessage({ cmd: 'parts', parts: ch, seq: ++this.seq }, ch.map((c) => c.buffer)); }
  /** Hear only these parts (any of vocals, inst, beats) at full level. */
  only(...on) { for (const k in PARTS) { if (on.includes(k)) this.set(k, 1); this.set(k + '.on', on.includes(k)); } }

  sendGrid() { this.send({ cmd: 'set', values: { grid: { bpm: this.grid.bpm, offset: this.grid.offset } } }); this.applyFx(); }

  play({ at, pos } = {}) {
    if (!this.track || (this.state.playing && pos === undefined)) return;
    const sr = this.engine.ctx.sampleRate;
    if (at === undefined && pos === undefined) {
      if (this.time() >= this.duration - 0.05) this.seek(this.cue);
      if (this.sync) { pos = this.phased(this.time(), this.voice ? 4 : 1); if (this.voice && pos > this.time() + 0.03) pos = Math.max(0, pos - 240 / this.grid.bpm); } // a voice has to come in on the right beat of the bar, and never after its first word
    }
    const start = pos ?? this.time();
    this.state = { ...this.state, pos: start * sr, pending: true };
    this.send({ cmd: 'play', at, pos: start * sr });
    this.engine.emit('transport', this);
  }
  pause() {
    const pos = this.time() * this.engine.ctx.sampleRate;
    this.send({ cmd: 'pause' });
    this.state = { ...this.state, pos, playing: false, pending: false };
    this.engine.emit('transport', this);
  }
  seek(t) {
    const sr = this.engine.ctx.sampleRate;
    t = clamp(t, 0, this.duration);
    this.send({ cmd: 'seek', pos: t * sr });
    this.state = { ...this.state, pos: t * sr, frame: this.engine.ctx.currentTime * sr };
  }

  /** Nearest position to `t` whose beat phase matches the other playing deck. */
  phased(t, unit = 1) {
    const o = this.engine.guide(this);
    if (!o.state.playing) return t;
    const k = this.bpm / o.bpm, diff = beatAt(o.grid, o.time()) * (Math.round(k * 2) / 2) - beatAt(this.grid, t);
    return t + ((mod(diff + unit / 2, unit) - unit / 2) * 60) / this.grid.bpm;
  }

  /** Jump for a hot cue or beat jump; with quantize on, the beat keeps running through the jump. */
  jumpTo(t) {
    if (this.engine.quantize && this.state.playing) {
      const b = beatAt(this.grid, this.time()), target = beatAt(this.grid, t);
      const onBeat = Math.abs(target - Math.round(target)) < 0.02;
      if (onBeat) t = timeOf(this.grid, Math.round(target) + (b - Math.round(b)));
    }
    this.seek(t);
  }
  snap(t) { return this.engine.quantize && this.track ? clamp(timeOf(this.grid, Math.round(beatAt(this.grid, t))), 0, this.duration) : t; }

  toggleSync(on = !this.sync) {
    const o = this.engine.guide(this);
    if (on && (!o.track || !this.track)) return false;
    this.half = false; this.sync = on;
    if (on) {
      if (o.sync && this.engine.guide(o) === this) o.sync = false;
      this.set('tempo', matchRatio(this.grid.bpm, o.bpm), 'sync');
      if (this.state.playing && o.state.playing) this.seek(this.phased(this.time(), 4)); // match the bar as well as the beat
    }
    return true;
  }

  /** Loop a region given in seconds, or clear with null. */
  region(a, b, beats) {
    const sr = this.engine.ctx.sampleRate, t = this.time();
    const loop = a == null ? null : { a: a * sr, b: Math.min(b, this.duration) * sr };
    this.loopBeats = loop ? beats ?? ((b - a) * this.grid.bpm) / 60 : 0;
    this.state.loop = loop; this.send({ cmd: 'loop', loop });
    if (loop) { this.lastLoop = { a, b }; if (t >= b || t < a) this.seek(a + mod(t - a, b - a)); }
    this.engine.emit('param', { deck: this, name: 'loop' });
  }
  loopStart(beats) { // where a new loop of this size should begin
    const b = beatAt(this.grid, this.time()), q = Math.min(1, beats);
    return Math.max(0, timeOf(this.grid, this.engine.quantize ? Math.floor(b / q + 1e-3) * q : b));
  }
  setLoop(beats) {
    if (!this.track) return;
    const l = this.state.loop, sr = this.engine.ctx.sampleRate;
    if (!beats || (l && Math.abs(this.loopBeats - beats) < 1e-3)) return this.region(null);
    const a = l ? l.a / sr : this.loopStart(beats);
    this.region(a, a + (beats * 60) / this.grid.bpm, beats);
  }
  loopIn() { if (this.track) { this.inPoint = this.snap(this.time()); this.engine.emit('param', { deck: this, name: 'loop' }); } }
  loopOut() { const b = this.track && this.snap(this.time()); if (this.track && this.inPoint != null && b > this.inPoint + 0.01) { this.region(this.inPoint, b); this.inPoint = null; return true; } return false; }
  moveLoop(beats) { const l = this.state.loop, sr = this.engine.ctx.sampleRate, d = (beats * 60) / (this.grid?.bpm || 120); if (l && l.a / sr + d >= 0 && l.b / sr + d <= this.duration) this.region(l.a / sr + d, l.b / sr + d, this.loopBeats); }
  roll(beats) {
    if (!this.track) return;
    this.rolling = true;
    const a = this.loopStart(beats), sr = this.engine.ctx.sampleRate;
    this.send({ cmd: 'roll', loop: { a: a * sr, b: (a + (beats * 60) / this.grid.bpm) * sr } });
  }
  rollEnd() { if (this.rolling) { this.rolling = false; this.send({ cmd: 'rollEnd' }); } }

  // Hand on the platter. Positions are track seconds.
  scratch(t) { if (this.track) { this.scratching = true; this.send({ cmd: 'scratch', pos: t * this.engine.ctx.sampleRate }); } }
  /** brake, spin, reverse or censor. The last two run until release(). */
  move(kind) { if (this.track && (this.playing || kind === 'spin' || kind === 'reverse')) this.send({ cmd: 'grab', kind }); }
  release() {
    this.send({ cmd: 'release' });
    if (this.scratching && this.sync && this.playing) setTimeout(() => this.sync && this.state.playing && this.seek(this.phased(this.time())), 40); // drop back on the beat
    this.scratching = false;
  }

  pushRate(correction = 0) { this.fix = correction; this.send({ cmd: 'set', values: { rateTo: this.p.tempo * (1 + this.bend + correction) } }); }

  set(name, v, source = 'user') {
    if (name === 'tempo') v = clamp(v, 0.5, 2);
    let o = this.engine.guide(this); for (let i = 0; i < 3 && o?.sync && this.engine.guide(o).playing; i++) o = this.engine.guide(o); // the deck that really leads
    if (name === 'tempo' && source === 'user' && this.sync && o?.playing) { // synced decks change tempo together
      o.set('tempo', o.p.tempo * (v / this.p.tempo), 'link');
      v = this.inStep(o); source = 'sync';
    }
    if (name === 'semis') v = clamp(Math.round(v), -12, 12);
    this.p[name] = v;
    const { n } = this, now = this.engine.ctx.currentTime;
    const to = (param, x, tc = 0.012) => param.setTargetAtTime(x, now, tc);
    switch (name) {
      case 'trim': to(n.trim.gain, 10 ** ((v * 12) / 20)); break;
      case 'lo': case 'mid': case 'hi': to(n[name].gain, eqDb(v)); break;
      case 'vol': to(n.vol.gain, v * v); break;
      case 'filter':
        to(n.lp.frequency, v < -0.02 ? 20000 * (90 / 20000) ** -v : 20000);
        to(n.hp.frequency, v > 0.02 ? 20 * (7000 / 20) ** v : 10);
        to(n.lp.Q, v < -0.02 ? 2.5 : 0.7); to(n.hp.Q, v > 0.02 ? 2.5 : 0.7);
        break;
      case 'tempo': if (source === 'user') this.sync = false; this.pushRate(); this.applyFx(); break;
      case 'vocals': case 'inst': case 'beats': case 'vocals.on': case 'inst.on': case 'beats.on':
        this.send({ cmd: 'set', values: { mixTo: Object.keys(PARTS).map((k) => (this.p[k + '.on'] ? this.p[k] : 0)) } }); break;
      case 'slip': this.send({ cmd: 'set', values: { slipOn: v } }); break;
      case 'semis': case 'keylock': this.send({ cmd: 'set', values: { [name]: v } }); break;
      default: this.applyFx();
    }
    this.engine.emit('param', { deck: this, name, source });
  }

  applyFx() {
    const { n, p } = this, now = this.engine.ctx.currentTime, amt = (k, curve = 1) => (p[k] ? p[k + '.amt'] ** curve : 0), // fader down = no effect
       hz = (k) => (this.bpm || 120) / 60 / p[k + '.beats'];
    let a = p['echo.amt'];
    const to = (param, x, tc = 0.015) => param.setTargetAtTime(x, now, tc);
    to(n.echoSend.gain, 0.9 * amt('echo', 0.65)); to(n.echoBack.gain, 0.25 + 0.5 * a);
    to(n.echoDelay.delayTime, clamp((p['echo.beats'] * 60) / (this.bpm || 120), 0.02, 3.9), 0.03);
    to(n.revSend.gain, 1.3 * amt('reverb', 0.8));
    to(n.flSend.gain, 0.9 * amt('flanger', 0.5)); to(n.flLfo.frequency, hz('flanger'));
    to(n.phSend.gain, amt('phaser', 0.5)); to(n.phLfo.frequency, hz('phaser'));
    a = amt('sweep'); to(n.sw.frequency, 20000 * (1300 / 20000) ** Math.min(1, a * 2.5)); to(n.sw.Q, 0.7 + 7.3 * a); to(n.swDepth.gain, 3000 * a * Math.min(1, a * 2.5)); to(n.swLfo.frequency, hz('sweep'));
    this.send({ cmd: 'set', values: { gate: amt('gate', 0.57), gateBeats: p['gate.beats'], crush: amt('crush', 0.85) } });
  }

  level() {
    this.n.meter.getFloatTimeDomainData(this.buf);
    let m = 0; for (const x of this.buf) m = Math.max(m, Math.abs(x));
    return m;
  }
}

export class Engine extends EventTarget {
  /** Record the master output; stopRecording() resolves to a WAV blob. */
  startRecording() {
    const node = new AudioWorkletNode(this.ctx, 'recorder', { numberOfOutputs: 0 }), chunks = [];
    this.out.connect(node);
    this.rec = { node, chunks, at: this.ctx.currentTime, done: new Promise((ok) => (node.port.onmessage = ({ data }) => (data ? chunks.push(data) : ok()))) };
  }
  async stopRecording() {
    const { node, chunks, done } = this.rec;
    node.port.postMessage('stop'); await done;
    this.out.disconnect(node); this.rec = null;
    return new Blob([wavHeader(chunks.reduce((n, c) => n + c.length, 0) / 2, 2, this.ctx.sampleRate), ...chunks], { type: 'audio/wav' });
  }
  static async create() {
    const e = new Engine();
    e.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 44100 }); // the rate of nearly all music, and of the split parts: at 48000 every song loaded was converted first, which took 2 GB for a moment and set the Mac swapping
    await e.ctx.audioWorklet.addModule(new URL('./deck-processor.js', import.meta.url));
    const sr = e.ctx.sampleRate, imp = (e.impulse = new AudioBuffer({ length: sr * 2.4, numberOfChannels: 2, sampleRate: sr }));
    for (let c = 0; c < 2; c++) {
      const d = imp.getChannelData(c); let lp = 0;
      for (let i = 0; i < d.length; i++) { const t = i / d.length; lp += (Math.random() * 2 - 1 - lp) * (0.75 - 0.6 * t); d[i] = lp * (1 - t) ** 3.2; }
    }
    e.master = new GainNode(e.ctx, { gain: 0.85 });
    e.limiter = new DynamicsCompressorNode(e.ctx, { threshold: -3, knee: 2, ratio: 20, attack: 0.002, release: 0.12 });
    e.out = new AnalyserNode(e.ctx, { fftSize: 1024 });
    // The limiter adds make-up gain and can overshoot, so trim it and round off anything left near full scale.
    const curve = Float32Array.from({ length: 4097 }, (_, i) => { const x = i / 2048 - 1, m = Math.abs(x); return m < 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((m - 0.8) / 0.18)); });
    e.master.connect(e.limiter).connect(new GainNode(e.ctx, { gain: 0.8 })).connect(new WaveShaperNode(e.ctx, { curve })).connect(e.out).connect(e.ctx.destination);
    e.decks = [0, 1, 2, 3].map((id) => new Deck(e, id));
    e.setCross(0, 'init');
    e.addEventListener('param', ({ detail: d }) => d.name === 'parts' && setTimeout(() => e.route(), 60)); // the vocal deck may be heard now
    e.buf = new Float32Array(1024);
    setInterval(() => e.tick(), 60); setInterval(() => e.awake(), 500);
    return e;
  }
  /** The sound can hang while it says it is running (seen in the Mac app on its first start): the clock stands still though a deck should play. Restart it; when that doesn't help, say so. */
  awake() {
    const c = this.ctx, t = c.currentTime, w = (this.watch ??= { t: -1, still: 0, tries: 0 }), on = this.decks.some((d) => d.playing);
    if (!on || t !== w.t) { if (t !== w.t && w.t >= 0) w.tries = 0; w.t = t; w.still = 0; return; }
    if (++w.still < 3) return; w.still = 0; w.tries++; console.warn(`no sound, restart ${w.tries} (${c.state})`);
    if (c.state === 'running') c.suspend().catch(() => {}); setTimeout(() => c.resume().catch(() => {}), 60);
    if (w.tries === 3) this.emit('stuck');
  }
  quantize = true;
  cross = 0;
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  /** The other deck of the pair Auto DJ mixes on. */
  other(d) { return this.decks[d.id < EXTRA ? 1 - d.id : 0]; }
  /** The deck this one stays matched to. */
  guide(d) { return d.with?.track ? d.with : guideOf(this.decks || [], d, this.cross); }

  /** -1 = deck A only, 1 = deck B only; equal-power in between. */
  setCross(x, source = 'user') {
    this.cross = clamp(x, -1, 1);
    this.route();
    this.emit('param', { name: 'cross', source });
  }
  /** What each deck gets through the crossfader. The vocal deck stays silent until its song is split, so you never hear the whole song by accident. */
  route() {
    if (!this.decks) return; const a = ((this.cross + 1) * Math.PI) / 4, now = this.ctx.currentTime;
    for (const d of this.decks) { const side = (d.with || d).side; d.n.xf.gain.setTargetAtTime(d.voice && d.parts?.state !== 'ready' ? 0 : side ? Math.min(1, (side < 0 ? Math.cos(a) : Math.sin(a)) * 1.12) : 1, now, 0.01); }
  }
  setMaster(v) { this.volume = v; this.master.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.01); }
  level() { this.out.getFloatTimeDomainData(this.buf); let m = 0; for (const x of this.buf) m = Math.max(m, Math.abs(x)); return m; }

  /** Runs many times a second off the audio thread's messages, so it keeps going in a background tab. */
  tick() {
    const now = this.ctx.currentTime;
    if (now - (this.lastTick ?? -1) < 0.012) return;
    this.lastTick = now;
    for (const d of this.decks) {
      if (!d.sync || !d.track) continue;
      const o = this.guide(d);
      if (!o.track) { d.sync = false; continue; }
      if (d.playing && !o.playing) continue; // nothing to follow: hold the tempo we have
      const want = d.inStep(o);
      if (Math.abs(want - d.p.tempo) > 1e-6) d.set('tempo', want, 'sync');
      if (d.state.playing && o.state.playing && !d.state.free && !o.state.free && !d.rolling && !d.bend && !o.bend) {
        const err = this.phaseError(d);
        if (Math.abs(err) > 0.04) { d.seek(d.time() + err); continue; } // far out (the other deck was just started or moved): go straight there
        const fix = Math.abs(err) < 0.0005 ? 0 : clamp(err * 2.5, -0.025, 0.025);
        if (fix !== d.fix) d.pushRate(fix);
      }
    }
    this.emit('tick', now);
  }
  /** Seconds that deck `d` lags the other deck's beat (negative = ahead). */
  phaseError(d) { const t = d.time(); return d.phased(t) - t; }
}
