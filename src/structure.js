// How a song is built: intro, verses, choruses, builds, drops, breaks and outro, and where the singing starts.
// Works from what the split parts do bar by bar (kick, bass, music, voice) and from the words, when they are known.
import { clamp } from './music.js';
import { STEP, barsOf } from './mashup.js';
import { breakBars, buildBars } from './settle.js';
import { dropsOf } from './leave.js';

const top = (x, q) => { const s = [...x].sort((a, b) => a - b); return s[Math.floor(s.length * q)] || 0; };
const mean = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += x[i] || 0; return b > a ? s / (b - a) : 0; };
const plain = (w) => w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
export const COLOR = { Intro: '#7d8794', Verse: '#4aa3c7', Vocal: '#4aa3c7', Chorus: '#e0b43c', Build: '#e07f3c', Drop: '#e5484d', Break: '#8a6fd1', Groove: '#5b9f63', Outro: '#7d8794' };

/** For each bar, how much of what is sung there is sung again later or earlier in the song (0-1). A line repeated within a verse does not count. */
export function repeats(words, offset, bar, n) {
  const w = (words || []).map(([t, s]) => ({ b: (t - offset) / bar, s: plain(s) })).filter((x) => x.s), at = new Map(), out = new Array(n).fill(0), all = new Array(n).fill(0);
  const gram = (i) => (i >= 0 && i + 2 < w.length && w[i + 2].b - w[i].b < 4 ? w[i].s + ' ' + w[i + 1].s + ' ' + w[i + 2].s : null);
  w.forEach((x, i) => { const g = gram(i); if (g) at.set(g, [...(at.get(g) || []), x.b]); });
  w.forEach((x, i) => {
    const b = Math.floor(x.b); if (b < 0 || b >= n) return;
    all[b]++; if ([i, i - 1, i - 2].some((j) => { const g = gram(j); return g && at.get(g).some((y) => Math.abs(y - w[j].b) >= 12); })) out[b]++;
  });
  return { rep: out.map((_, b) => { const a = Math.max(0, b - 1), z = Math.min(n, b + 2), c = mean(all, a, z); return c ? mean(out, a, z) / c : 0; }), w };
}

/** Split bars into stretches that sound the same throughout. Dance music changes every 8 bars, so other lengths need stronger evidence. */
function cut(rows, weights) {
  const n = rows.length, k = weights.length, S = rows.reduce((s, r) => { const l = s[s.length - 1]; s.push(l.map((v, i) => v + (i < k ? r[i] : r[i - k] ** 2))); return s; }, [new Array(2 * k).fill(0)]);
  const cost = (a, b) => { let c = 0; for (let i = 0; i < k; i++) { const m = S[b][i] - S[a][i]; c += weights[i] * (S[b][k + i] - S[a][k + i] - (m * m) / (b - a)); } return c; };
  const best = [0], back = [0];
  for (let b = 1; b <= n; b++) {
    best[b] = Infinity;
    for (let a = 0; a < b; a++) {
      const l = b - a, edge = a === 0 || b === n, odd = l % 8 === 0 ? 0 : l % 4 === 0 ? 0.5 : l % 2 === 0 ? 1.3 : 1.8;
      const c = best[a] + cost(a, b) + 0.8 + (edge ? odd * 0.5 : odd) + (l < 4 ? 1.5 : 0);
      if (c < best[b]) { best[b] = c; back[b] = a; }
    }
  }
  const cuts = [n]; while (cuts[0] > 0) cuts.unshift(back[cuts[0]]);
  return cuts;
}

const memo = new WeakMap();
/** Sections of a split track: [{ name, bar, bars, at, end, vocal }], times in seconds. `vocal` is when singing starts in it, or null. */
export function sectionsOf(track) {
  const { map, words, a: g } = track;
  if (!map?.k || !g) return null;
  const sig = [g.bpm, g.offset, g.end, words?.length].join(), old = memo.get(map);
  if (old?.sig === sig) return old.out;
  const { n, bar, sung } = barsOf(track), t = (b) => g.offset + b * bar, { rep, w } = repeats(words, g.offset, bar, n);
  const lane = (x) => [...Array(n).keys()].map((b) => mean(x, Math.round(t(b) / STEP), Math.round(t(b + 1) / STEP)));
  const raw = Object.fromEntries(['m', 'd', 'k', 'b'].map((k) => [k, lane(map[k])])), loud = Math.max(top(raw.m, 0.95), top(raw.d, 0.95), 1);
  const scaled = (k, min) => { const r = Math.max(top(raw[k], 0.92), loud * min, 1); return raw[k].map((v) => Math.min(1.1, v / r)); };
  const M = scaled('m', 0.2), D = scaled('d', 0.2), K = scaled('k', 0.15), B = scaled('b', 0.15);
  if (n < 8) return null;
  const cuts = cut(sung.map((s, b) => [K[b], B[b], M[b], D[b], s, rep[b] * s]), [1.5, 1.3, 1, 0.8, 0.8, 0.5]);
  let secs = cuts.slice(0, -1).map((a, i) => {
    const b = cuts[i + 1], v = { bar: a, bars: b - a, k: mean(K, a, b), b: mean(B, a, b), m: mean(M, a, b), d: mean(D, a, b), sung: mean(sung, a, b), rep: mean(rep.map((r, j) => r * sung[j]), a, b) / Math.max(0.01, mean(sung, a, b)) };
    v.words = new Set(w.filter((x) => x.b >= a - 0.5 && x.b < b - 0.5).map((x) => x.s)).size;
    v.full = v.k > 0.55 && v.b > 0.5 && v.m > 0.45; return v;
  });
  // The intro is everything before the song proper: singing, the music dropping away, or a drop.
  let i0 = 0, i1 = secs.length;
  while (i0 < secs.length - 1 && i0 < 4 && secs[i0].sung < 0.35 && !(i0 && secs[i0].k < 0.35 && secs[i0 - 1].k > 0.5) && !(secs[i0].full && secs[i0].bar >= 24)) i0++;
  // The outro is what is left after the last singing or full stretch: the parts DJs mix out over.
  while (i1 > i0 + 1 && secs[i1 - 1].sung < 0.35 && !secs[i1 - 1].full) i1--;
  secs.forEach((s, i) => {
    const prev = secs[i - 1];
    if (i < i0) s.name = 'Intro'; else if (i >= i1) s.name = 'Outro';
    else if (s.full && i && (prev.name === 'Drop' || (!prev.full && (prev.name !== 'Intro' || s.bar >= 24)))) s.name = 'Drop';
    else if (s.sung >= 0.4) s.name = s.rep >= 0.5 && s.words >= 6 ? 'Chorus' : s.words >= 8 ? 'Verse' : 'Vocal';
    else s.name = s.k > 0.4 ? 'Groove' : 'Break';
  });
  // The last bars before a drop are the build, unless they are the hook itself.
  secs = secs.flatMap((s, i) => {
    if (secs[i + 1]?.name !== 'Drop' || ['Drop', 'Intro'].includes(s.name)) return [s];
    if (s.bars >= 16) { const c = s.bars - 8; return [{ ...s, bars: c }, { ...s, bar: s.bar + c, bars: 8, build: true, name: s.name === 'Chorus' ? 'Chorus' : 'Build' }]; }
    return [{ ...s, build: true, name: s.name === 'Chorus' ? 'Chorus' : 'Build' }];
  });
  const joined = [];
  for (const s of secs) { const p = joined[joined.length - 1]; if (p && p.name === s.name && !s.build) { p.sung = (p.sung * p.bars + s.sung * s.bars) / (p.bars + s.bars); p.bars += s.bars; } else joined.push(s); }
  const voice = Math.max(6, top(map.v, 0.9) * 0.3, loud * 0.12);
  const out = joined.map((s) => {
    const at = t(s.bar), end = t(s.bar + s.bars);
    let vocal = null;
    if (s.sung >= 0.35) {
      const word = w.find((x) => x.b >= s.bar - 0.6 && x.b < s.bar + s.bars - 0.5);
      for (let i = Math.max(0, Math.round(at / STEP)); i < end / STEP; i++) if (map.v[i] > voice && map.v[i + 1] > voice) { vocal = i * STEP; break; }
      if (word && (vocal == null || t(word.b) < vocal + bar)) vocal = t(word.b); // more exact, unless it missed the first line
    }
    return { name: s.name, bar: s.bar, bars: s.bars, at, end, vocal, sung: s.sung, build: !!s.build };
  });
  memo.set(map, { sig, out });
  return out;
}

/** The points worth jumping to, in song order: up to eight { name, at }. */
export function cuePoints(track) {
  const s = sectionsOf(track); if (!s) return null;
  const beat = 60 / track.a.bpm, snap = (t) => track.a.offset + Math.floor((t - track.a.offset) / beat + 0.25) * beat, out = [], add = (name, at, want) => { if (at != null && !out.some((c) => Math.abs(c.at - at) < beat * 2)) out.push({ name, at: Math.max(0, at), want }); };
  const nth = (n, k) => { const hits = s.filter((x) => x.name === n); return hits.length > 1 ? `${n} ${k + 1}` : n; }, seen = {};
  const first = s.find((x) => x.name !== 'Intro' && x.vocal != null);
  if (s[0]) add('Intro', s[0].at, 3);
  if (first) add('Vocal in', snap(first.vocal), 1);
  for (const x of s) { const k = (seen[x.name] = (seen[x.name] ?? -1) + 1); if (x.name === 'Intro' || x.name === 'Drop') continue; add(nth(x.name, k), x.at, { Drop: 1, Chorus: 2, Outro: 2, Break: 4, Build: 5, Verse: 6, Vocal: 6, Groove: 7 }[x.name] + k * 0.6); }
  const drops = dropsOf(track); drops.forEach((d, i) => add(drops.length > 1 ? `Drop ${i + 1}` : 'Drop', track.a.offset + (d * 240) / track.a.bpm, 0.9 + i * 0.6)); // the same drops as the 64 bars are counted from
  return out.sort((a, b) => a.want - b.want).slice(0, 8).sort((a, b) => a.at - b.at).map(({ name, at }) => ({ name, at }));
}
/** The same for a song that hasn't been split yet, from its waveform alone: intro, breaks, builds, drops and outro. No verses or choruses: those take the split. */
export function roughCues(track) {
  const { a: g } = track; if (!g?.settled) return null;
  const bar = 240 / g.bpm, t = (b) => g.offset + b * bar, at = (x) => Math.round((x - g.offset) / bar), out = [], add = (name, b, want) => { if (b >= 0 && t(b) < g.end - bar && !out.some((c) => c.bar === b)) out.push({ name, bar: b, want }); };
  const drops = dropsOf({ a: g }), builds = buildBars(g), many = (n, list, i) => (list.length > 1 ? `${n} ${i + 1}` : n);
  add('Intro', Math.max(0, at(g.mixIn)), 3); drops.forEach((d, i) => add(many('Drop', drops, i), d, 1 + i * 0.6)); if (at(g.outro) > (drops[drops.length - 1] ?? 0)) add('Outro', at(g.outro), 2);
  const breaks = breakBars(g); breaks.forEach((b, i) => add(many('Break', breaks, i), b, 4 + i * 0.6)); const rise = builds.filter(([, d]) => drops.includes(d)); rise.forEach(([b], i) => add(many('Build', rise, i), b, 5 + i * 0.6));
  return out.sort((x, y) => x.want - y.want).slice(0, 8).sort((x, y) => x.bar - y.bar).map(({ name, bar: b }) => ({ name, at: Math.max(0, t(b)) }));
}
export const nameAt = (sections, t) => sections?.find((s) => t >= s.at && t < s.end)?.name;
