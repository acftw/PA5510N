// Four short synthesized tracks so the app can be tried (and tested) without any music files.
export const DEMOS = [
  { title: 'Night Bus', artist: 'Demo', bpm: 122, root: 9, minor: true, prog: [0, 8, 3, 10], bass: [0, 3, 6, 10, 14], seed: 1 },
  { title: 'Glass Harbour', artist: 'Demo', bpm: 124, root: 4, minor: true, prog: [0, 3, 10, 8], bass: [2, 6, 10, 14], seed: 2 },
  { title: 'Sunday Circuit', artist: 'Demo', bpm: 126, root: 7, minor: false, prog: [0, 9, 5, 7], bass: [0, 3, 8, 11], seed: 3 },
  { title: 'Red Line', artist: 'Demo', bpm: 128, root: 2, minor: true, prog: [0, 0, 8, 10], bass: [2, 3, 6, 7, 10, 11, 14, 15], seed: 4 },
];

export function renderDemo(d, sr = 44100, bars = 64, lead = 0.12) {
  const spb = 60 / d.bpm, step = spb / 4, n = Math.floor((bars * 4 * spb + lead + 1) * sr);
  const L = new Float32Array(n), R = new Float32Array(n);
  let s = d.seed * 7919;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const add = (t, len, fn, pan = 0) => {
    const a = Math.round((t + lead) * sr), m = Math.floor(len * sr);
    for (let i = 0; i < m && a + i < n; i++) { const v = fn(i / sr); L[a + i] += v * (1 - pan); R[a + i] += v * (1 + pan); }
  };
  const kick = (t) => add(t, 0.28, (x) => 0.75 * Math.sin(2 * Math.PI * (48 * x + 9 * (1 - Math.exp(-x * 28)))) * Math.exp(-x * 11) * Math.min(1, x * 2000));
  const hat = (t, v) => { let p = 0; add(t, 0.07, (x) => { const w = rnd(), y = w - p; p = w; return y * v * Math.exp(-x * 60); }, 0.2); };
  const clap = (t) => { let p = 0; add(t, 0.18, (x) => { p += (rnd() - p) * 0.5; return p * 0.5 * Math.exp(-x * 22); }, -0.1); };
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const saw = (f, x, k) => { let v = 0; for (let h = 1; h <= k; h++) v += Math.sin(2 * Math.PI * f * h * x) / h; return v; };
  const scale = d.minor ? [0, 2, 3, 5, 7, 8, 10] : [0, 2, 4, 5, 7, 9, 11];
  const triad = (deg) => { const i = scale.indexOf(deg); return [0, 2, 4].map((k) => scale[(i + k) % 7] + (i + k >= 7 ? 12 : 0)); };
  for (let b = 0; b < bars; b++) {
    const t0 = b * 4 * spb, q = b / bars;
    const intro = q < 0.25, brk = q >= 0.5 && q < 0.625, outro = q >= 0.75;
    const deg = d.prog[Math.floor(b / 2) % 4];
    if (!brk) for (let k = 0; k < 4; k++) kick(t0 + k * spb);
    if (!intro || b >= bars / 8) { hat(t0 + 0.5 * spb, 0.16); hat(t0 + 1.5 * spb, 0.16); hat(t0 + 2.5 * spb, 0.16); hat(t0 + 3.5 * spb, 0.16); }
    if (!intro && !brk) { clap(t0 + spb); clap(t0 + 3 * spb); }
    if (!intro && !brk && !outro) for (const k of d.bass) {
      const f = hz(36 + d.root % 12 + deg);
      add(t0 + k * step, step * 0.95, (x) => 0.3 * saw(f, x, 4) * Math.min(1, x * 200) * Math.exp(-x * 5));
    }
    if (!intro && !(outro && q >= 0.875)) triad(deg).forEach((m, i) => {
      const f = hz(60 + d.root - 12 + m), len = 4 * spb;
      add(t0, len, (x) => 0.045 * (saw(f, x, 5) + saw(f * 1.003, x, 3)) * Math.min(1, x * 12, (len - x) * 12), (i - 1) * 0.35);
    });
  }
  return { L, R, sr };
}
