// Does this voice fit that music? Compares the notes sung in each bar with the notes played in the bar underneath.
import { clamp } from './music.js';
import { TONE } from './tone.js';

const memo = new WeakMap();
/** Notes per bar: { n, voice, chords, rub, total } where the last holds the whole song in one row. Null until the song is analysed. */
export function notesOf(track) {
  const { map, a: g } = track; if (!map?.tv) return null;
  const sig = [g.bpm, g.offset, g.end].join(), old = memo.get(map); if (old?.sig === sig) return old.out;
  const bar = 240 / g.bpm, n = Math.max(0, Math.floor((g.end - g.offset) / bar + 0.01)), rows = map.tv.length / 12;
  let loud = 0; for (const x of map.v) if (x > loud) loud = x;
  const floor = Math.max(6, loud * 0.2), voice = new Float32Array((n + 1) * 12), chords = new Float32Array((n + 1) * 12), rub = new Float32Array((n + 1) * 12), sung = new Uint8Array(n + 1), played = new Uint8Array(n + 1);
  const V = new Float64Array(12), H = new Float64Array(12), VT = new Float64Array(12), HT = new Float64Array(12);
  const put = (b) => {
    const v = V.reduce((x, y) => x + y, 0), h = H.reduce((x, y) => x + y, 0); sung[b] = +(v > 0); played[b] = +(h > 0);
    if (v) { let q = 0; for (let k = 0; k < 12; k++) q += (V[k] / v - 1 / 12) ** 2; q = Math.sqrt(q) || 1; for (let k = 0; k < 12; k++) voice[b * 12 + k] = (V[k] / v - 1 / 12) / q; }
    if (h) {
      let q = 0, top = 0, m = 0; for (let k = 0; k < 12; k++) { q += (H[k] / h - 1 / 12) ** 2; top = Math.max(top, H[k]); } q = Math.sqrt(q) || 1;
      // `rub`: good to sing what is played, bad to sing a semitone away from it.
      for (let k = 0; k < 12; k++) { const x = H[k] / top, y = Math.max(H[(k + 1) % 12], H[(k + 11) % 12]) / top; chords[b * 12 + k] = (H[k] / h - 1 / 12) / q; m += rub[b * 12 + k] = x - 0.6 * y * (1 - x); }
      let r = 0; for (let k = 0; k < 12; k++) r += (rub[b * 12 + k] -= m / 12) ** 2; r = Math.sqrt(r) || 1; for (let k = 0; k < 12; k++) rub[b * 12 + k] /= r;
    }
  };
  for (let b = 0; b < n; b++) {
    V.fill(0); H.fill(0);
    for (let i = Math.max(0, Math.round((g.offset + b * bar) / TONE)), z = Math.min(rows, Math.round((g.offset + (b + 1) * bar) / TONE)); i < z; i++) {
      const j = i * 2, sing = Math.max(map.v[j] || 0, map.v[j + 1] || 0), play = Math.max(map.m[j] || 0, map.m[j + 1] || 0);
      for (let k = 0; k < 12; k++) { if (sing > floor) V[k] += map.tv[i * 12 + k]; if (play > 8) H[k] += map.ti[i * 12 + k]; }
    }
    put(b); for (let k = 0; k < 12; k++) { VT[k] += V[k]; HT[k] += H[k]; }
  }
  V.set(VT); H.set(HT); put(n);
  const out = { n, voice, chords, rub, sung, played }; memo.set(map, { sig, out }); return out;
}

/** Fit of voice bar i, moved `s` semitones, to music bar j: about 1 for the same notes, 0 for chance, below 0 for a clash. */
function one(A, i, B, j, s) { let x = 0; for (let k = 0, o = ((-s % 12) + 12) % 12; k < 12; k++) x += A.voice[i * 12 + ((k + o) % 12)] * (B.chords[j * 12 + k] + B.rub[j * 12 + k]); return x / 2; }

const FULL = 0.65; // what a singer over their own music typically reaches
/** 0 (clash) to 1 (made for each other) for `len` bars of voice from bar `i` over music from bar `j`. Null when there is too little to go by. */
export function harmony(voice, i, music, j, len, s = 0) {
  let x = 0, c = 0;
  for (let b = 0; b < len; b++) if (voice.sung[i + b] && music.played[j + b] && i + b < voice.n && j + b < music.n) { x += one(voice, i + b, music, j + b, s); c++; }
  if (c < Math.min(3, len / 2)) return null;
  // A few bars can mislead, so the songs as a whole count too.
  return clamp((0.6 * x) / c + 0.32 * one(voice, voice.n, music, music.n, s) + 0.1, 0, FULL) / FULL;
}
