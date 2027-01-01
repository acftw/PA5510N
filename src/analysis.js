// Track analysis: beat grid, musical key, energy, structure and waveform. Pure functions, no browser APIs.
import { apply } from './settle.js';
import { mod, clamp } from './music.js';

export const PEAK_RATE = 150; // waveform points per second
const hopFor = (sr) => (sr > 30000 ? 128 : 64); // about 3 ms

// One-pole-pair (biquad) filters are plenty for band energies.
function biquad(type, f, sr) {
  const w = (2 * Math.PI * f) / sr, c = Math.cos(w), a = Math.sin(w) / (2 * Math.SQRT1_2), k = type === 'lp' ? 1 - c : 1 + c;
  const a0 = 1 + a;
  return { b0: k / 2 / a0, b1: (type === 'lp' ? k : -k) / a0, b2: k / 2 / a0, a1: (-2 * c) / a0, a2: (1 - a) / a0, x1: 0, x2: 0, y1: 0, y2: 0 };
}
function run(q, x) {
  const y = q.b0 * x + q.b1 * q.x1 + q.b2 * q.x2 - q.a1 * q.y1 - q.a2 * q.y2;
  q.x2 = q.x1; q.x1 = x; q.y2 = q.y1; q.y1 = y;
  return y;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, h = len >> 1;
    for (let k = 0; k < h; k++) {
      const c = Math.cos(ang * k), s = Math.sin(ang * k);
      for (let i = k; i < n; i += len) {
        const j = i + h, r = re[j] * c - im[j] * s, m = re[j] * s + im[j] * c;
        re[j] = re[i] - r; im[j] = im[i] - m; re[i] += r; im[i] += m;
      }
    }
  }
}

const quantile = (arr, q) => { const s = Float64Array.from(arr).sort(); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };

export function bands(L, R, sr) {
  const HOP = hopFor(sr), n = L.length, frames = Math.floor(n / HOP);
  const env = [0, 1, 2, 3].map(() => new Float32Array(frames));
  const pn = Math.ceil((n / sr) * PEAK_RATE), peaks = [0, 1, 2].map(() => new Float32Array(pn));
  const lp1 = biquad('lp', 150, sr), hp1 = biquad('hp', 150, sr), lp2 = biquad('lp', 800, sr);
  const hp2 = biquad('hp', 800, sr), lp3 = biquad('lp', 4000, sr), hp3 = biquad('hp', 4000, sr);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const x = (L[i] + R[i]) * 0.5;
    sum += x * x;
    const a = run(lp1, x), b = run(lp2, run(hp1, x)), c = run(lp3, run(hp2, x)), d = run(hp3, x);
    const f = (i / HOP) | 0;
    if (f < frames) { env[0][f] += a * a; env[1][f] += b * b; env[2][f] += c * c; env[3][f] += d * d; }
    const p = ((i * PEAK_RATE) / sr) | 0;
    const m = Math.abs(b + c), al = Math.abs(a), h = Math.abs(d);
    if (al > peaks[0][p]) peaks[0][p] = al;
    if (m > peaks[1][p]) peaks[1][p] = m;
    if (h > peaks[2][p]) peaks[2][p] = h;
  }
  for (const e of env) for (let f = 0; f < frames; f++) e[f] = Math.sqrt(e[f] / HOP);
  return { env, peaks, rms: Math.sqrt(sum / Math.max(1, n)) };
}

export function onsets(env) {
  const n = env[0].length, all = new Float32Array(n), low = new Float32Array(n);
  env.forEach((e, b) => {
    const ref = quantile(e, 0.9) || 1e-9;
    const w = [1.4, 0.8, 0.8, 0.6][b];
    let prev = 0;
    for (let f = 1; f < n; f++) {
      const v = Math.log1p((20 * e[f]) / ref);
      const slow = prev;
      prev = v > prev ? v : prev + (v - prev) * 0.12; // fast up, slow down: ignores ripple inside a note
      const d = Math.max(0, v - slow) * w;
      all[f] += d;
      if (b === 0) low[f] = d;
    }
  });
  return { all, low };
}

function tempo(onset, rate, dur) {
  // Coarse: autocorrelation of the mean-removed onset curve at 1/4 rate.
  const D = 4, m = Math.floor(onset.length / D), r4 = rate / D, x = new Float32Array(m);
  let mean = 0;
  for (let i = 0; i < m; i++) { for (let j = 0; j < D; j++) x[i] += onset[i * D + j]; mean += x[i] / m; }
  for (let i = 0; i < m; i++) x[i] -= mean;
  const maxLag = Math.min(m - 1, Math.ceil((r4 * 60 * 4) / 60) + 2), ac = new Float64Array(maxLag + 1);
  for (let l = 1; l <= maxLag; l++) { let s = 0; for (let i = l; i < m; i++) s += x[i] * x[i - l]; ac[l] = s / (m - l); }
  const at = (l) => { const i = Math.floor(l), f = l - i; return i + 1 > maxLag ? 0 : ac[i] * (1 - f) + ac[i + 1] * f; };
  let best = 120, top = -Infinity;
  for (let bpm = 65; bpm <= 190; bpm += 0.25) {
    const l = (r4 * 60) / bpm;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 125) / 0.55) ** 2);
    const s = (at(l) + 0.6 * at(2 * l) + 0.6 * at(4 * l)) * prior;
    if (s > top) { top = s; best = bpm; }
  }
  // Fine: strength of the beat frequency and its harmonics over the whole track.
  const strength = (bpm) => {
    let total = 0;
    for (const [h, w] of [[1, 1], [2, 0.6], [4, 0.6]]) {
      const w0 = (2 * Math.PI * h * bpm) / 60 / r4, c = Math.cos(w0), s = Math.sin(w0);
      let cr = 1, ci = 0, re = 0, im = 0;
      for (let i = 0; i < m; i++) {
        re += x[i] * cr; im += x[i] * ci;
        const t = cr * c - ci * s; ci = cr * s + ci * c; cr = t;
      }
      total += w * Math.hypot(re, im);
    }
    return total;
  };
  for (const [span, step] of [[best * 0.015, 0.03], [0.04, 0.004]]) {
    let b = best, t = -1;
    for (let v = best - span; v <= best + span; v += step) { const s = strength(v); if (s > t) { t = s; b = v; } }
    best = b;
  }
  const round = Math.round(best);
  if ((Math.abs(best - round) / best) * dur < 0.03) best = round; // same grid to within 30 ms over the track
  return Math.round(best * 1000) / 1000;
}

export function beatPhase(on, rate, bpm) {
  const period = (rate * 60) / bpm, bins = 160, h = new Float64Array(bins), n = on.all.length;
  for (let i = 0; i < n; i++) h[Math.floor(((i % period) / period) * bins) % bins] += on.low[i] * 1.5 + on.all[i];
  const sm = h.map((_, i) => 0.25 * h[mod(i - 1, bins)] + 0.5 * h[i] + 0.25 * h[(i + 1) % bins]);
  let p = 0;
  for (let i = 1; i < bins; i++) if (sm[i] > sm[p]) p = i;
  let c = 0, w = 0;
  for (let k = -2; k <= 2; k++) { const v = h[mod(p + k, bins)]; c += v * k; w += v; }
  return (mod(p + 0.5 + (w ? c / w : 0), bins) / bins) * (60 / bpm);
}

/** How far the real beats sit from a steady grid, every 4 bars: [{ t, off, w }], seconds. Positive = beats are late. */
export function gridError(on, rate, bpm, phase, dur) {
  const spb = 60 / bpm, bins = 192, span = 32 * spb, hop = 16 * spb, fold = (from, to) => {
    const h = new Float64Array(bins);
    for (let i = Math.max(0, Math.floor(from * rate)), z = Math.min(on.all.length, to * rate); i < z; i++) {
      const b = (i / rate - phase) / spb; h[Math.floor((b - Math.floor(b)) * bins) % bins] += on.low[i] * 1.5 + on.all[i] * 0.5;
    }
    return h;
  };
  const ref = fold(0, dur), out = [], reach = Math.round(bins * 0.2);
  const mean = (h) => h.reduce((x, y) => x + y, 0) / bins, mr = mean(ref);
  for (let t = phase; t + span / 2 < dur; t += hop) {
    const h = fold(t, t + span), mh = mean(h), c = [];
    let e = 0, er = 0; for (let i = 0; i < bins; i++) { e += (h[i] - mh) ** 2; er += (ref[i] - mr) ** 2; }
    for (let s = -reach; s <= reach; s++) { let x = 0; for (let i = 0; i < bins; i++) x += (ref[i] - mr) * (h[mod(i + s, bins)] - mh); c.push(x); }
    let k = 0; for (let i = 1; i < c.length; i++) if (c[i] > c[k]) k = i;
    const edge = k === 0 || k === c.length - 1, d = edge ? 0 : c[k - 1] - 2 * c[k] + c[k + 1], frac = d ? (0.5 * (c[k - 1] - c[k + 1])) / d : 0;
    out.push({ t: t + span / 2, off: ((k - reach + frac) / bins) * spb, w: edge ? 0 : e && er ? Math.max(0, c[k] / Math.sqrt(e * er)) : 0 });
  }
  return out;
}

export function chromagram(L, R, sr) {
  const d = Math.max(1, Math.round(sr / 11025)), fs = sr / d, n = Math.floor(L.length / d);
  const x = new Float32Array(n), a = biquad('lp', 2500, sr), b = biquad('lp', 2500, sr);
  for (let i = 0; i < n * d; i++) { const y = run(b, run(a, (L[i] + R[i]) * 0.5)); if (i % d === 0) x[i / d] = y; }
  const N = 8192, hop = 2048, win = new Float32Array(N), frames = Math.max(0, Math.floor((n - N) / hop) + 1);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  // Start above the kick drum, whose own pitch would skew the key.
  const lo = Math.ceil((120 * N) / fs), hi = Math.min(N / 2 - 2, Math.floor((1800 * N) / fs));
  const total = new Float64Array(12), rows = [];
  for (let f = 0; f < frames; f++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[f * hop + i] * win[i];
    fft(re, im);
    const mag = new Float64Array(hi + 2), row = new Float64Array(12);
    for (let k = lo - 1; k <= hi + 1; k++) mag[k] = Math.hypot(re[k], im[k]);
    for (let k = lo; k <= hi; k++) {
      if (mag[k] <= mag[k - 1] || mag[k] < mag[k + 1]) continue;
      const den = mag[k - 1] - 2 * mag[k] + mag[k + 1], off = den ? (0.5 * (mag[k - 1] - mag[k + 1])) / den : 0;
      const midi = 69 + 12 * Math.log2((((k + off) * fs) / N) / 440), pc = Math.round(midi);
      row[mod(pc, 12)] += mag[k] * Math.max(0, 1 - 1.6 * Math.abs(midi - pc));
    }
    const s = row.reduce((p, q) => p + q, 0);
    if (s > 0.05) for (let k = 0; k < 12; k++) total[k] += row[k];
    rows.push(s ? row.map((v) => v / s) : row);
  }
  return { total, rows, rate: fs / hop, lag: N / 2 / fs };
}

const MAJ = [5, 2, 3.5, 2, 4.5, 4, 2, 4.5, 2, 3.5, 1.5, 4];
const MIN = [5, 2, 3.5, 4.5, 2, 4, 2, 4.5, 3.5, 2, 3, 2.5];
function findKey(chroma) {
  const corr = (p, r) => {
    const mp = p.reduce((a, b) => a + b) / 12, mc = chroma.reduce((a, b) => a + b) / 12;
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < 12; i++) { const a = p[i] - mp, b = chroma[(i + r) % 12] - mc; xy += a * b; xx += a * a; yy += b * b; }
    return yy ? xy / Math.sqrt(xx * yy) : 0;
  };
  const all = [];
  for (let pc = 0; pc < 12; pc++) all.push({ pc, minor: false, s: corr(MAJ, pc) }, { pc, minor: true, s: corr(MIN, pc) });
  all.sort((a, b) => b.s - a.s);
  return { pc: all[0].pc, minor: all[0].minor };
}

/** First downbeat plus song structure, in seconds. */
function structure(env, rate, bpm, phase, chroma, dur) {
  const spb = 60 / bpm, beats = Math.max(1, Math.floor((dur - phase) / spb));
  const feat = [], low = [], loud = [];
  for (let b = 0; b < beats; b++) {
    const t = phase + b * spb, a = Math.floor(t * rate), z = Math.max(a + 1, Math.min(env[0].length, Math.floor((t + spb) * rate)));
    const v = env.map((e) => { let s = 0; for (let i = a; i < z; i++) s += e[i] || 0; return s / (z - a); });
    low.push([v[0], v[1]]); loud.push(v[0] + v[1] + v[2] + v[3]);
    const c = chroma.rows[clamp(Math.round((t + spb / 2 - chroma.lag) * chroma.rate), 0, Math.max(0, chroma.rows.length - 1))];
    feat.push([v, c || new Float64Array(12)]);
  }
  const ref = [0, 1, 2, 3].map((k) => quantile(feat.map((f) => f[0][k]), 0.9) || 1);
  const novelty = (b, w) => {
    if (b < w || b + w > beats) return 0;
    let s = 0;
    for (let k = 0; k < 4; k++) { let d = 0; for (let i = 0; i < w; i++) d += feat[b + i][0][k] - feat[b - 1 - i][0][k]; s += Math.abs(d / w / ref[k]); }
    for (let k = 0; k < 12; k++) { let d = 0; for (let i = 0; i < Math.min(w, 4); i++) d += feat[b + i][1][k] - feat[b - 1 - i][1][k]; s += Math.abs(d / Math.min(w, 4)); }
    return s;
  };
  const pick = (period, step, w, start, all = []) => {
    let best = 0, top = -1;
    for (let p = 0; p < period; p++) {
      let s = 0, n = 0;
      for (let b = start + p * step; b < beats; b += period * step) { s += novelty(b, w) ** 2; n++; }
      all.push(n ? s / n : 0); if (n && s / n > top * 1.0001) { top = s / n; best = p; }
    }
    return best;
  };
  const scores = []; let down = pick(4, 1, 4, 0, scores);
  // Two beats almost level? The bass comes back on beat one after a break, so let that decide, if it always comes back on the same beat.
  if ([...scores].sort((a, b) => b - a)[1] > scores[down] * 0.94) {
    const back = [0, 0, 0, 0], bass = (b) => low[b][0] / ref[0], over = (b, n) => { let s = 0; for (let i = 0; i < n; i++) s += bass(b + i); return s / n; };
    for (let b = 4; b + 8 < beats; b++) if (over(b - 2, 2) < 0.3 && bass(b - 1) < 0.35 && Math.min(bass(b), bass(b + 1), bass(b + 2), bass(b + 3)) > 0.45 && over(b, 8) > 0.55) back[b % 4]++;
    const most = back.indexOf(Math.max(...back)); if (back[most] >= 4 && back[most] === back.reduce((x, y) => x + y)) down = most;
  }
  const phrase = pick(8, 4, 16, down);
  const bars = Math.floor((beats - down) / 4), barLow = [], barLoud = [];
  for (let b = 0; b < bars; b++) {
    const s = down + b * 4;
    barLow.push([0, 1].map((k) => (low[s][k] + low[s + 1][k] + low[s + 2][k] + low[s + 3][k]) / 4));
    barLoud.push((loud[s] + loud[s + 1] + loud[s + 2] + loud[s + 3]) / 4);
  }
  const quiet = quantile(barLoud, 0.5) * 0.06, refs = [0, 1].map((k) => quantile(barLow.map((v) => v[k]), 0.75) || 1);
  // A kick-only intro already has bass, so judge fullness from bass and low-mids together.
  const full = barLow.map((v) => Math.min(1, v[0] / refs[0]) + Math.min(1, v[1] / refs[1]) > 1.35);
  let first = barLoud.findIndex((v) => v > quiet), last = bars;
  if (first < 0) first = 0;
  while (last > first + 1 && barLoud[last - 1] <= quiet) last--;
  let introEnd = full.findIndex((v, i) => i >= first && v);
  if (introEnd < 0) introEnd = first;
  let outro = last;
  while (outro > introEnd + 1 && !full[outro - 1]) outro--;
  const at = (bar) => phase + (down + bar * 4) * spb;
  return { offset: at(0), phrase, mixIn: at(first), introEnd: at(introEnd), outro: at(outro), end: Math.min(dur, at(last)) };
}

export function analyze(L, R, sr) {
  const dur = L.length / sr, rate = sr / hopFor(sr);
  const { env, peaks, rms } = bands(L, R, sr);
  const on = onsets(env), chroma = chromagram(L, R, sr);
  const beatless = !on.all.some((v) => v > 0) || dur < 4;
  const bpm = beatless ? 120 : tempo(on.all, rate, dur);
  const phase = beatless ? 0 : beatPhase(on, rate, bpm);
  const s = structure(env, rate, bpm, phase, chroma, dur);
  const db = 20 * Math.log10(rms + 1e-9);
  const top = Math.max(0.05, ...peaks.map((p) => quantile(p, 0.998)));
  const out = {
    bpm, offset: s.offset, phrase: s.phrase, mixIn: s.mixIn, introEnd: s.introEnd, outro: s.outro, end: s.end,
    key: findKey(chroma.total), duration: dur, loudness: db,
    energy: Math.round(clamp(1 + ((db + 22) / 16) * 7 + clamp((bpm - 100) / 40, -0.5, 2), 1, 10)),
    peaks: peaks.map((p) => Uint8Array.from(p, (v) => Math.min(255, (v / top) * 255))),
  };
  if (!beatless && dur > 60) apply(out, out.peaks);
  return out;
}
