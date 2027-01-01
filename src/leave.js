// When to move on from a song. The user's rule: start mashing or mixing 64 beats after the second drop, and at most 96 beats after it.
import { sectionsOf } from './structure.js';
import { buildBars, breakBars, kickBar, runBars } from './settle.js';
import { buildsAgree, STEP } from './mashup.js';

export const USUAL = 16, MOST = 24, MIX = 16; // bars: 64 and 96 beats. The mix itself: 8 bars to come up, then the basses change hands, 8 bars to go
const BREATH = 12; // fewer bars than this without kick and bass is a fill or a dip inside one drop, not the way to the next
const found = new WeakMap();
/** [[start, end]] in bars: where the separated kick and bass both run at full strength. */
function bodyOf(track) {
  const { bpm, offset } = track.a, sig = bpm + '|' + offset, old = found.get(track.map); if (old?.sig === sig) return old.runs;
  const bar = 240 / bpm, n = Math.max(0, Math.floor((track.map.k.length * STEP - offset) / bar)), lane = (x) => Array.from({ length: n }, (_, b) => { let s = 0, c = 0; for (let i = Math.max(0, Math.round((offset + b * bar) / STEP)), z = Math.round((offset + (b + 1) * bar) / STEP); i < z; i++, c++) s += x[i] || 0; return s / (c || 1); });
  const k = lane(track.map.k), b = lane(track.map.b), top = (v) => [...v].sort((x, y) => x - y)[Math.floor(v.length * 0.85)] || 1, K = top(k), B = top(b), runs = [];
  for (let i = 0; i < n; i++) if (k[i] > 0.6 * K && b[i] > 0.55 * B) { const r = runs[runs.length - 1]; if (r && i - r[1] <= 2) r[1] = i + 1; else runs.push([i, i + 1]); }
  const out = runs.filter(([s, e]) => e - s >= 6); found.set(track.map, { sig, runs: out }); return out;
}
/**
 * The bars the drops start on: where kick and bass come in together. Once the song is split its sections say where, and the separated kick and bass whether it is really one;
 * before that, the waveform. A drop with a fill, a dip or a few sung bars in it is one drop: the next one comes after a real breakdown.
 */
export function dropsOf(track) {
  const secs = sectionsOf(track), wave = runBars(track.a); let runs;
  if (secs) {
    const body = track.map?.k && track.map?.b ? bodyOf(track) : [], named = secs.filter((s) => s.name === 'Drop' && s.bar >= 20).map((s) => [s.bar, s.bar + s.bars]), hits = ([a, b]) => body.find(([s, e]) => s <= a + 8 && e >= Math.min(b, a + 8) - 2);
    const sure = named.filter(hits).map((x) => [x[0], Math.max(x[1], hits(x)[1])]), extra = body.filter(([s, e]) => s >= 24 && e - s >= 14 && !named.some(([a, b]) => a < e && b > s - 4)).map(([s, e]) => [s, e]);
    runs = (sure.length || extra.length ? [...sure, ...extra] : named).sort((x, y) => x[0] - y[0]);
  } else runs = wave?.length ? wave : buildBars(track.a).filter(([, d]) => d >= 28).map(([, d]) => [d, d + 12]); // earlier than that it is only the beat coming in
  // A real drop runs on: when there are enough of those, 8 bars of beat before the next buildup are not counted as one.
  const split = (breath, least) => { const out = []; for (const [s, e] of runs) { const l = out[out.length - 1]; if (l && s - l[1] < breath) l[1] = Math.max(l[1], e); else out.push([s, e]); } return out.filter(([s, e]) => e - s >= least).map(([s]) => s); };
  for (const [breath, least] of [[BREATH, 12], [8, 12], [BREATH, 0]]) { const d = split(breath, least); if (d.length > 1) return d; }
  return split(8, 0); // a radio edit has no room for a long breakdown
}
const lands = new WeakMap();
/** The bars of a song that are drop: from where kick and bass come in together until they stop. */
function dropBars(track) {
  const key = track.map || track.a, sig = [track.a.bpm, track.a.offset, track.a.drops?.length, !!track.map].join(), old = lands.get(key); if (old?.sig === sig) return old.set;
  const set = new Set(), fill = (a, b) => { for (let i = a; i < b; i++) set.add(i); }, secs = sectionsOf(track), runs = secs && track.map?.k && track.map?.b ? bodyOf(track) : runBars(track.a) || [];
  for (const s of secs || []) if (s.name === 'Drop') fill(s.bar, s.bar + s.bars);
  for (const d of dropsOf(track)) { const r = runs.filter(([s, e]) => s <= d + 8 && e > d + 4).pop(); fill(d, Math.max(d + 8, r?.[1] ?? 0)); }
  lands.set(key, { sig, set }); return set;
}
/** Is any of the `n` bars from bar `b` part of a drop? The user's hard rule: another song's voice is never heard there. */
export function inDrop(track, b, n = 1) { const set = dropBars(track); for (let i = Math.floor(b); i < b + n; i++) if (set.has(i)) return true; return false; }
/** The bar by which every mix out of this song has to be over: its beat stops there. */
export const lastBar = (track) => { const g = track.a; return Math.floor(((Math.min(g.end, g.stop ?? g.end) - g.offset) * g.bpm) / 240 + 0.05); };
/**
 * The user's hard rule, in beats as DJs count: the next song starts unheard 32 beats into the second drop, and the transition starts 64 beats (16 bars) into that drop, at most 96.
 * In their own set they left 64 beats after the drop too (Under Control: drop at bar 120, bass change from bar 136). { second, from, to, at, ok } in bars: nothing of the next song is heard
 * before `from`, nor does the transition start after `to`. `ok` is false when the song can't keep the rule (no second drop, or it is over too soon): Auto DJ never picks such a song itself;
 * when it was asked for, it is left as late as a whole mix still fits. The drop is never repeated. Null when it has no drop at all.
 */
export function leaving(track) {
  const last = lastBar(track), all = dropsOf(track); if (!all.length) return null;
  const ok = all.length > 1 && last - all[1] >= USUAL + 8; let second = all[1] ?? all[0];
  if (!ok && last - second < 16) second = all.filter((d) => last - d >= 16).pop() ?? null;
  if (second === null) return null;
  const to = second + Math.max(8, Math.min(MOST, Math.floor((last - 8 - second) / 8) * 8)), from = Math.min(to, second + USUAL);
  return { second, from, to, at: from, ok };
}
/** The bar of the drop it ends on, when its beat stops too soon after that for 64 beats and a blend: it is played for 64 beats, then echoes out. Null when there is room. */
export function shortDrop(track) { const d = dropsOf(track), x = d[1] ?? d[0]; return x !== undefined && lastBar(track) - x < USUAL + 8 ? x : null; }
/** The bar of a song's first kick, when that is in its intro: where it is mixed in. Null when the beat only comes with its drop, or late. */
export function kickIn(track) { const k = kickBar(track.a), drop = dropsOf(track)[0] ?? Infinity; return k !== null && k <= 32 && k + 8 <= drop && !breakBars(track.a).some((b) => b > k && b < k + 4) ? k : null; }
/**
 * How a song opens: { from, end, bars, then, extended }. `from` is its first kick, `end` the bar where the intro is over, `then` what comes: 'breakdown', 'vocals', 'drop' or 'song'.
 * An extended mix has 16, 32 or 64 bars of beat there for mixing. Where singing starts is only known once the song has been split. Null without a beat in the intro.
 */
export function introOf(track) {
  const from = kickIn(track); if (from === null) return null;
  const secs = sectionsOf(track), next = [], add = (bar, then) => bar !== undefined && next.push({ bar, then });
  add(breakBars(track.a).find((b) => b >= from + 4), 'breakdown'); add(dropsOf(track).find((b) => b >= from + 8), 'drop');
  const g = track.a, stop = g.kicks?.length ? Math.round(((g.kicks[0][1] - g.offset) * g.bpm) / 240) : null; if (stop !== null && stop < lastBar(track) - 8) add(stop, 'breakdown'); // its kick stops there, whatever else goes on
  if (secs) { const s = secs.find((x) => x.bar + x.bars > from + 4 && x.sung >= 0.35), at = s && (s.vocal != null ? Math.round(((s.vocal - track.a.offset) * track.a.bpm) / 240) : s.bar); if (s) add(Math.max(from, Math.abs(at - s.bar) <= 1 ? s.bar : at), 'vocals'); add(secs.find((x) => x.bar >= from + 8 && x.name === 'Break')?.bar, 'breakdown'); }
  const first = next.sort((x, y) => x.bar - y.bar)[0] || { bar: Math.max(from + 8, Math.round(((track.a.introEnd - track.a.offset) * track.a.bpm) / 240)), then: 'song' }, bars = first.bar - from; if (bars < 4) return null;
  return { from, end: first.bar, bars, then: first.then, extended: bars >= 15 };
}
/** The bar its singing starts on, when that is before its first drop: null until the song has been split, or when nobody sings there. */
export function vocalsAt(track) {
  const s = sectionsOf(track)?.find((x) => x.sung >= 0.35); if (!s) return null;
  const at = s.vocal != null ? Math.round(((s.vocal - track.a.offset) * track.a.bpm) / 240) : s.bar, b = Math.abs(at - s.bar) <= 1 ? s.bar : at; return b < (dropsOf(track)[0] ?? Infinity) ? b : null;
}
/** The bars a song may be cued on, and there are no others: its first beat (the first kick of its intro, or else its first bar), or where its vocals start. */
export function cuesOf(track) {
  const g = track.a, first = kickIn(track) ?? Math.max(0, Math.round(((g.mixIn - g.offset) * g.bpm) / 240 - 0.45)), v = vocalsAt(track); return v !== null && v > first ? [first, v] : [first];
}
/** How long to blend into a song that opens like this: until its intro is over, so that the old song is gone as the breakdown or the singing comes. */
export const blendFor = (intro, bars) => (intro.bars >= 31 && bars >= 16 ? 32 : intro.bars >= 15 ? Math.min(16, bars) : Math.min(8, bars));
/** The stretch a song can run along on when it has no beat in its intro: from its first bar until its vocals, a breakdown or its drop. */
export function openingOf(track) {
  const from = cuesOf(track)[0], next = [vocalsAt(track), breakBars(track.a).find((b) => b >= from + 4), dropsOf(track)[0], from + 32].filter((b) => b != null && b > from), end = Math.min(...next); return { from, end, bars: end - from, then: 'song' };
}
/**
 * Hard rule (the user's): how far from the old song's second drop the new one starts, in bars, by how long its intro runs before anything else happens.
 * 64 beats (or less): 32 beats into the drop. 96 beats: as the drop lands. 128 beats or more: 32 beats before it. It is heard 64 beats into the drop each time, with 32 beats of intro left.
 * A bar short still counts: a singer often starts just before the line.
 */
export function cueBar(to, intro) {
  const up = buildBars(to.a).map(([b]) => b).filter((b) => b >= intro.from + 8 && b < intro.end), beats = Math.min(intro.end, ...up) - intro.from; // a buildup is no longer intro: it is not mixed with a drop
  return USUAL + 8 - Math.max(16, Math.min(32, Math.floor((beats + 1) / 8) * 8));
}
/**
 * The user's way out of a song: the next one starts around the second drop (`cueBar`), unheard, and 64 beats in the transition starts: its low-pass filter opens and its volume comes up.
 * With an intro too short for that it starts as the transition does, so that its first beat is not lost. All in bars of the old song: [{ spot, start, from, swap, end }], best first.
 * Heard from `from`; at `swap` the basses change hands; at `end`, before its beat stops, the old song is gone.
 */
export function dropMixes(from, to, intro, soonest = 0) {
  const w = leaving(from), out = []; if (!w) return out;
  const last = lastBar(from), room = intro.then === 'song' && introOf(to) ? Math.max(32, intro.bars) : intro.bars, cue = w.second + cueBar(to, intro), first = Math.max(0, Math.round(((to.a.mixIn - to.a.offset) * to.a.bpm) / 240 - 0.45));
  for (let t = w.from; t <= w.to; t += 8) {
    if (t < soonest) continue;
    for (const [spot, start] of [['cue', cue + t - w.from], ['cue', w.second + 8], ['after', t]]) {
      if (start < soonest || start > t || (start === t && spot === 'cue') || out.length) continue;
      // A short intro with bars before its first kick: those run by unheard, and the kick lands as the transition starts.
      const lead = spot === 'cue' && room - (t - start) < 7 && intro.from - first >= t - start ? t - start : 0, left = room - (t - start) + lead, most = Math.min(MIX, last - t, left >= 12 ? left : 8), len = [most, 8].find((n) => n >= 8 && n <= most && buildsAgree(from, t, to, intro.from - lead + t - start, n)); if (!len || (spot === 'cue' && left < 7)) continue; // over sooner when a buildup is coming
      const end = t + len; out.push({ spot, start, lead, from: t, swap: end - Math.floor(len / 2), end });
    }
    if (out.length) break; // 64 beats in, whenever that works: later only when a buildup is in the way
  }
  return out;
}
/** Does `to` follow the rule exactly out of `from`: started where `cueBar` says, and heard 64 beats into the second drop? */
export function onCue(from, to) { const intro = introOf(to) || openingOf(to), w = leaving(from), x = dropMixes(from, to, intro)[0]; return !!x && x.spot === 'cue' && x.from === w.from && x.start === w.second + cueBar(to, intro); }
