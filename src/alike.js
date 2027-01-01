// Tells whether two files are the same recording by how they sound, whatever they are called.
import { PEAK_RATE } from './analysis.js';

const HZ = 10, SPAN = 20; // ten values a second; each compared with the two seconds around it
export const SAME = 0.65; // copies measure 0.7 to 1.0, different songs nearly always under 0.5
/** A small outline of a song: how its lows, mids and highs rise and fall. From the stored waveform. */
export function outline(peaks) {
  const n = Math.floor((peaks[0].length / PEAK_RATE) * HZ), k = PEAK_RATE / HZ, o = new Float32Array(n * 3), v = new Float32Array(n), c = new Float64Array(n + 1);
  for (let b = 0; b < 3; b++) {
    for (let i = 0; i < n; i++) { let s = 0; const a = Math.round(i * k), z = Math.round((i + 1) * k); for (let j = a; j < z; j++) s += peaks[b][j]; v[i] = s / (z - a); c[i + 1] = c[i] + v[i]; }
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - SPAN), z = Math.min(n, i + SPAN + 1); o[b * n + i] = v[i] - (c[z] - c[a]) / (z - a); }
  }
  return { n, o };
}
/** How closely two outlines match, -1 to 1, allowing one to start up to five seconds later than the other. */
export function alike(p, q) {
  const at = (lag, step) => {
    const a = Math.max(0, lag), z = Math.min(p.n, q.n + lag); let r = 0; if (z - a < 30 * HZ) return -1;
    for (let b = 0; b < 3; b++) { let xy = 0, xx = 0, yy = 0; for (let i = a; i < z; i += step) { const x = p.o[b * p.n + i], y = q.o[b * q.n + i - lag]; xy += x * y; xx += x * x; yy += y * y; } r += xy / Math.sqrt(xx * yy + 1e-9) / 3; }
    return r;
  };
  let best = -1, lag = 0; for (let l = -5 * HZ; l <= 5 * HZ; l++) { const r = at(l, 3); if (r > best) { best = r; lag = l; } }
  return at(lag, 1);
}

// Which songs are in the library more than once
const NOISE = /^(extended|mix|original|official|video|audio|music|lyrics?|visualizer|hq|hd|\d+kbps|320|free|download|copy|ezmp3|mp3convert|soundcloud|youtube|cc|co|org|com|out|now|feat|ft|the|and|a|of|\d+)$/;
const words = (s) => (s || '').toLowerCase().replace(/%20|_/g, ' ').normalize('NFKD').replace(/\p{M}/gu, '').split(/[^\p{L}\p{N}]+/u).filter((w) => w && !NOISE.test(w));
/** The version a name says it is: a voice or music only file, a radio cut. These are not the same as the full song. */
const version = (t) => { const s = `${t.title} ${t.file || ''}`.toLowerCase(); return [/acapp?ell?a|\[vocals\]/, /instru?mental|\[music\]/, /radio (edit|mix)/].map((r) => +r.test(s)).join(''); };
/** How sure we are that two files are the same track, from the sound (`s`, from alike) and what they are called. */
export function repeated(a, b, s) {
  if (s < 0.5 || version(a) !== version(b)) return false;
  if (s >= 0.75) return true; // no doubt, whatever they are called
  const x = new Set(words(a.title)), y = new Set(words(b.title)), all = [...x], both = all.filter((w) => y.has(w)).length, named = both > 0 && both === Math.min(x.size, y.size), exact = named && x.size === y.size;
  return s >= SAME ? named || Math.abs(a.a.duration - b.a.duration) < 1.5 : exact && Math.abs(a.a.duration - b.a.duration) < 1.5;
}
/** Groups of the same track, best copy first. `outlineOf(track)` gives its outline, `rest` is called often so the screen keeps moving. */
export async function repeats(tracks, outlineOf, rest = async () => {}) {
  const list = tracks.filter((t) => t.a && t.a.duration >= 60).sort((a, b) => a.a.bpm - b.a.bpm), lines = new Map(), boss = new Map(list.map((t) => [t, t])), top = (t) => { while (boss.get(t) !== t) t = boss.get(t); return t; };
  for (const t of list) { lines.set(t, await outlineOf(t)); await rest(); }
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].a.bpm / list[i].a.bpm < 1.004; j++) {
    const a = list[i], b = list[j], p = lines.get(a), q = lines.get(b); if (!p || !q || Math.abs(a.a.duration - b.a.duration) > 45 || top(a) === top(b)) continue;
    if (repeated(a, b, alike(p, q))) boss.set(top(b), top(a)); await rest();
  }
  const groups = new Map(); for (const t of list) { const k = top(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const worth = (t) => (t.map?.tv ? 4 : 0) + (t.words ? 2 : 0) + (t.cues?.some((c) => c != null) && !t.autoCues ? 1 : 0); // keep the one that is analysed or has your cues, then the longest, then the biggest file
  return [...groups.values()].filter((g) => g.length > 1).map((g) => g.sort((a, b) => worth(b) - worth(a) || Math.round((b.a.duration - a.a.duration) / 3) || (b.size || 0) - (a.size || 0)));
}
