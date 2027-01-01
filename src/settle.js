// A second look at a song once its beats are known: is beat one really beat one, was the first bar missed, and where does it break down?
// Works from the stored waveform (lows, mids and highs), so songs already in the library can be corrected without reading them again.
import { PEAK_RATE } from './analysis.js';
import { feelOf } from './feel.js';
const mod = (a, n) => ((a % n) + n) % n;

/** The bar a breakdown really starts on: they come on the phrase, but the beat may stop a bar early or ring a bar over. */
export const breakBars = (a) => (a.breaks || []).map((t) => { const b = Math.round(((t - a.offset) * a.bpm) / 240), p = Math.round(b / 4) * 4; return Math.abs(p - b) <= 1 ? p : null; }).filter((b) => b !== null);
export const SETTLED = 3; // raise this when songs should be read again
/**
 * Every stretch where the kick plays, [[start, end]] in seconds: a loud thump on the beat, out of a gap, on three beats of four. It starts with four such bars in a row
 * and is over when three bars go without. The first one is where a song is cued, and its end is where the intro stops being any use for mixing.
 * Checked against the audio of 506 songs: the first kick is right for 85 in 100 (74 before).
 */
export function kickRuns(a, peaks, rate = PEAK_RATE) {
  const low = peaks[0], beat = 60 / a.bpm, n = Math.max(0, Math.floor((a.end - a.offset) / beat)), on = [], up = [];
  for (let i = 0; i < n; i++) {
    const t = a.offset + i * beat, from = Math.max(0, Math.round((t - 0.02) * rate)), to = Math.min(low.length, Math.round((t + beat * 0.3) * rate)); let top = 0, gap = Infinity;
    for (let j = from; j < to; j++) top = Math.max(top, low[j]); for (let j = Math.max(0, Math.round((t - beat * 0.35) * rate)); j < from; j++) gap = Math.min(gap, low[j]);
    on.push(top); up.push(top - (gap === Infinity ? 0 : gap));
  }
  const loud = ([...on].sort((x, y) => x - y)[Math.floor(n * 0.8)] || 1) * 0.5, bars = [...Array(n >> 2).keys()].map((b) => [0, 1, 2, 3].filter((i) => on[b * 4 + i] > loud && up[b * 4 + i] > 0.3 * on[b * 4 + i]).length);
  const line = (b) => { const p = Math.round(b / 4) * 4; return a.offset + (Math.abs(p - b) <= 1 ? p : b) * beat * 4; }, runs = [];
  for (let b = 0; b + 4 <= bars.length; b++) if (bars.slice(b, b + 4).every((c) => c >= 3)) { let e = b + 4; while (e < bars.length && bars.slice(e, e + 3).some((c) => c > 1)) e++; runs.push([line(b), line(e)]); b = e; }
  return runs;
}
/** Where the beat really stops (seconds): files often go on for bars of fading or silence after it, and there is nothing left to mix with there. */
export function beatStop(a, peaks, rate = PEAK_RATE) {
  const bar = 240 / a.bpm, n = Math.max(1, Math.ceil((peaks[0].length / rate - a.offset) / bar)), lane = (p) => [...Array(n).keys()].map((b) => { let s = 0, c = 0; for (let i = Math.max(0, Math.round((a.offset + b * bar) * rate)), z = Math.min(p.length, Math.round((a.offset + (b + 1) * bar) * rate)); i < z; i++, c++) s += p[i]; return c > bar * rate * 0.5 ? s / c : 0; });
  const low = lane(peaks[0]), enough = ([...low].sort((x, y) => x - y)[Math.floor(n * 0.75)] || 1) * 0.4; let b = n - 1; while (b > 0 && low[b] < enough) b--;
  return Math.min(a.end, a.offset + (b + 1) * bar);
}
/**
 * The drops, as you hear them: kick and bass come in together after bars without, and stay. [[start, end]] in seconds. The low end is loud and has no holes
 * between the beats: a kick on its own is loud too, but leaves them. Right for 3 in 4 second drops where the split songs tell the answer; build-ups alone gave 1 in 3.
 */
export function dropRuns(a, peaks, rate = PEAK_RATE) {
  const low = peaks[0], bar = 240 / a.bpm, n = Math.floor((low.length / rate - a.offset) / bar), loud = [], full = [], top = (v) => [...v].sort((x, y) => x - y)[Math.floor(v.length * 0.85)] || 1; if (n < 32) return [];
  for (let b = 0; b < n; b++) { const s = low.slice(Math.max(0, Math.round((a.offset + b * bar) * rate)), Math.round((a.offset + (b + 1) * bar) * rate)).sort(); loud.push(s.reduce((x, v) => x + v, 0) / (s.length || 1)); full.push(s[Math.floor(s.length * 0.4)] || 0); }
  const L = top(loud), F = top(full), on = loud.map((v, b) => v > 0.75 * L && full[b] > 0.65 * F), runs = [];
  for (let b = 0; b < n; b++) if (on[b]) { const r = runs[runs.length - 1]; if (r && b - r[1] <= 2) r[1] = b + 1; else runs.push([b, b + 1]); }
  return runs.filter(([s, e]) => s >= 20 && e - s >= 8 && on.slice(s, e).filter(Boolean).length >= 0.7 * (e - s)).map(([s, e]) => { const p = Math.round(s / 4) * 4; return [a.offset + (Math.abs(p - s) <= 1 ? p : s) * bar, a.offset + e * bar]; });
}
/** The same in bars; null when the waveform was never looked at. */
export const runBars = (a) => a.drops?.map((x) => x.map((t) => Math.round(((t - a.offset) * a.bpm) / 240))) ?? null;
/** The bar the kick comes in on. A fill can start it up to half a bar early, a crash can hide its first beat. */
export const kickBar = (a) => { if (a.kick == null) return null; const b = ((a.kick - a.offset) * a.bpm) / 240; return Math.max(0, Math.floor(b + 0.6)); };
/** The buildups found from the waveform, as [first bar, bar it drops on]. */
export const buildBars = (a) => (a.builds || []).map((x) => x.map((t) => Math.round(((t - a.offset) * a.bpm) / 240)));
const mid = (v) => [...v].sort((x, y) => x - y)[v.length >> 1];
/** How far the kicks of these bars are from the beat lines, in seconds: null when they don't agree. */
export function kickPhase(a, peaks, b0, bars = 16, rate = PEAK_RATE) {
  const p = peaks[0], beat = 60 / a.bpm, hits = [];
  for (let i = 0; i < bars * 4; i++) { const at = a.offset + (b0 * 4 + i) * beat; let best = 0, x = null; for (let k = Math.max(2, Math.round((at - beat * 0.45) * rate)); k < Math.min(p.length, (at + beat * 0.45) * rate); k++) if (p[k] - p[k - 2] > best) { best = p[k] - p[k - 2]; x = k / rate - at; } if (x !== null) hits.push([x, best]); }
  if (hits.length < bars * 2) return null; const loud = mid(hits.map((h) => h[1])) * 0.8, good = hits.filter((h) => h[1] >= loud).map((h) => h[0]), m = mid(good); return good.filter((x) => Math.abs(x - m) < 0.02).length >= good.length * 0.8 ? m : null;
}
const KICK = 0.009; // where a kick shows in the waveform when the grid is right
/** Put the beat lines on the kicks. A few hundredths of a second off is not seen in the waveform, but two songs mixed like that clatter. Only when the kicks agree all through the song. */
export function snug(a, peaks, rate = PEAK_RATE) {
  a.snug = 1; const n = Math.floor(((a.stop ?? a.end) - a.offset) * a.bpm / 240), found = []; for (let b = 0; b + 16 <= n; b += 8) { const x = kickPhase(a, peaks, b, 16, rate); if (x !== null) found.push(x); }
  if (found.length < 3) return 0; const m = mid(found), d = m - KICK; if (Math.abs(d) < 0.01 || Math.abs(d) > 0.07 || found.filter((x) => Math.abs(x - m) < 0.012).length < found.length * 0.8) return 0;
  const move = (t) => (t == null ? t : t + d); a.offset += d; for (const k of ['mixIn', 'introEnd', 'outro', 'kick']) if (a[k] != null) a[k] = Math.max(0, move(a[k])); for (const k of ['breaks']) if (a[k]) a[k] = a[k].map(move); for (const k of ['builds', 'drops', 'kicks']) if (a[k]) a[k] = a[k].map((x) => x.map(move)); return d;
}
/** Correct what the first reading found. `fixed`: you set this grid yourself, so only look for the breakdowns. */
export function apply(a, peaks, { fixed = false, rate } = {}) {
  const r = settle(a, peaks, rate, fixed), bar = 240 / a.bpm, moved = Math.round(((r.offset - a.offset) / bar) * 4), start = a.offset;
  if (moved) {
    const line = (t) => r.offset + Math.round((t - r.offset) / bar - 0.01) * bar, atStart = Math.abs(a.mixIn - start) < 0.02;
    a.offset = r.offset; a.mixIn = Math.max(0, atStart ? r.offset : line(a.mixIn)); a.introEnd = Math.max(a.mixIn, line(a.introEnd)); a.outro = Math.min(a.end, line(a.outro)); 
  }
  a.phrase = r.phrase;
  a.breaks = r.breaks; a.builds = r.builds; a.feel = r.feel; a.settled = SETTLED; return moved !== 0;
}
/** { offset, breaks: [seconds] }: the time of the first bar line (a little below zero when the file starts just after it), and where the beat falls away. */
export function settle(a, peaks, rate = PEAK_RATE, fixed = false) {
  const len = peaks[0].length, beat = 60 / a.bpm, bar = beat * 4, sums = peaks.map((p) => { const c = new Float64Array(len + 1); for (let i = 0; i < len; i++) c[i + 1] = c[i] + p[i]; return c; });
  const at = (t) => Math.min(len, Math.max(0, Math.round(t * rate))), level = (k, t0, t1) => { const i = at(t0), j = at(t1); return j > i ? (sums[k][j] - sums[k][i]) / (j - i) : 0; }, all = (t0, t1) => level(0, t0, t1) + level(1, t0, t1) + level(2, t0, t1);
  let offset = a.offset;
  // Beat one: the big changes in a song fall on it. Move only when nearly all of them agree on another beat.
  const news = []; for (let i = 16, n = (a.end - offset) / beat - 16; i < n; i++) { const t = offset + i * beat; let s = 0; for (const w of [4, 8]) for (let k = 0; k < 3; k++) s += Math.abs(level(k, t, t + w * beat) - level(k, t - w * beat, t)); news.push([s, i]); }
  news.sort((x, y) => y[0] - x[0]); const top = []; for (const n of news) { if (top.every((x) => Math.abs(x[1] - n[1]) > 12)) top.push(n); if (top.length >= 8) break; }
  const votes = [0, 0, 0, 0]; for (const [s, i] of top) votes[i % 4] += s;
  const total = votes.reduce((x, y) => x + y, 0), best = votes.indexOf(Math.max(...votes)), share = total ? votes[best] / total : 0;
  const start = (o) => { const x = mod(o, bar); return Math.min(x, bar - x) < 0.2; }; // most dance tracks begin on beat one
  if (!fixed && best && top.length >= 6 && (share > 0.9 || (share > 0.55 && start(offset + best * beat) && !start(offset)))) offset = mod(offset + best * beat, bar);
  // The first bar: when music is already playing before the first bar line, that is bar one, even if the file cuts its first moment off.
  const cut = offset / bar; if (!fixed && cut > 0.45 && all(0, offset) > all(offset, offset + bar) * 0.4) {
    const land = [0, 0, 0, 0]; for (const [s, i] of top) { const b = Math.round((a.offset + i * beat - offset) / bar); land[mod(b, 4)] += s; }
    if (cut > 0.85 || land[3] >= Math.max(...land)) offset -= bar;
  }
  // Breakdowns: four strong bars, then at least four with hardly any low end.
  const n = Math.floor((a.end - offset) / bar), low = [...Array(Math.max(0, n)).keys()].map((b) => level(0, offset + b * bar, offset + (b + 1) * bar)), ref = [...low].sort((x, y) => x - y)[Math.floor(low.length * 0.8)] || 1, mean = (b, k) => { let s = 0; for (let i = b; i < b + k; i++) s += low[i]; return s / k; };
  const breaks = []; for (let b = 4; b + 4 <= n; b++) if (mean(b - 4, 4) > ref * 0.35 && low[b - 2] > ref * 0.35 && mean(b, 4) < mean(b - 4, 4) * 0.4 && low[b] < mean(b - 4, 4) * 0.5 && (!breaks.length || b - breaks[breaks.length - 1] > 7)) breaks.push(b);
  // Buildups: the last bars of a breakdown, up to eight, before the low end comes back.
  const builds = [], rise = (b, r) => { const p = Math.round(r / 4) * 4; if (Math.abs(p - r) <= 1) r = p; if (!builds.some((x) => Math.abs(x[1] - r) < 4)) builds.push([Math.max(b, r - 8), r]); };
  for (const b of breaks) { let r = b + 4; while (r + 2 <= n && !(low[r] > ref * 0.45 && mean(r, 2) > ref * 0.5)) r++; if (r + 2 > n) continue; rise(b, r); }
  for (let r = 24; r + 4 <= n; r += 4) if (low[r - 1] < low[r] * 0.45 && mean(r, 4) > ref * 0.7 && mean(r - 8, 8) < mean(r, 4) * 0.7) rise(r - 8, r); // or a thinner stretch, a last bar with the bass pulled out, and a drop
  builds.sort((x, y) => x[0] - y[0]);
  const top3 = [...low].sort((x, y) => x - y)[Math.floor(n * 0.75)] || 1, feel = rate < 100 ? null : feelOf(level, low.flatMap((v, b) => (v >= top3 * 0.8 ? [offset + b * bar] : [])), bar);
  // Which bar of four the changes come on. The first one, unless they clearly say otherwise.
  const four = [0, 0, 0, 0]; for (const [s, i] of top) four[mod(Math.round((a.offset + i * beat - offset) / bar), 4)] += s; const turn = four.indexOf(Math.max(...four)), phrase = turn && four[turn] > four[0] * 1.4 ? turn : 0;
  return { offset, phrase, breaks: breaks.map((b) => offset + b * bar), builds: builds.map((x) => x.map((b) => offset + b * bar)), feel, share, best };
}
