// Mashups: one song's vocals over the other's instrumental. Finds where songs are sung and lines up the best stretch of each.
import { clamp, mod, keyDistance, transpose } from './music.js';
import { sectionsOf } from './structure.js';
import { notesOf, harmony } from './harmony.js';
import { buildBars } from './settle.js';
import { leaving, lastBar, inDrop } from './leave.js';

export const STEP = 0.25, LEAD = 1, HAND = 4; // seconds per map entry; bars before the vocal enters; bars to hand over afterwards
export const MAX_STRETCH = 0.08, MAX_SHIFT = 2; // beyond these, a voice stops sounding like a person

/** Loudness of the vocals, instruments and beats, and of the kick and bass on their own (k, b), every quarter second, 0-255. `parts` are 16-bit: vocals L, R, drums L, R. */
export function mapParts(L, R, parts, sr) {
  const n = Math.ceil(L.length / sr / STEP), w = sr * STEP, out = { v: new Uint8Array(n), m: new Uint8Array(n), d: new Uint8Array(n), k: new Uint8Array(n), b: new Uint8Array(n) }, k = 1 / 32768, low = 1 - Math.exp((-2 * Math.PI * 110 * 5) / sr);
  let k1 = 0, k2 = 0, b1 = 0, b2 = 0;
  const put = (s, c) => clamp(Math.round(Math.sqrt(s / c) * 640), 0, 255);
  for (let i = 0; i < n; i++) {
    let v = 0, m = 0, d = 0, kk = 0, bb = 0, c = 0;
    for (let j = Math.floor(i * w), z = Math.min(L.length, Math.floor((i + 1) * w)); j < z; j += 5, c++) {
      const a = (parts[0][j] + parts[1][j]) * k * 0.5, b = (parts[2][j] + parts[3][j]) * k * 0.5, x = (L[j] + R[j]) * 0.5 - a - b;
      v += a * a; d += b * b; m += x * x;
      k1 += low * (b - k1); k2 += low * (k1 - k2); b1 += low * (x - b1); b2 += low * (b1 - b2); kk += k2 * k2; bb += b2 * b2;
    }
    if (c) { out.v[i] = put(v, c); out.m[i] = put(m, c); out.d[i] = put(d, c); out.k[i] = put(kk, c); out.b[i] = put(bb, c); }
  }
  return out;
}

const top = (x, q) => { const s = [...x].sort((a, b) => a - b); return s[Math.floor(s.length * q)] || 0; };
/** Per bar of the track's grid: how much of it is sung, and how full the music behind it is (both 0-1). */
const known = new WeakMap();
export function barsOf(track) {
  const { map, a: g } = track, sig = [g.bpm, g.offset, g.end].join(), old = known.get(map); if (old?.sig === sig) return old.out;
  const bar = 240 / g.bpm, n = Math.max(0, Math.floor((g.end - g.offset) / bar + 0.01));
  const band = [...map.m].map((x, i) => Math.hypot(x, map.d[i])), loud = top(band, 0.9) || 1, voice = top(map.v, 0.9);
  // Splitting leaves faint traces of other sounds in the vocals. Only count what stands up to the music and to the singer's own level.
  const floor = Math.max(6, voice * 0.3, loud * 0.12), beats = top(map.d, 0.9) || 1;
  const span = (t0, t1, f) => { let s = 0, c = 0; for (let i = Math.max(0, Math.round(t0 / STEP)); i < Math.max(Math.round(t1 / STEP), Math.round(t0 / STEP) + 1) && i < map.v.length; i++, c++) s += f(i); return c ? s / c : 0; };
  const sungAt = (t0, t1) => span(t0, t1, (i) => +(map.v[i] > floor)), rows = [...Array(n).keys()].map((b) => g.offset + b * bar);
  const out = { n, bar, sung: rows.map((t) => sungAt(t, t + bar)), full: rows.map((t) => span(t, t + bar, (i) => 0.5 * Math.min(1, band[i] / loud) + 0.5 * Math.min(1, map.d[i] / beats))), sungAt, voice };
  known.set(map, { sig, out }); return out;
}

const mean = (x, a, n) => { let s = 0; for (let i = a; i < a + n; i++) s += x[i] ?? 0; return s / n; };
/** Smallest shift that brings the keys together, or null if none within reach does. */
export function reach(key, target, max = MAX_SHIFT) {
  for (let s = 0; s <= max; s++) for (const v of s ? [s, -s] : [0]) if (keyDistance(transpose(key, v), target) <= 1) return v;
  return null;
}
export const stretch = (from, to, tempo = 1) => (from.a.bpm * tempo) / to.a.bpm;

const bare = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
/** Beats before `t` at which the line sung there begins (0 = on the bar, negative = after it), or null when `t` falls in the middle of a line. */
export function lineStart(track, t) {
  const w = track.words || [], beat = 60 / track.a.bpm; let hit = null;
  for (let i = 0; i < w.length; i++) {
    const x = (t - w[i][0]) / beat; if (x > 3.2) continue; if (x < -4) break;
    const gap = i ? w[i][0] - w[i - 1][0] : 9, line = gap > 0.9 || (i && /[.?!,]$/.test(w[i - 1][1]) && gap > 0.35) || (gap > 0.35 && /^\p{Lu}/u.test(w[i][1]) && !/^I\b/.test(w[i][1]));
    if (line && (hit === null || Math.abs(x - 0.3) < Math.abs(hit - 0.3))) hit = x;
  }
  return hit;
}
/** How good a stretch of singing is to lift out of its song: { q: 0-1, faults: [what is wrong with it] }. */
export function lineOf(track, bar, len) {
  const B = barsOf(track), t = track.a.offset + bar * B.bar, end = t + len * B.bar, faults = []; let q = 1, hole = 0, run = 0;
  for (let i = bar; i < bar + len; i++) { run = B.sung[i] < 0.3 ? run + 1 : 0; hole = Math.max(hole, run); }
  if (hole >= 2 || (hole && len <= 8)) { q *= hole >= 3 ? 0.45 : 0.7; faults.push(`${hole} bar${hole > 1 ? 's' : ''} without singing`); }
  if (track.words?.length) {
    const said = track.words.filter(([x]) => x > t - 0.5 && x < end).map(([, s]) => bare(s)).filter(Boolean), kinds = new Set(said).size;
    if (said.length < 3) { q *= 0.3; faults.push('No clear words'); }
    else {
      if (lineStart(track, t) === null) { q *= 0.55; faults.push('Comes in mid-line'); }
      if (kinds < 5) { q *= 0.5; faults.push('Repeats the same few words'); } else if (kinds / said.length < 0.3) { q *= 0.8; faults.push('Repeats itself a lot'); }
    }
  }
  return { q, faults };
}
/** Loudness in dB of the singing (only while it sings) or of the music, as a deck plays it before any knob is touched. */
const auto = (t) => clamp(-13 - (t.a.loudness ?? -13), -9.1, 6.8);
function level(track, bar, len, sing) {
  const { map, a: g } = track, w = 240 / g.bpm, loud = barsOf(track).voice * 0.3; let s = 0, c = 0;
  for (let i = Math.max(0, Math.round((g.offset + bar * w) / STEP)), z = Math.min(map.v.length, Math.round((g.offset + (bar + len) * w) / STEP)); i < z; i++) {
    const x = sing ? map.v[i] ** 2 : map.m[i] ** 2 + map.d[i] ** 2; if (sing && map.v[i] < loud) continue; s += x; c++;
  }
  return c ? 10 * Math.log10(s / c + 1e-6) + auto(track) : -60;
}
export const UNDER = 3; // dB the voice sits below the music: up front, but not on top of it
/** Turn the voice up, and if that is not enough the music down, so the singer is heard. In dB; `short` is what is still missing. */
export function balance(voice, i, music, j, len) {
  const need = level(music, j, len, false) - UNDER - level(voice, i, len, true), up = clamp(need, -4, 8), down = clamp(need - up, 0, 3);
  return { voice: up, music: -down, short: Math.max(0, need - up - down) };
}

/** Can these two go together at all? Returns the reason if not. */
export function fits(from, to, { tempo = 1, key = from.a.key, matchKey = true } = {}) {
  if (Math.abs(stretch(from, to, tempo) - 1) > MAX_STRETCH) return 'the tempos are too far apart';
  if (!(from.map?.tv && to.map?.tv) && reach(to.a.key, key, matchKey ? MAX_SHIFT : 0) === null) return 'the keys clash';
  return '';
}

/**
 * Line up a mashup, or say why there isn't one: { why }.
 * over: 'to' = the new song sings over the old one; 'from' = the old song keeps singing over the new one.
 * `start` (old track) and `inPos` (new track) are where the new deck starts, silent, LEAD bars before the change.
 */
export function planMashup({ from, to, now, tempo, key, bars = 16, maxPlay = 0, startedAt = 0, asap = false, matchKey = true }) {
  const why = fits(from, to, { tempo, key, matchKey });
  if (why) return { why };
  if (!from.map || !to.map) return { why: 'the songs are still being split' };
  const A = barsOf(from), B = barsOf(to), g = from.a, h = to.a, barA = (t) => (t - g.offset) / A.bar, barB = (t) => (t - h.offset) / B.bar;
  const soonest = Math.ceil(barA(now) + 0.25) + LEAD, SA = sectionsOf(from), SB = sectionsOf(to);
  const within = (secs, b) => secs?.find((s) => b >= s.bar && b < s.bar + s.bars), onPhrase = (b, t, secs) => { const s = within(secs, b); return mod(b - (s ? s.bar : t.phrase % 4), 4) === 0; };
  // A chorus, or singing that leads into its own drop, over a drop or groove is what makes a mashup.
  const singing = (secs, b, len, lands) => { const s = within(secs, b); if (!s) return 0; return (s.bar === b ? 0.15 : 0) + ({ Chorus: 0.4, Verse: 0.1, Vocal: 0.15, Build: 0.15 }[s.name] ?? 0) + (lands && secs.some((x) => x.name === 'Drop' && x.bar === b + len) ? 0.5 : 0); };
  const backing = (secs, b, len) => { const s = within(secs, b); if (!s) return 0; return (s.bar === b ? 0.2 : 0) + ({ Drop: 0.3, Groove: 0.2, Outro: -0.2 }[s.name] ?? 0) - (s.bar + s.bars < b + len ? 0.2 : 0); };
  const NA = notesOf(from), NB = notesOf(to), moved = mod(key.pc - g.key.pc + 6, 12) - 6; // how far the old song's key has been moved
  let best = null, clash = false;
  for (const len of [32, 16, 8, 4].filter((l) => l <= bars && l >= Math.min(8, bars))) {
    let want = asap ? soonest : from.mixOut != null ? Math.round(barA(from.mixOut)) : Math.round(barA(g.outro)) - len;
    const off = !asap && from.mixOut == null && leaving(from); if (off) want = off.at;
    if (!asap && maxPlay) want = Math.min(want, Math.round(barA(startedAt + maxPlay * tempo)));
    want = Math.max(want, soonest);
    const spots = (n, ok) => [...Array(Math.max(0, n)).keys()].filter(ok);
    const as = from.mixOut != null && !asap ? [want] : spots(Math.min(A.n, lastBar(from)) - len - HAND + 1, (b) => b >= soonest && b <= (off ? Math.min(want + 8, off.to) : want + 8) && b >= want - (asap ? 0 : 32) && onPhrase(b, g, SA));
    const bs = to.mixIn != null ? [Math.max(LEAD, Math.round(barB(to.mixIn)))] : spots(B.n - len - HAND - 7, (b) => b >= LEAD && onPhrase(b, h, SB));
    const sings = (X, b) => { const s = mean(X.sung, b, len); return s < 0.5 || mean(X.sung, b, 2) < 0.4 ? -9 : s; }, backs = (X, b) => { const f = mean(X.full, b, len); return f < 0.35 ? -9 : f; };
    const pick = (list, score) => list.map((b) => ({ b, s: score(b) })).filter((x) => x.s > -5).sort((x, y) => y.s - x.s).slice(0, NA && NB ? 6 : 1);
    const late = (b) => Math.abs(b - want) * (asap ? 0.03 : 0.008), // worth leaving a song a little early for good singing
      deep = (b) => (b / B.n) * 0.5;
    for (const over of ['to', 'from']) {
      const a = pick(as, (b) => (over === 'to' ? backs(A, b) + backing(SA, b, len) + 0.25 * (1 - (A.sung[b - 1] ?? 0)) : sings(A, b) + singing(SA, b, len) + 0.25 * (1 - (A.sung[b + len] ?? 0))) - late(b));
      const c = pick(bs, (b) => (over === 'to' ? sings(B, b) + singing(SB, b, len, true) + 0.8 * (lineOf(to, b, len).q - 0.7) + 0.25 * (1 - (B.sung[b - 1] ?? 0)) : backs(B, b) + backing(SB, b, len) + 0.25 * (1 - (B.sung[b + len - 1] ?? 0))) - deep(b));
      for (const x of a) for (const y of c) {
        if (over === 'to' ? inDrop(from, x.b, len) || (inDrop(from, x.b - 1) && early(to, y.b) > 0) : inDrop(to, y.b, len)) continue; // never a voice over a drop
        // With the notes known, listen to how the voice sits on the chords, in every key within reach.
        const [vn, vb, mn, mb] = over === 'to' ? [NB, y.b, NA, x.b] : [NA, x.b, NB, y.b];
        let fit = null; if (vn && mn) for (const s of matchKey ? [0, 1, -1, 2, -2] : [0]) { const h = harmony(vn, vb, mn, mb, len, over === 'to' ? s - moved : moved - s); if (h !== null && (!fit || h - 0.03 * Math.abs(s) > fit.h)) fit = { h: h - 0.03 * Math.abs(s), s }; }
        if (fit && fit.h < 0.35) { clash = true; continue; }
        if (over === 'to' && !buildsAgree(from, x.b + len, to, y.b + len, HAND)) continue; // never a buildup under anything but another one
        const s = x.s + y.s + 0.15 * Math.log2(len) + (over === 'to' ? 0.15 : 0) + (fit ? 1.5 * (fit.h - 0.5) : 0);
        if (!best || s > best.s) best = { s, over, len, a: x.b, b: y.b, shift: fit?.s };
      }
    }
  }
  if (!best) return { why: clash ? 'the voice clashes with the chords' : 'no stretch of singing fits here' };
  const shift = best.shift ?? reach(h.key, key, matchKey ? MAX_SHIFT : 0) ?? 0;
  return { ...recipe(from, to, { over: best.over, bars: best.len, a: best.a, b: best.b, shift, tempo, key, parts: [within(SA, best.a)?.name, within(SB, best.b)?.name] }), score: best.s };
}

/** How many bars before bar `b` the singer already starts the line (0 to 0.7), from what is heard; 0 if it runs on from the line before. */
/** Is the voice heard at this moment? */
const heard = (track, t) => { const i = Math.round(t / STEP), v = track.map.v; return Math.max(v[i] || 0, v[i + 1] || 0) > barsOf(track).voice * 0.24; };
/** The first moment from `t0` (up to `t1`) where the voice can be let in without cutting into a word or a line. Null if there is none. */
export function wayIn(track, t0, t1) {
  if (!heard(track, t0 - STEP) || !heard(track, t0)) return t0; // nobody is singing yet
  let any = null;
  for (let t = t0; t < t1; t += STEP) {
    if (heard(track, t)) continue;
    let e = t; while (e < t1 + 1 && !heard(track, e)) e += STEP;
    const next = track.words?.find(([x]) => x > e - 0.5), line = !track.words?.length ? e - t > 0.35 : !next || next[0] - e > 1 || Math.abs(lineStart(track, e + 0.1) ?? 9) < 1.2;
    if (line || e - t > 0.9) return t; any ??= t; t = e;
  }
  if (any !== null) return any;
  // Never a pause: come in on the word that most sounds like a new line.
  const w = track.words || []; let best = null, top = 0; for (let i = 1; i < w.length; i++) { const [x, s] = w[i]; if (x < t0 || x > t1) continue; const q = Math.min(2, x - w[i - 1][0]) + (/^\p{Lu}/u.test(s) && !/^I\b/.test(s) ? 0.5 : 0) + (/[.?!,]$/.test(w[i - 1][1]) ? 0.4 : 0); if (q > top) { top = q; best = x - 0.08; } }
  return best;
}
/** The last moment up to `t1` (from `t0`) where the voice can be taken out between words, or null. */
export function wayOut(track, t0, t1) { if (!heard(track, t1)) return t1; for (let t = t1; t > t0; t -= STEP) if (!heard(track, t)) return t; return null; }
export function early(track, b) {
  const { map, a: g } = track, X = barsOf(track), w = X.bar / 8, t = g.offset + b * X.bar, on = (i) => { let m = 0; for (let k = Math.round((t - i * w) / STEP), z = Math.round((t - (i - 1) * w) / STEP); k < z; k++) m = Math.max(m, map.v[k] || 0); return m > X.voice * 0.24; };
  const peak = (i) => { let m = 0; for (let k = Math.round((t - i * w) / STEP), z = Math.round((t - (i - 1) * w) / STEP); k < z; k++) m = Math.max(m, map.v[k] || 0); return m; };
  let n = 0; while (n < 6 && on(n + 1)) n++;
  if (n && n < 6) for (let i = n - 1, top = peak(n); i >= 0; i--) { if (peak(i) < top * 0.6) return 0; top = Math.max(top, peak(i)); } // it dies away: the last word of the line before, not the start of this one
  return n > 5 || !n ? 0 : (n + 0.5) / 8; // a touch early, so its first sound is whole
}
/** Which bars of a song are a buildup. From its sections when it has been split, else from its waveform. */
const rising = new WeakMap();
export function buildsOf(track) {
  const secs = sectionsOf(track), src = secs || track.a.builds || track.a, old = rising.get(src); if (old) return old;
  const out = new Set(); for (const [a, z] of secs ? secs.filter((s) => s.build).map((s) => [s.bar, s.bar + s.bars]) : buildBars(track.a)) for (let b = a; b < z; b++) out.add(b);
  rising.set(src, out); return out;
}
/** The user's rule: a buildup is only ever mixed with another buildup. True when that holds for `n` bars, old song from bar `a`, new song from bar `b`. A voice on its own doesn't count. */
export function buildsAgree(from, a, to, b, n) { const A = buildsOf(from), B = buildsOf(to); for (let i = 0; i < n; i++) if (A.has(a + i) !== B.has(b + i)) return false; return true; }
export const VERSE = { voice: 8, out: 8, rest: 4 }; // bars of voice alone the second time, then bars to clear the old song; bars of the old drop before its own singer is back
/**
 * Verse mashup, copied from the user's own set (Under Control over Bring The House Down). The new song's verse is sung over the old song's groove and
 * break, and ends exactly where the old song's drop lands. The old song plays its drop alone. At its last 16 bars the new song's next verse comes
 * back, voice first, then the full song takes over. Needs both songs' sections and the new song's words; null if they have no such places.
 */
export function planVerse({ from, to, now, tempo = 1, key = from.a.key, matchKey = true, all = null }) { // `all`: a list to fill with every way it could go, not only the first
  const SA = sectionsOf(from), SB = sectionsOf(to); if (!SA || !SB || !to.words?.length) return null;
  const A = barsOf(from), B = barsOf(to), shift = reach(to.a.key, key, matchKey ? MAX_SHIFT : 0); if (shift === null) return null;
  const soonest = Math.ceil((now - from.a.offset) / A.bar + 0.25) + LEAD, at = (b) => to.a.offset + b * B.bar, clean = (b) => { const x = lineStart(to, at(b)); return x !== null && x <= 1; };
  const sings = (b, n) => mean(B.sung, b, n) >= 0.5, runs = [];
  for (const s of SB) { const r = runs[runs.length - 1]; if (s.sung < 0.5) continue; if (r && r.end === s.bar) r.end += s.bars; else runs.push({ bar: s.bar, end: s.bar + s.bars }); }
  const most = leaving(from)?.to ?? Infinity, least = leaving(from)?.from ?? 0, drops = SA.filter((s) => s.name === 'Drop').map((s) => s.bar).reverse(); // the last one that works
  const free = (b, n, w, c) => !inDrop(from, b, n) && !(inDrop(from, b - 1) && early(w, c) > 0); // never a voice over a drop, not even its first word
  for (const len of [24, 16]) for (const d of drops) {
    const a = d - len, end = Math.min(A.n, lastBar(from)) - VERSE.voice - VERSE.out, lasts = [];
    if (least) { for (let x = Math.max(least, d + 8); x <= Math.min(most, end); x += 4) if (!inDrop(from, x, VERSE.voice + VERSE.out)) lasts.push(x); } // as soon as the drop is over, 64 to 96 beats in
    else { const x = Math.floor((end - d) / 8) * 8 + d; if (x >= d + 8 && !inDrop(from, x, VERSE.voice + VERSE.out)) lasts.push(x); } // the last 16 whole bars, on the drop's own phrasing
    if (a < soonest || a > most || !lasts.length || inDrop(from, a, len) || !SA.some((s) => s.bar === a) || SA.some((s) => s.name === 'Drop' && s.bar < d && s.bar + s.bars > a)) continue;
    for (const r of runs) {
     for (let b = r.end - len; b >= Math.max(LEAD, r.bar) && (all || b === r.end - len); b -= 4) {
      if (!clean(b) || !sings(b, len) || !free(a, len, to, b) || (b + len < r.end && !clean(b + len))) continue; // whole lines only
      let c = null, last = 0; for (last of lasts) { for (let x = (all ? b + len : r.end) + 4; x + VERSE.voice + VERSE.out + 8 <= B.n; x += 4) if (clean(x) && sings(x, VERSE.voice) && free(last, VERSE.voice, to, x) && B.sung[x - 1] < 0.5 && buildsAgree(from, last + 2, to, x + 2, VERSE.voice + VERSE.out - 3)) { c = x; break; } if (c !== null) break; }
      if (c === null) continue;
      const p = recipe(from, to, { over: 'to', bars: len, a, b, shift, tempo, key, parts: ['Break', 'Verse'] }), back = last - a;
      const plan = { ...p, pickup: 0, verse: { drop: len, back, full: back + VERSE.voice, end: back + VERSE.voice + VERSE.out, lead: early(to, b), lead2: early(to, c) }, jump: { at: LEAD + len + 2, bars: c - (b + back) } };
      if (!all) return plan; all.push(plan);
     }
    }
  }
  return null;
}

/**
 * Vocal-first entry, copied from the user's own set (Flower x Laktos x Calling into Never Stoppin'). Where the old song's drop ends, the new song's verse
 * comes in with its voice at full volume; its music grows in under it while the old song sinks away, gone a bar before the new song's drop lands alone.
 * Takes the last such place in the old song, or the first one after `after` (seconds). Null if the songs have no such places.
 */
export function planEntry({ from, to, now, tempo = 1, key = from.a.key, matchKey = true, after = null }) {
  const SA = sectionsOf(from), SB = sectionsOf(to); if (!SA || !SB || !to.words?.length || !stretch(from, to, tempo) || Math.abs(stretch(from, to, tempo) - 1) > MAX_STRETCH) return null;
  const A = barsOf(from), B = barsOf(to), shift = reach(to.a.key, key, matchKey ? MAX_SHIFT : 0); if (shift === null) return null;
  const barA = (t) => (t - from.a.offset) / A.bar, soonest = Math.ceil(barA(now) + 0.25) + LEAD;
  let best = null;
  for (const d of SB) for (const len of [16, 24, 8]) {
    const b = d.bar - len; if (best || d.name !== 'Drop' || b < LEAD) continue;
    const x = lineStart(to, to.a.offset + b * B.bar); if (x === null || x > 1 || mean(B.sung, b, Math.min(8, len)) < 0.5) continue;
    if (SB.some((s) => s.name === 'Drop' && s.bar < d.bar && s.bar + s.bars > b)) continue; // the verse must lead up to it
    const rise = [...Array(len).keys()].filter((i) => buildsOf(to).has(b + i)).length; if (rise > len - 4) continue; // room for the voice before its own buildup starts
    best = { b, len, rise };
  }
  if (!best) return null;
  const most = leaving(from)?.to ?? Infinity, least = leaving(from)?.from ?? 0, over = SA.filter((s, i) => s.name === 'Drop' && SA[i + 1]).map((s) => s.bar + s.bars), more = least ? [0, 4, 8].map((x) => least + x).filter((x) => over.some((e) => e < x)) : [];
  const ends = [...new Set([...over, ...more])].filter((a) => a >= soonest && a >= least && a <= most && a + best.len <= Math.min(A.n, lastBar(from)) && !inDrop(from, a, best.len) && !(inDrop(from, a - 1) && early(to, best.b) > 0)).sort((x, y) => (least ? y - x : x - y)); // where the drop is over: never a voice over it
  const a = after === null ? ends.pop() : ends.find((e) => e >= barA(after) - 1); if (a === undefined) return null;
  const alone = best.rise && !buildsAgree(from, a + best.len - best.rise, to, best.b + best.len - best.rise, best.rise - 1) ? best.rise : 0; // the new song builds up by itself, unless the old one is building too
  return { ...recipe(from, to, { over: 'to', bars: best.len, a, b: best.b, shift, tempo, key, parts: ['Break', 'Verse'] }), pickup: 0, entry: best.len, rise: alone, lead: early(to, best.b) };
}

/** The full plan for `bars` bars, old song from bar `a`, new song from bar `b`. */
export function recipe(from, to, { over, bars, a, b, shift, tempo = 1, key = from.a.key, parts }) {
  const A = barsOf(from), B = barsOf(to), g = from.a, h = to.a;
  // Singers often start just before the bar. Let those words in too, unless they belong to the line before.
  const singer = over === 'to' ? { X: B, t: h.offset + b * B.bar } : null, beat = B.bar / 4;
  let pickup = 0;
  if (singer) { while (pickup < 4 && singer.X.sungAt(singer.t - (pickup + 1) * beat, singer.t - pickup * beat) > 0.5) pickup++; if (pickup > 3) pickup = 0; }
  if (singer && to.words?.length) { // the words say exactly where the line starts
    const x = lineStart(to, singer.t); pickup = x > 0.2 ? Math.min(3, Math.ceil(x)) : 0;
  }
  const mix = !from.map || !to.map ? null : over === 'to' ? balance(to, b, from, a, bars) : balance(from, a, to, b, bars);
  return { type: 'mashup', over, bars, pickup, mix: mix && { voice: mix.voice / 12, music: mix.music / 12 }, start: g.offset + (a - LEAD) * A.bar, inPos: h.offset + (b - LEAD) * B.bar, tempo: stretch(from, to, tempo), shift, clash: keyDistance(transpose(h.key, shift), key), parts };
}

const ramp = (p, a, b) => clamp((p - a) / (b - a), 0, 1), ease = (x) => x * x * (3 - 2 * x);
/** What the crossfader takes off a side (0 = none), as a trim that puts it back. The user kept the groove at full level under the voice. */
const lost = (g) => -20 * Math.log10(Math.min(1, 1.12 * g)) / 12;
/** The same as mashupAt, for a verse mashup. */
function verseAt({ verse: V, mix }, x) {
  const { voice = 0 } = mix || {}, y = x - LEAD, beat = 0.25, sing = (t) => ramp(y, t - beat / 2, t), level = y > V.drop + 1 ? Math.max(0, voice) : voice; // full volume from its first word; the second time, already as loud as in the full song
  const { lead = 0, lead2 = 0 } = V, first = sing(-lead) * (1 - ramp(y, V.drop - beat / 2, V.drop)), again = sing(V.back - lead2), hush = Math.max(again, sing(-lead) * (1 - ramp(y, V.drop + VERSE.rest - beat / 2, V.drop + VERSE.rest))), away = ramp(y, V.full, V.end), guest = Math.max(first, again), cross = 0.5 * ease(ramp(x, 0, LEAD - lead - 0.125)) + 0.5 * ease(away), turn = (cross * Math.PI) / 2, half = Math.PI / 4;
  // Cutting the lows takes about 4 dB off the voice too, so the trim gives it back.
  // The rest of the new song grows in under its voice: instruments first, then beats, and last the bass, which changes hands over two bars.
  const inst = ease(ramp(y, V.full - 6, V.full + 1)), beats = ease(ramp(y, V.full - 4, V.full + 1)), bass = ease(ramp(y, V.full - 1, V.full + 1)), low = bass - ease(ramp(y, V.full - 6, V.full - 3));
  return {
    from: { vocals: 1 - hush, inst: 1, beats: 1, lo: -bass, trim: lost(Math.cos(Math.min(turn, half))), filter: 0.6 * ease(away), reverb: y > V.drop - 4 && y < V.drop },
    to: { vocals: guest, inst, beats, lo: low, trim: level * (1 - inst) - 0.3 * low + lost(Math.sin(Math.max(turn, half))) },
    cross,
  };
}
const SINK = [[0, 0.5], [7, 0.5], [9, 0.74], [14, 0.8], [15, 1]]; // of 16 bars, where the crossfader is: the old song holds, drops back 5 dB at half-way, then goes in the last bar but one
/** The same as mashupAt, for a vocal-first entry. */
function entryAt({ entry: L, lead = 0, rise = 0 }, x) {
  const gone = rise ? ((L - rise) * 16) / L : 15, S = rise ? [[0, 0.5], [gone - Math.min(4, gone - 1), 0.5], [gone, 1]] : SINK; // a new song that builds up does so alone: the old one is out by then
  const y = x - LEAD, z = clamp((y * 16) / L, 0, 16), i = Math.max(1, S.findIndex(([b]) => z <= b)), [b0, x0] = S[i - 1], [b1, x1] = S[i] || [16, 1], half = Math.PI / 4;
  const cross = y <= 0 ? 0.5 * ease(ramp(x, 0, lead ? LEAD - lead - 0.125 : LEAD)) : z >= gone ? 1 : x0 + (x1 - x0) * ease((z - b0) / (b1 - b0)), turn = (cross * Math.PI) / 2;
  const sing = ramp(y, -lead - 0.125, -lead), music = ramp(z, 0, 4) ** 0.6, bass = ease(ramp(z, 3, 5)), low = (bass - 1) * ramp(y, -1, 0);
  return {
    from: { vocals: 1 - sing, inst: 1, beats: 1, lo: -bass, trim: lost(Math.cos(Math.min(turn, half))), filter: 0.6 * ease(ramp(z, rise ? gone - 5 : 8, gone)) },
    to: { vocals: sing, inst: music, beats: music, lo: low, trim: -0.3 * low + lost(Math.sin(Math.max(turn, half))) }, // the trim gives the voice back what the low cut takes
    cross,
  };
}
/** Every control at `x` bars after the new deck started: { from: {...}, to: {...}, cross } with cross 0 (old) to 1 (new). */
export function mashupAt(plan, x) {
  if (plan.verse) return verseAt(plan, x);
  if (plan.entry) return entryAt(plan, x);
  const { voice = 0, music = 0 } = plan.mix || {}, T0 = LEAD, T1 = LEAD + plan.bars, end = T1 + HAND, b = 0.25, up = (t, w = b / 2) => ramp(x, t - w, t);
  const hand = up(T1), fade = ease(ramp(x, T1, end));
  if (plan.over === 'to') {
    const enter = T0 - plan.pickup * b, sing = up(enter, b), clear = ramp(x, enter - 0.5, enter); // the old singer is out of the way first
    return { from: { vocals: 1 - clear, inst: 1, beats: 1, mid: -0.15 * sing * (1 - hand), lo: -hand, hi: -0.5 * fade, trim: music * sing * (1 - hand) }, to: { trim: voice * (1 - hand), vocals: sing, inst: hand, beats: hand, lo: -0.4 * (1 - hand) }, cross: 0.5 * ease(ramp(x, 0, enter)) + 0.5 * fade };
  }
  const swap = up(T0), done = ramp(x, T1 - b, T1);
  return { from: { vocals: 1 - done, inst: 1 - swap, beats: 1 - swap, lo: -0.4 * swap, trim: voice * swap }, to: { trim: music * swap * (1 - hand), vocals: hand, inst: swap, beats: swap, mid: -0.15 * swap * (1 - hand), lo: 0 }, cross: 0.5 * ease(ramp(x, 0, T0)) + 0.5 * ease(ramp(x, T1, T1 + 1)) };
}
export const lengthOf = (plan) => plan.verse ? LEAD + plan.verse.end : plan.entry ? LEAD + plan.entry : LEAD + plan.bars + (plan.over === 'to' ? HAND : 1);
