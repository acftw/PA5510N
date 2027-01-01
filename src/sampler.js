// Eight one-shot sounds, synthesized so there is nothing to download or license.
const TAU = 2 * Math.PI;
const SOUNDS = [
  ['Air horn', 1.1, (t) => { let v = 0; for (const f of [466, 470, 587, 591]) for (let h = 1; h < 7; h++) v += Math.sin(TAU * f * h * t * (1 - 0.02 * Math.exp(-t * 30))) / h; return 0.16 * v * Math.min(1, t * 90, (1.1 - t) * 14); }],
  ['Siren', 2.2, (t) => 0.3 * Math.sin(TAU * 700 * t - (260 / 1.4) * Math.cos(TAU * 1.4 * t)) * Math.min(1, t * 50, (2.2 - t) * 5)],
  ['Laser', 0.45, (t) => 0.4 * Math.sign(Math.sin(TAU * (200 * t + 260 * (1 - Math.exp(-t * 9))))) * Math.exp(-t * 7)],
  ['Riser', 3.8, (t, n) => (0.28 * n() * (t / 3.8) + 0.14 * Math.sin(TAU * (180 * t + 65 * t * t))) * (t / 3.8) * Math.min(1, (3.8 - t) * 60)],
  ['Impact', 2.4, (t, n) => 0.8 * Math.sin(TAU * (38 * t + 5 * (1 - Math.exp(-t * 14)))) * Math.exp(-t * 2) + 0.4 * n() * Math.exp(-t * 7)],
  ['Kick', 0.35, (t) => 0.95 * Math.sin(TAU * (50 * t + 7 * (1 - Math.exp(-t * 30)))) * Math.exp(-t * 9)],
  ['Clap', 0.3, (t, n) => 0.6 * n() * (t < 0.03 ? Math.abs(Math.sin(TAU * 50 * t)) : Math.exp(-(t - 0.03) * 20))],
  ['Vinyl spin', 0.8, (t) => { const p = 2.2 * (1 - (1 - t / 0.8) ** 2); return 0.35 * Math.sin(TAU * 240 * p) * Math.sin(TAU * 5 * p) * Math.min(1, (0.8 - t) * 12); }],
];

export class Sampler {
  names = SOUNDS.map((s) => s[0]);
  constructor(engine) {
    this.ctx = engine.ctx;
    this.gain = new GainNode(this.ctx, { gain: 0.6 }); this.gain.connect(engine.master);
    this.live = []; this.made = [];
    SOUNDS.forEach((_, i) => setTimeout(() => this.sound(i), 1500 + i * 150)); // ready before the first press
  }
  get volume() { return this.level ?? 0.77; }
  set volume(v) { this.level = v; this.gain.gain.setTargetAtTime(v * v, this.ctx.currentTime, 0.012); }
  sound(i) {
    if (this.made[i]) return this.made[i];
    const [, len, fn] = SOUNDS[i], sr = this.ctx.sampleRate, b = new AudioBuffer({ length: Math.ceil(len * sr), sampleRate: sr }), d = b.getChannelData(0), noise = () => Math.random() * 2 - 1;
    for (let k = 0; k < d.length; k++) d[k] = fn(k / sr, noise);
    return (this.made[i] = b);
  }
  /** Start a sound, or stop it if it is already playing. */
  hit(i) {
    if (this.live[i]) return this.live[i].stop();
    const s = new AudioBufferSourceNode(this.ctx, { buffer: this.sound(i) });
    s.connect(this.gain); s.start(); this.live[i] = s;
    s.onended = () => { if (this.live[i] === s) this.live[i] = null; };
  }
}
