// Keys, the Camelot wheel, and beat-grid arithmetic shared by the engine, Auto DJ and UI.
// A key is { pc: 0-11 (C=0), minor: boolean }. A grid is { bpm, offset } with offset = first downbeat in seconds.

const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const mod = (a, n) => ((a % n) + n) % n;
export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

export const transpose = (key, semis) => ({ pc: mod(key.pc + semis, 12), minor: key.minor });
export const keyName = (k) => NAMES[k.pc] + (k.minor ? 'm' : '');
export function camelot(k) {
  const major = k.minor ? k.pc + 3 : k.pc;
  return { n: mod(major * 7 + 7, 12) + 1, l: k.minor ? 'A' : 'B' };
}
export const camelotName = (k) => { const c = camelot(k); return c.n + c.l; };

/** 0 = same key, 1 = neighbour on the wheel (mixes cleanly), larger = more clash. */
export function keyDistance(a, b) {
  const x = camelot(a), y = camelot(b);
  const d = Math.abs(x.n - y.n), ring = Math.min(d, 12 - d);
  return ring + (x.l === y.l ? 0 : 1);
}

export const beatAt = (g, t) => ((t - g.offset) * g.bpm) / 60;
export const timeOf = (g, beat) => g.offset + (beat * 60) / g.bpm;

/** Tempo ratio that makes `bpm` match `target`, allowing half/double time. */
export function matchRatio(bpm, target) {
  let r = target / bpm;
  while (r > Math.SQRT2) r /= 2;
  while (r < Math.SQRT1_2) r *= 2;
  return r;
}

export const fmtTime = (s) => {
  s = Math.max(0, s || 0);
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};
