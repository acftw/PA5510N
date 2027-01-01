// Auto DJ: picks what plays next, decides where and how to mix, and works the same controls you can.
import { clamp, beatAt, timeOf, matchRatio, keyDistance, transpose } from './music.js';
import { LEAD, planMashup, planVerse, planEntry, mashupAt, wayIn, wayOut, lengthOf, fits, reach, barsOf, buildsAgree } from './mashup.js';
import { sectionsOf } from './structure.js';
import { pair, sameSong, shares } from './match.js';
import { outline, alike, SAME } from './alike.js';
import { breakBars } from './settle.js';
import { switches } from './feel.js';
import { waysOf, choose as chooseWay, draw, rested } from './vary.js';
import { SAMPLE } from './library.js';
import { DEFAULTS, EFFECTS } from './engine.js';
import { Guest } from './guest.js';
import { Feature, planFeature, voicesFor } from './feature.js';
import { partial } from './whole.js';
import { SURE, sameTempo } from './analysis.js';
import { leaving, introOf, blendFor, lastBar, dropMixes, openingOf, cuesOf, inDrop, onCue, dropsOf, shortDrop, USUAL } from './leave.js';

const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
const ramp = (p, a, b) => clamp((p - a) / (b - a), 0, 1);

/** Lower is better. Favours close tempo, compatible keys and a gentle rise in energy. */
export function matchScore(from, bpm, key, to) {
  const stretch = Math.abs(Math.log2(matchRatio(to.a.bpm, bpm))) * 12; // in semitones of tempo
  const e = to.a.energy - from.a.energy;
  return stretch * 1.6 + keyDistance(key, to.a.key) * 1.1 + Math.abs(e - 0.5) * 0.35;
}

/** The same for mashups: the pair has to work as a voice over a backing track, and at least one of them should be sung. */
export function mashScore(from, bpm, key, to, opts = {}) {
  const known = pair(from, to, { say: false }); if (known) return 10 - known.score / 10; // both analysed: go by how they really sound together
  const tempo = bpm / from.a.bpm, bad = fits(from, to, { tempo, key, ...opts });
  const sung = to.map ? (barsOf(to).sung.filter((x) => x > 0.5).length >= 8 ? -1 : 2) : 0;
  return matchScore(from, bpm, key, to) + (bad ? 20 : Math.abs(reach(to.a.key, key)) * 0.4 - keyDistance(key, to.a.key) * 1.1) + sung;
}

/** Smallest shift (up to `max` semitones) that makes the keys mix cleanly, or 0 if none helps. */
export function keyShift(key, target, max = 1) {
  if (keyDistance(key, target) <= 1) return 0;
  for (let s = 1; s <= max; s++) for (const v of [s, -s]) if (keyDistance(transpose(key, v), target) <= 1) return v;
  return 0;
}

/** No telling what its tempo is: such a song is never run together with another. A tempo you set yourself counts. */
export const unsure = (t) => t.mine == null && t.a?.sure != null && t.a.sure < SURE;
export const REACH = 0.09; // the most a song's tempo is moved to meet the other's
export const LIFT = 1.22; // the most a song may be sped up on its way into a faster one
/**
 * Tempo lift, copied from the user's own cut from No Money into Spaceships: both songs speed up together through the old one's build, the new one
 * creeps in under it, and one bar before the drops, which line up, the old one is gone at once, so the new song's own pickup leads into its beat.
 * If the keys clash (`blend` false) the new song stays unheard until then. Your markers are where it cuts, exactly.
 * Only upwards, and only if both songs have the room for it; otherwise null. `start` is where the lift begins, the cut is `bars` later.
 */
function planLift({ from, to, now, tempo, ratio, maxPlay, startedAt, asap, SA, SB, outro, song, clash }) {
  const g = from.a, h = to.a, bar = 240 / g.bpm, hbar = 240 / h.bpm, barOf = (t) => (t - g.offset) / bar;
  if (1 / ratio < 1.01 || 1 / ratio > LIFT) return null;
  const barIn = (t) => Math.round((t - h.offset) / hbar), marked = to.mixIn != null || from.mixOut != null, early = marked ? 0 : 1;
  let land = barIn(to.mixIn ?? (song || h.introEnd)); // where the new song gets going; with hardly any intro, a couple of phrases in
  if (to.mixIn == null && land < 9) { // the section change nearest bar 16, and never deep into the song: sections can be very long while its words are unknown
    const near = (b) => Math.abs(b - 16), at = (SB || []).map((s) => s.bar).filter((b) => b >= 9 && b <= 24).sort((x, y) => near(x) - near(y));
    land = at[0] ?? (h.phrase % 4) + 16;
  }
  const into = land - early, bars = into >= 8 ? 8 : 4, soonest = Math.ceil(barOf(now) + 0.25) + bars + early, endBar = lastBar(from);
  if (into < bars || soonest > endBar) return null;
  let cut = soonest;
  if (!asap && from.mixOut != null) cut = Math.round(barOf(from.mixOut));
  else if (!asap) {
    let want = Math.round(barOf(outro)); const off = leaving(from); if (off) want = off.at; if (maxPlay) want = Math.min(want, Math.round(barOf(startedAt + maxPlay * tempo)));
    const builds = (SA || []).filter((s) => s.build).map((s) => s.bar + s.bars).filter((b) => b >= soonest && b <= Math.min(want + 8, off?.to ?? Infinity) && b >= want - 48);
    const ph = SA ? SA.reduce((p, s) => (s.bar <= want ? s.bar : p), 0) % 4 : g.phrase % 4;
    cut = builds.length ? builds.reduce((p, b) => (Math.abs(b - want) <= Math.abs(p - want) ? b : p)) : Math.floor((want - ph) / 4) * 4 + ph;
  }
  cut = clamp(cut, soonest, endBar) - early;
  return { type: 'lift', bars, start: g.offset + (cut - bars) * bar, inPos: h.offset + (into - bars) * hbar, tempo: ratio, shift: 0, clash, blend: clash <= 2 };
}
/** A song counted at 170 that is felt at 85. */
export const slow = (t) => !!t?.a && !unsure(t) && t.a.bpm >= 160 && t.a.bpm <= 190;
/** Can the way up (`planClimb`) lead from the slow song into this one? */
const climbable = (from, to) => { if (!slow(from) || unsure(to) || to.a.bpm >= 148 || to.mixIn != null) return false; const up = to.a.bpm / (from.a.bpm / 2), i = up >= 1.1 && up <= 1.75 && introOf(to); return !!i && i.bars >= 8 && i.then !== 'drop'; };
/**
 * Out of an 85 BPM song into a faster one (the user's way): the new song's intro runs in step with the slow beat, one of its beats to two of the old song's, and is over exactly as
 * the old song ends. Only then does the tempo climb, in 10 to 12 seconds (`climbBeats`), to the new song's own. It starts on its first kick, unheard, as far back as there is room;
 * it is heard for the last 8 bars of its intro, or 4 when the old song has too little left. `bars`, `pre` and `swap` are bars of the new song, each of them two (`step`) of the old one.
 */
function planClimb({ from, to, now, tempo, key, asap, matchKey }) {
  if (!climbable(from, to)) return null;
  const g = from.a, h = to.a, bar = 240 / g.bpm, x = (now - g.offset) / bar, intro = introOf(to), last = lastBar(from), w = leaving(from), soonest = Math.ceil(x + 0.25); let end, heard = 4;
  if (from.mixOut != null) end = Math.min(last, Math.round((from.mixOut - g.offset) / bar));
  else if (!asap) { const ph = (w?.second ?? g.phrase) % 4; end = Math.floor((last - ph) / 4) * 4 + ph; if (w?.ok) while (end - 8 > w.to) end -= 4; } // as the old song's beat ends, or for a long one by 96 beats into its second drop
  if (end === undefined || end - 8 < soonest) { end = onPhrase(from, x) + 8; if (end > last) return null; }
  else if (intro.bars >= 8 && end - 16 >= Math.max(soonest, w?.from ?? 0)) heard = 8;
  const bars = Math.min(intro.bars, asap ? heard : Math.floor((end - soonest) / 2)), pre = bars - heard, shift = matchKey ? keyShift(h.key, key) : 0;
  return { type: 'climb', step: 2, bars, pre, swap: pre + heard / 2, cut: bars, intro, start: g.offset + (end - 2 * bars) * bar, inPos: h.offset + ((intro.end - bars) * 240) / h.bpm, tempo: (g.bpm * tempo) / 2 / h.bpm, shift, clash: keyDistance(transpose(h.key, shift), key) };
}
/** How many beats the climb from tempo `a` to `b` takes, so that it lasts about 11 seconds and ends on a beat you can count to. */
export const climbBeats = (a, b) => 2 * Math.round((11 * (b - a)) / (60 * Math.log(b / a)) / 2);
/** The bar where a song's intro is over: where an 85 BPM song comes in after the echo out of a faster one. At least eight bars before its first drop. */
export function afterIntro(track) {
  const g = track.a, secs = sectionsOf(track), barOf = (t) => ((t - g.offset) * g.bpm) / 240; if (track.mixIn != null) return barOf(track.mixIn);
  if (secs?.[0]?.name === 'Intro' && secs[1]) return secs[1].bar; const drop = dropsOf(track)[0] ?? Infinity, ph = (drop < Infinity ? drop : g.phrase) % 4;
  let b = Math.max(0, Math.round((barOf(g.introEnd) - ph) / 4) * 4 + ph); while (b > drop - 8 && b >= 4) b -= 4; return b;
}
const CREEP = [[14, 0], [11, 0.17], [4, 0.3], [2, 0.39], [1, 0.47], [0.35, 0.55], [0, 1]]; // beats left, how far the fader is across; the old song stays at full level until about 0.4
/** For p = 0 (start) to 1 (the cut): how far the fader is across, and how much of the speed-up is done (0-1), and the old song's gain. */
export function liftAt(p, bars, blend) {
  const left = (1 - p) * bars * 4, i = CREEP.findIndex(([b]) => left >= b), [b1, x1] = CREEP[Math.max(0, i)], [b0, x0] = CREEP[Math.max(0, i - 1)];
  return { cross: i <= 0 ? 0 : blend ? x0 + ((x1 - x0) * (b0 - left)) / (b0 - b1) : ramp(left, 0.35, 0), speed: p ** 1.2, trim: -0.25 * ease(p / 0.25) }; // 3 dB down over the first bars, so the drop jumps out
}
/**
 * A normal blend, copied from how the user did five of theirs. `x` is in bars. The first half brings the new song up underneath while the old one stays
 * at full level; half-way, as the new song gets going, the bass changes hands; then the old one is faded out. Only the faders do the work: the crossfader waits in the middle.
 */
const lowGain = (g) => -Math.min(1, (-20 * Math.log10(Math.max(g, 0.01)) / 40) ** (2 / 3)); // the low control that lets this much of the bass through
const endOf = (p) => Math.min(p.bars, p.cut ?? p.bars); // the old song is gone by then: the new one may break down before the mix is over
/** The bar the old song is gone on, in a filter pass and in an echo out. `apart`: both sing and the voices can't be taken out, so that is as the new song takes over. */
export const turnOf = (p) => (p.apart ? Math.min(p.swap ?? p.bars / 2, endOf(p)) : p.touch === 'echo' ? endOf(p) - 1 : Math.min((p.pre || 0) + 0.75 * (p.bars - (p.pre || 0)), endOf(p)));
/**
 * Other hand-overs at the same moment, chosen in vary.js (`touch`). lows: the two basses trade places slowly, over four bars. pass: the new song plays muffled and is
 * fully open as it takes over the bass, the old one thins out above it. wash: after the bass swap the old song fades into its own echo. echo (the user's way): the new song comes in as ever, the
 * old one keeps its fader and its filter where they are, and at the end it is cut and only its echo rings on.
 */
function touched(p, x, s) {
  const { bars, pre = 0, swap: half = bars / 2, touch } = p, end = endOf(p), turn = turnOf(p), muffled = (from, to) => -0.8 * (1 - ease(ramp(x, from, to)));
  const echo = (on) => { if (on) { s.from['echo.beats'] = 0.75; s.from['echo.amt'] = 0.6; } s.from.echo = on; };
  if (touch === 'lows') { const r = Math.min(2, half - pre, end - half); if (r >= 1) { const g = ease(ramp(x, half - r, half + r)), lo = g >= 1 ? 0 : lowGain(g); s.to.trim += 0.3 * (s.to.lo - lo); s.to.lo = lo; s.from.lo = g <= 0 ? 0 : lowGain(1 - g); } }
  if (touch === 'pass') { s.to.filter = p.apart ? muffled(turn - 0.5, turn + 0.25) : muffled(half - 2, half); s.from.filter = 0.55 * ease(ramp(x, Math.min(half, turn) - 1, turn)); s.from.vol = (1 - ramp(x, turn - 1.5, turn)) ** 0.6; delete s.from.hi; }
  if (touch === 'wash') { s.from.vol = (1 - ramp(x, end - 2.5, end - 1)) ** 0.8; s.from.filter = 0.45 * ease(ramp(x, half, end - 1)); delete s.from.hi; echo(x >= end - 3); }
  if (touch === 'echo') { s.from.vol = x < turn ? 1 : 0; s.from.filter = 0; delete s.from.hi; if (p.apart) s.to.filter = muffled(turn, turn + 0.35); echo(x >= turn - 1); } // `apart`: the voices can't be taken out, so the new song opens up only then
  return s;
}
export const blendAt = (p, x) => touched(p, x, plainAt(p, x));
function plainAt({ type, bars, hush = {}, cut = null, pre = 0, swap: half = bars / 2 }, x) { // `swap`: the bar the bass changes hands, half-way unless the plan says otherwise; `pre`: how long the new song runs unheard first
  const y = x - half, z = (y * 8) / (y < 0 ? half - pre : bars - half), swap = ramp(y, -0.25, 0.25), low = swap - 1, turn = Math.PI / 4;
  const cross = 0.5 * ramp(z, -8, -7.5) + 0.5 * ease(ramp(z, 7, 8)), back = (g) => -20 * Math.log10(Math.min(1, 1.12 * g)) / 12; // what the crossfader takes off, the gain gives back
  const up = 10 ** ((-16 * (1 - ramp(z, -8, -1))) / 40) * ramp(z, -8, -7.5), sweep = type === 'filter';
  return {
    cross,
    from: { vol: cut === null ? 1 - ramp(z, 1, 7) ** 1.6 : (1 - ramp(x, cut - 2, cut)) ** 0.6,
      lo: cut === null ? -swap : -Math.max(swap, 0.7 * ease(ramp(x, cut - 3, cut - 0.25))), trim: back(Math.cos(Math.min(cross * 2, 1) * turn)), filter: sweep ? 0.8 * ease(ramp(z, 0, 6)) : 0.4 * ease(ramp(z, 2, 7)), ...(hush.from && { vocals: 1 - ramp(x, (hush.off ?? half) - 0.12, hush.off ?? half) }),
      ...(cut !== null && { filter: 0.6 * ease(ramp(x, cut - 4, cut)), hi: -0.6 * ease(ramp(x, cut - 2, cut)) }) }, // the new song breaks down: the old one thins out over four bars, bass first, then the filter and the highs, and is silent as the breakdown hits
    to: { vol: up, lo: low, trim: back(Math.sin(Math.max(cross, 0.5) * 2 * turn)) - 0.3 * low, filter: -0.75 * (1 - ease(ramp(z, -8, -1))), ...(hush.to && { vocals: ramp(x, hush.on ?? half, (hush.on ?? half) + 0.06) }) },
  };
}
/** Where the outgoing track hands over and where the incoming one starts. All times in track seconds. */
export function planMix(o) {
  const p = planOnce(o), { from, to, asap } = o; if (!p) return null; if (p.lost || follows(p, from, to) || from.mixOut != null || to.mixIn != null) return p; // your own markers win
  // A buildup would play over something that isn't one. Mix a little earlier or later, or over fewer bars.
  const w = !asap && !o.maxPlay && leaving(from), off = (q) => { const b = ((q.start - from.a.offset) * from.a.bpm) / 240; return w && (b < w.from - 0.6 || (w.ok && b > w.to + 0.6)); }; // never before its time in the second drop, nor after
  const most = p.bars, sizes = [most, most / 2].filter((b) => b >= 4), late = w?.ok ? [0, 4, 8] : asap ? [0, 4, 8] : [0, -4, 4, -8, 8, -12, 12, -16, 16, -24, 24, -32];
  for (const [bars, nudge] of w?.ok ? late.flatMap((n) => sizes.map((b) => [b, n])) : sizes.flatMap((b) => late.map((n) => [b, n]))) { const q = planOnce({ ...o, style: p.type, bars, nudge }); if (q?.type === p.type && !off(q) && follows(q, from, to)) return q; }
  return planOnce({ ...o, style: 'echo' }); // no such place: let the old song go before the new one comes in, so nothing overlaps
}
/** The next bar a phrase starts on: where "Mix now" mixes. Counted from the song's drops, else from its first bar. */
function onPhrase(track, x) { const ph = (dropsOf(track)[0] ?? track.a.phrase) % 4, last = lastBar(track); for (const n of [8, 4]) { const p = n === 8 ? (dropsOf(track)[0] ?? track.a.phrase) % 8 : ph, b = Math.ceil((x + 0.25 - p) / n) * n + p; if (b + 8 <= last) return b; } return Math.ceil(x + 0.25); }
/** The bar of the old song (`a`) where the new one is first heard. */
export const heardFrom = (p, a) => ((p.start - a.offset) * a.bpm) / 240 + (p.pre || 0) * (p.step || 1) + (p.type === 'mashup' ? LEAD : 0);
/** Does this blend keep the rule: a buildup only over a buildup? */
export function follows(p, from, to) {
  if (p.type !== 'bass' && p.type !== 'filter') return true;
  const at = (t, a) => Math.round(((t - a.offset) * a.bpm) / 240); const pre = p.pre || 0; return buildsAgree(from, at(p.start, from.a) + pre, to, at(p.inPos, to.a) + pre, Math.min(p.cut ?? p.bars, p.bars - 1) - pre); // what is not heard yet doesn't count
}
function planOnce({ from, to, now, tempo, key, bars = 16, style = 'auto', maxPlay = 0, startedAt = 0, asap = false, matchKey = true, split = true, nudge = 0, short = false, leave = null, land: section = null, spot = 0, mash = true }) { // `leave`, `section`: the bar of the old and the new song to hand over at, instead of the usual ones
  if ((style === 'vocal' || (style === 'auto' && mash && !switches(from.a, to.a))) && split && !asap && from.mixOut == null && to.mixIn == null) {
    const v = planEntry({ from, to, now, tempo, key, matchKey, after: maxPlay ? startedAt + maxPlay * tempo : null }); if (v) return v;
  }
  if (style === 'vocal') style = 'auto';
  if (style === 'mashup') {
    const verse = !asap && !maxPlay && from.mixOut == null && to.mixIn == null && !fits(from, to, { tempo, key, matchKey }) && planVerse({ from, to, now, tempo, key, matchKey }); if (verse) return verse;
    const m = planMashup({ from, to, now, tempo, key, bars, maxPlay, startedAt, asap, matchKey });
    if (m.type) return m;
    return { ...planOnce({ from, to, now, tempo, key, bars, maxPlay, startedAt, asap, matchKey }), why: m.why };
  }
  const g = from.a, h = to.a, bar = (4 * 60) / g.bpm;
  // Once a song has been split we know its real intro and outro; until then, go by loudness.
  const SA = sectionsOf(from), SB = sectionsOf(to), last = SA?.[SA.length - 1], outro = last?.name === 'Outro' ? last.at : g.outro, song = SB?.[0]?.name === 'Intro' && SB[1]?.at;
  const ratio = matchRatio(h.bpm, g.bpm * tempo);
  const shift = matchKey ? keyShift(h.key, key) : 0;
  const clash = keyDistance(transpose(h.key, shift), key);
  const lost = unsure(from) || unsure(to), far = lost || Math.abs(ratio - 1) > REACH;
  if (far && style === 'auto' && slow(from)) { const up = planClimb({ from, to, now, tempo, key, asap, matchKey }); if (up) return up; }
  const into = far && style === 'auto' && slow(to) && !slow(from); // down to an 85 BPM song: an echo out, then it starts as its intro is over
  if (!lost && !into && (style === 'lift' || (far && style === 'auto'))) {
    const lift = planLift({ from, to, now, tempo, ratio, maxPlay, startedAt, asap, SA, SB, outro, song, clash: keyDistance(h.key, key) });
    if (lift && (style === 'lift' || leaving(from)?.ok || !dropsOf(from).length || !inDrop(from, (lift.start - g.offset) / bar + 1, 4))) return lift; // a song's only drop is not sped up
    style = 'auto';
  }
  let type = far ? 'echo' : style !== 'auto' ? style : clash > 2 ? 'filter' : 'bass';
  // Its beat stops soon after its only drop: no room for a blend. The drop is heard on its own, then it echoes out.
  const short8 = shortDrop(from), last8 = (style === 'auto' || style === 'echo') && !asap && !maxPlay && !nudge && leave == null && from.mixOut == null && short8 !== null ? short8 : undefined; if (last8 !== undefined) type = 'echo';
  if (type === 'echo') bars = 4;

  const barOf = (t) => (t - g.offset) / bar, soonest = asap ? onPhrase(from, barOf(now)) : Math.ceil(barOf(now) + 0.25), intro = to.mixIn == null && section == null && type !== 'echo' ? introOf(to) : null; // read how the new song opens before deciding how to bring it in
  if (intro && !short && (bars === 16 || blendFor(intro, bars) < bars)) bars = blendFor(intro, bars);
  const endBar = lastBar(from), drop = (intro || (to.mixIn == null && section == null && type !== 'echo')) && !asap && !maxPlay && !nudge && leave == null && from.mixOut == null ? dropMixes(from, to, intro || openingOf(to), soonest) : [], way = drop[Math.min(spot, drop.length - 1)]; // everything is over before the old song's beat stops
  if (spot && !drop[spot]) return null;
  let start;
  if (way) { start = way.start; bars = way.end - way.start; }
  else if (asap) start = soonest;
  else {
    start = from.mixOut != null ? Math.round(barOf(from.mixOut)) : Math.min(Math.min(Math.round(barOf(outro)), endBar - (type === 'echo' ? 1 : 0)) - (type === 'echo' ? 0 : bars / 2), endBar - bars); // in a blend the bass changes hands as the old song's outro starts, so its last drop is heard in full
    const off = from.mixOut == null && leaving(from); if (off) { start = off.at; if (start + bars > endBar) bars = Math.min(bars, 16); } // 64 beats into the second drop, never more than 96
    if (maxPlay) start = Math.min(start, Math.round(barOf(startedAt + maxPlay * tempo)));
    if (leave != null && type !== 'echo') { start = off ? leave : leave - bars / 2; if (start < soonest) return { type, bars, start: 0, inPos: 0, lost: true }; }
    else if (from.mixOut == null) { const ph = off ? off.second % 4 : SA ? SA.reduce((p, s) => (s.bar <= start ? s.bar : p), 0) % 4 : g.phrase % 4; start = Math.floor((start - ph) / 4) * 4 + ph; } // land on a phrase
    if (last8 !== undefined) start = Math.min(last8 + USUAL, endBar - 1); // 64 beats of it, or as many as there are
    start = Math.max(start, soonest);
  }
  if (nudge && (start += nudge) < soonest) return null;
  if (type !== 'echo') {
    while (bars > 4 && start + bars > endBar) bars /= 2;
    if (start + bars > endBar) { type = 'echo'; bars = 4; }
  }
  // Bring the new track's bass in at the hand-over point when its intro is long enough.
  const hbar = (4 * 60) / h.bpm;
  let inPos = to.mixIn ?? h.offset + (into ? afterIntro(to) : cuesOf(to)[0]) * hbar, hush, cut = null, genre = false, touch, apart = false, sung = false;
  if (type !== 'echo') {
    const half = way ? way.swap - way.start : bars / 2, barIn = (t) => (t - h.offset) / hbar;
    if (intro) { // its first kick lands on the first beat of the mix, always
      genre = switches(g, h); inPos = h.offset + (intro.from - (way?.lead || 0)) * hbar;
    } else if (way) { genre = switches(g, h); inPos = h.offset + openingOf(to).from * hbar;
    } else if (to.mixIn == null) { // the song proper starts as the bass changes hands
      const first = Math.max(0, Math.round(barIn(h.mixIn) - 0.45)), ph = h.phrase % 4; let land = song ? Math.round(barIn(song)) : Math.round((barIn(h.introEnd) - ph) / 4) * 4 + ph;
      if (land - half < first) land = (SB || []).map((s) => s.bar).find((b) => b >= first + half && b <= first + half + 16) ?? first + half; // hardly any intro: its next section
      const falls = breakBars(h).find((b) => b >= first + half); if (falls <= 40 && (!song || falls <= land + 8)) land = falls; // it breaks down after its intro: that is the moment to hand over
      if (section != null) { const other = switches(g, h); if (section < first || (other && breakBars(h).some((b) => b >= first && b < section + Math.min(8, half)))) return { type, bars, start: 0, inPos: 0, lost: true }; land = section; genre = other; } // a new genre comes in on its intro, before any breakdown
      // A new genre: not straight into its breakdown. Its intro plays along with the old song first, and its bass gets at least eight bars before it breaks down.
      if (section == null && switches(g, h)) {
        const down = breakBars(h).find((b) => b > land - 1 && b <= land + bars) ?? null, room = down === null ? null : [down - bars, down - half].find((b) => b >= first + half && down - b >= Math.min(8, half));
        if (down === null) genre = true; else if (room != null) { land = room; genre = true; } else if (bars > 8 && !short) return planOnce({ from, to, now, tempo, key, bars: 8, style: type, maxPlay, startedAt, asap, matchKey, split, nudge, short: true, leave, land: section });
      }
      // On its first beat; on its vocals only when that is what this way of mixing is about, or its first beat is no good here. Never over a drop.
      const [beat, sung = null] = cuesOf(to), fits = (b) => b !== null && (type === 'echo' || buildsAgree(from, start, to, b, bars - 1)), sing = fits(sung) && !inDrop(from, start, bars);
      const cue = sing && (section === sung || !fits(beat)) ? sung : beat; if (section != null && cue !== section) return { type, bars, start: 0, inPos: 0, lost: true };
      inPos = h.offset + cue * hbar;
    }
    const b1 = Math.round(barIn(inPos)); cut = breakBars(h).map((b) => b - b1).find((b) => b >= (genre ? bars : half) && b <= bars) ?? null;
    if (from.map && to.map) { // never two singers: the new one waits for the change, and the old one stops there
      const A = barsOf(from).sung, B = barsOf(to).sung, b0 = Math.round(barIn(inPos)), both = (a, z) => { for (let i = a; i < z; i++) if (A[start + i] > 0.25 && B[b0 + i] > 0.25) return true; return false; }, heard = way ? way.from - way.start : 0;
      for (let i = heard; i < bars; i++) if (A[start + i] > 0.25 || B[b0 + i] > 0.25) sung = true; // somebody sings during the transition
      const over = (X, x0, song, y0, a) => { for (let i = Math.floor(a); i < bars; i++) if (X[x0 + i] > 0.05 && inDrop(song, y0 + i)) return true; return false; }; // nor a voice over the other song's drop
      hush = { from: both(Math.round(half), bars) || over(A, start, to, b0, half), to: both(heard, Math.round(half)) || over(B, b0, from, start, heard) };
      if (!split) { if (over(A, start, to, b0, half) && !asap) return planOnce({ from, to, now, tempo, key, style: 'echo', maxPlay, startedAt, matchKey, split }); if (hush.from || hush.to) { touch = 'pass'; apart = true; } hush = undefined; } // the voices can't be taken out before both songs are split: a filter pass keeps them apart instead
      if (hush?.to) { let k = half; for (let i = Math.ceil(half); i < bars; i++) if (inDrop(from, start + i)) k = i + 1; const t = inPos + k * hbar, x = wayIn(to, t, inPos + bars * hbar); hush.on = x === null ? k : (x - inPos) / hbar; } // on a whole line, not the middle of one
      if (hush?.from) { const x = wayOut(from, g.offset + (start + half - 1) * bar, g.offset + (start + half) * bar); hush.off = x === null ? half : (x - g.offset) / bar - start; }
    }
  }
  return { ...(into && { into }), ...(sung && { sung }), ...(touch && { touch }), ...(apart && { apart }), ...(hush && { hush }), ...(cut !== null && { cut }), ...(last8 !== undefined && { last: true }), ...(genre && { genre }), ...(intro && { intro }), ...(way && type !== 'echo' && { spot: way.spot, pre: way.from - way.start, swap: way.swap - way.start }), type, bars, start: g.offset + start * bar, inPos, tempo: type === 'echo' && far ? 1 : ratio, shift, clash };
}

const twins = (a, b) => (a.copyOf || a.id) === (b.copyOf || b.id) || shares(a, b) || sameSong(a, b);
const ENOUGH = 15; // this many analysed songs must be left to choose from
const RECENT = 6 * 3600e3; // how long a song counts as just played
export class AutoDJ {
  opts = { bars: 16, style: 'auto', maxPlay: 0, matchKey: true, glide: true, variety: true, feature: true, mash: true }; // `mash`: may it put one song's voice over another by itself, when the style is left to it?
  rand = Math.random;
  ways = []; // how the latest mixes went: [key, move]
  pairs = new Map(); // 'song>song' -> how that pair was mixed last time
  enabled = false;
  queue = [];
  played = [];
  passed = new Set(); // songs you skipped: not offered again while there is anything else
  recent = new Map(); // song id -> when it last played, also before the window was reopened
  skipped = new Set(); // songs that could not be mashed with the one playing
  cur = null; next = null; plan = null; phase = 'idle'; held = new Set();

  constructor(engine, library, loadDeck, split, sleep = (ms) => new Promise((r) => setTimeout(r, ms))) {
    this.sleep = sleep;
    Object.assign(this, { engine, library, loadDeck, split });
    this.vocalDeck = () => null; // main sets this: the vocal deck, while it is on screen
    this.guest = new Guest(engine, () => this.vocalDeck(), loadDeck, () => (this.phase === 'mix' ? this.held : new Set()));
    this.feature = new Feature(engine, () => this.vocalDeck(), loadDeck); this.sung = []; // songs whose voice was used lately
    engine.addEventListener('tick', () => { this.guest.tick(); this.feature.tick(); if (this.enabled) this.tick(); });
    // Touch a control mid-mix and Auto DJ leaves that control alone until the next mix.
    engine.addEventListener('param', ({ detail: d }) => { if (d.source === 'user' && d.deck) this.feature.touch(d.deck, d.name); if (d.source === 'user' && this.phase === 'mix') this.held.add(d.deck ? d.deck.id + d.name : d.name); });
    engine.addEventListener('load', ({ detail: d }) => { if (!this.loading && d !== this.cur && !(d.id > 1)) this.adopt(d); });
  }
  changed() { this.engine.emit('auto'); }

  /**
   * Let you hear one mashup: loads both songs, waits until they are split, plays from just before the voice comes in, then leaves the new song playing.
   * Returns '' or what went wrong.
   */
  async hear(bed, voice, plan) {
    const e = this.engine, mine = (this.trying = { bed, voice }); this.setEnabled(false); this.trying = mine; this.changed();
    const stop = (why = '') => { if (this.trying === mine) { this.trying = null; this.changed(); } return why; };
    for (const d of e.decks) if (d.playing) d.pause();
    const on = (t) => e.decks.slice(0, 2).find((d) => d.track === t), A = on(bed) || e.other(on(voice) || e.decks[1]), B = e.other(A);
    this.loading = true;
    try { for (const [d, t] of [[A, bed], [B, voice]]) if (d.track !== t) await this.loadDeck(d, t); } catch (x) { return stop(`Couldn't load a song: ${x.message}`); } finally { this.loading = false; }
    for (const d of [A, B]) if (d.parts.state === 'none' || d.parts.state === 'error') this.split(d);
    for (;;) {
      if (this.trying !== mine || A.track !== bed || B.track !== voice || A.playing || B.playing) return stop();
      if ([A, B].every((d) => d.parts.state === 'ready')) break;
      const bad = [A, B].find((d) => ['error', 'missing'].includes(d.parts.state)); if (bad) return stop(`Couldn't split “${bad.track.title}”`);
      await this.sleep(150);
    }
    if (plan.type === 'mashup') { const o = plan.over === 'from' ? A : B, D = this.vocalDeck(); this.guest.stop(); await this.guest.want(o); for (let i = 0; i < 60 && D && D.track === o.track && D.parts.state === 'working'; i++) await this.sleep(150); if (this.trying !== mine || A.track !== bed || B.track !== voice) return stop(); }
    for (const d of [A, B]) { this.reset(d); for (const k of ['vocals', 'inst', 'beats']) { d.set(k, 1, 'auto'); d.set(k + '.on', true, 'auto'); } d.region(null); }
    A.sync = B.sync = false; A.set('tempo', 1, 'auto'); A.set('semis', 0, 'auto'); B.set('tempo', plan.tempo, 'auto'); B.set('semis', plan.shift, 'auto'); B.seek(Math.max(0, plan.inPos));
    e.setCross(A.id ? 1 : -1, 'auto');
    Object.assign(this, { enabled: true, trial: true, trying: null, error: null, phase: 'play', cur: A, next: B, plan: { ...plan }, chosenByUser: true, glideFrom: null });
    this.startedAt = Math.max(0, plan.start - (4 * 240) / bed.a.bpm); A.play({ pos: this.startedAt }); this.changed();
    return '';
  }

  /** Let you hear one song's voice over another, from eight bars before it comes in; then Auto DJ carries on. Two steps, so that you press play when all is ready. */
  async readyMix(from, to) { // the same for a mix from one song into another, from eight bars before the new one comes in
    const e = this.engine, [A, B] = e.decks; this.setEnabled(false); for (const d of e.decks) if (d.playing) d.pause(); this.vocalDeck()?.eject();
    this.loading = true; try { for (const [d, t] of [[A, from], [B, to]]) { this.reset(d); await this.loadDeck(d, t); } } finally { this.loading = false; } for (const d of [A, B]) await this.whole(d);
    const p = planMix({ from, to, ...this.opts, now: from.a.offset, tempo: 1, key: from.a.key, split: true }), pos = Math.max(0, p.start - (8 * 240) / from.a.bpm);
    return { plan: p, go: () => { e.setCross(-1, 'auto'); A.set('tempo', 1, 'auto'); A.play({ pos }); this.lookedAt = from.id; this.asked = from.id + '>' + to.id; this.setEnabled(true); this.next = B; this.chosenByUser = true; this.changed(); } };
  }
  /** Wait until a deck's song is split. */
  async whole(d) { for (let i = 0; i < 800; i++) { if (d.parts.state === 'ready') return; if (['error', 'missing'].includes(d.parts.state)) break; await this.sleep(150); } throw new Error(`couldn't split “${d.track?.title}”`); }
  async readyOver(bed, voice) {
    const e = this.engine, A = e.decks[0], ready = (d) => this.whole(d);
    this.setEnabled(false); for (const d of e.decks) if (d.playing) d.pause(); this.vocalDeck()?.eject();
    this.loading = true; try { await this.loadDeck(A, bed); } finally { this.loading = false; } await ready(A);
    const plan = planFeature({ bed, voice, now: bed.a.offset + 8 * (240 / bed.a.bpm), until: bed.a.outro, matchKey: this.opts.matchKey }); if (!plan) throw new Error('that voice has no good place in this song');
    if (!this.vocalDeck() || !(await this.feature.set(A, voice, plan))) throw new Error('the vocal deck is not free'); const p = this.feature.plan; this.feature.plan = null; await ready(this.vocalDeck());
    return () => { e.setCross(-1, 'auto'); A.set('tempo', 1, 'auto'); A.play({ pos: Math.max(0, plan.at - (8 * 240) / bed.a.bpm) }); this.lookedAt = bed.id; this.setEnabled(true); this.feature.plan = p; this.feature.phase = 'wait'; this.startedAt = A.time(); this.changed(); };
  }

  setEnabled(on) {
    this.trial = false; this.trying = null; if (!on) this.feature.stop();
    this.enabled = on;
    this.error = null;
    if (on) {
      const [a, b] = this.engine.decks;
      this.cur = a.playing && b.playing ? (this.engine.cross <= 0 ? a : b) : a.playing ? a : b.playing ? b : null;
      this.phase = 'idle'; this.next = this.plan = null;
      if (this.cur) { this.startedAt = this.cur.time(); this.phase = 'play'; this.remember(this.cur.track); if (this.cur.track.a) { this.rep = null; this.count(true); } } // you were playing it: what came before has been heard
    } else {
      if (this.phase === 'mix') this.next.sync = false;
      this.guest.release();
      this.phase = 'idle'; this.plan = null;
    }
    this.changed();
  }
  remember(t) { this.played = [...this.played.filter((id) => id !== t.id), t.id]; this.recent.set(t.id, Date.now()); }
  get canSkip() { return this.enabled && !this.trial && this.phase === 'play' && !!this.next?.track && !this.loading && !this.choosing; }
  /** Not this one: drop the song lined up next and choose another. */
  skip() {
    if (!this.canSkip) return null;
    const t = this.next.track; this.passed.add(t.id); this.next = this.plan = null; this.chosenByUser = false; this.changed(); return t;
  }

  setOption(k, v) { this.opts[k] = v; this.replan(); this.changed(); }
  /** More is known about a song now (split, or its words read): use it, unless the mix is about to start. */
  learned(track) { const c = this.cur; if (this.phase === 'play' && this.plan && !this.plan.asap && [c, this.next].some((d) => d?.track === track) && this.plan.start - c.time() > 8) this.replan(); }
  /** Rebuild the plan after a change to the queue, a marker, the grid or the settings. */
  replan(repick = false) {
    if (this.phase !== 'play' || this.trial) return;
    if (repick && !this.chosenByUser) this.next = null;
    this.plan = null;
  }

  /** The next song: yours from the queue, else the best fit. Takes a breath now and then, so a big library doesn't stall the screen. */
  async pick() {
    this.fromQueue = true;
    while (this.queue.length) { const t = this.library.get(this.queue.shift()); if (t?.a) return t; }
    this.fromQueue = false;
    const long = this.library.tracks.filter((t) => t.a && t.a.duration >= SAMPLE), mine = long.filter((t) => !this.out(t)), songs = mine.length > 1 ? mine : long, past = [...this.played].reverse().findIndex((id) => this.always.has(id)), whole = songs.filter((t) => !partial(t)); // never a drum hit, an acapella or a stem as a song
    const wanted = (t) => this.always.has(t.id) && dropsOf(t).length > 0, dropping = whole.filter((t) => leaving(t)?.ok || wanted(t)); // no second drop, or no 64 beats of it before the song is over: such a song only plays when you ask for it
    // Drops and voices are only known for sure once a song has been analysed; before that the second drop is a guess, and wrong for one song in four. So those go first, while enough of them have rested.
    const sure = dropping.filter((t) => t.map?.k && leaving(t)?.ok), since0 = Date.now() - RECENT, rest0 = sure.filter((t) => !this.played.includes(t.id) && !this.passed.has(t.id) && !(this.recent.get(t.id) > since0)), base = rest0.length >= ENOUGH ? sure : dropping;
    const now = this.cur?.track, beats = (t) => !now || t === now || (!unsure(t) && !unsure(now) && sameTempo(this.cur.bpm, t.a.bpm, REACH)), cued = now?.a && leaving(now) ? base.filter((t) => t === now || (beats(t) && onCue(now, t))) : []; // songs that can start 32 beats into this one's second drop go first
    // Nothing you heard lately or skipped, nor another copy, remix or edit of it. Only when that leaves nothing, loosen up step by step.
    const heard = new Set(this.played), late = Date.now() - RECENT, gone = new Set([...heard, ...this.passed, ...[...this.recent].filter(([, at]) => at > late).map(([id]) => id)]), old = [...gone].map((id) => this.library.get(id)).filter(Boolean);
    // Hard rule (the user's): only songs whose beats can be matched, 85 with 170 too. Another tempo only once there is none of those left.
    const left = (t) => t !== now && !gone.has(t.id) && !this.skipped.has(t.id), match = [base, dropping].map((l) => l.filter(beats)).find((l) => l.some(left));
    // An 85 BPM song in a faster set: one or two of those, then back up to where the set was. A set that began down there stays there while it has songs.
    const run = [...this.played].reverse().map((id) => this.library.get(id)).filter((t) => t?.a), n = run.findIndex((t) => !slow(t)), home = slow(now) && n > 0 ? run[n].a.bpm : null, goUp = home && (n > 1 || this.rand() < 0.5) ? base.filter((t) => left(t) && climbable(now, t)) : [], rise = goUp.length > 0;
    const ready = rise ? goUp : cued.filter((t) => base !== sure || rest0.includes(t)).length > (base === sure ? 5 : 20) ? cued : match || (base.length > 1 ? base : whole.length > 1 ? whole : songs);
    const free = ready.filter((t) => t !== now && !gone.has(t.id) && !this.skipped.has(t.id)); let pool = [], rest = performance.now();
    for (const t of free) { if (!(now && twins(t, now)) && !old.some((o) => twins(t, o))) pool.push(t); if (performance.now() - rest > 6) { await this.sleep(0); rest = performance.now(); } }
    if (!pool.length) pool = free;
    const spare = pool.filter((t) => !t.copyOf); if (spare.length) pool = spare; // of a song you have twice, only the best copy
    if (!pool.length) pool = ready.filter((t) => t !== now && !heard.has(t.id) && !this.passed.has(t.id));
    if (!pool.length) { this.played = now ? [now.id] : []; this.recent.clear(); if (now) this.recent.set(now.id, Date.now()); pool = ready.filter((t) => t !== now && !this.passed.has(t.id)); }
    if (!pool.length) { const last = [...this.passed].pop(); this.passed.clear(); pool = ready.filter((t) => t !== now); if (pool.length > 1) pool = pool.filter((t) => t.id !== last); }
    if (!pool.length) return null;
    const fresh = (t) => rested(this.recent.get(t.id));
    if (!now) { // to open with: a calm song, but not the same one every time
      pool.sort((a, b) => a.a.energy - b.a.energy); if (!this.opts.variety) return pool[0];
      const calm = pool[Math.floor(pool.length * 0.3)].a.energy; return draw(pool.filter((t) => t.a.energy <= calm), fresh, this.rand());
    }
    const { key } = this.cur, bpm = rise ? home : this.cur.bpm;
    // The songs you asked for: one of them after every few others, if its beats can be matched it can be sped up into (the tempo lift), or it is an 85 BPM song (an echo out leads down to it). The rest of the time they are picked like any other.
    if (!rise && this.always.size && (past < 0 ? this.played.length >= 3 : past >= 4)) { const asked = whole.filter((t) => wanted(t) && left(t) && (beats(t) || planMix({ ...this.opts, style: 'auto', from: now, to: t, now: this.cur.time(), tempo: this.cur.p.tempo, key, startedAt: this.startedAt }).type === 'lift' || (slow(t) && !slow(now)))); if (asked.length) return asked.sort((a, b) => matchScore(now, bpm, key, a) - matchScore(now, bpm, key, b))[0]; }
    const scored = []; let since = performance.now();
    for (const t of pool) {
      const s = this.opts.style === 'mashup' ? mashScore(now, bpm, key, t, { matchKey: this.opts.matchKey }) : matchScore(now, bpm, key, t);
      scored.push([s, t]);
      if (performance.now() - since > 6) { await this.sleep(0); since = performance.now(); }
    }
    scored.sort((a, b) => a[0] - b[0]);
    if (this.opts.variety && scored.length > 1) { // any of the best few, as long as it is as well in key as the best one: most often one you haven't heard for a while
      const fit = (t) => { const s = this.opts.matchKey ? keyShift(t.a.key, key) : 0; return keyDistance(transpose(t.a.key, s), key); }, top = scored[0], most = Math.max(1, fit(top[1]));
      const good = scored.slice(0, 60).filter(([s, t]) => s <= top[0] + (t.map?.tv && t.words ? 2.2 : 1.5) && fit(t) <= most), order = [];
      while (good.length) { const x = draw(good, ([s, t]) => Math.exp((top[0] - s) / 0.8) * fresh(t) * (t.map?.tv && t.words ? 2.5 : 1) * (this.pairs.has(now.id + '>' + t.id) ? 0.2 : 1), this.rand()); order.push(x); good.splice(good.indexOf(x), 1); }
      scored.unshift(...order);
    }
    for (const [, t] of scored) if (!(await this.soundsLike(t, [now, ...old]))) return t;
    return scored[0][1];
  }
  always = new Set(); // songs you asked for by name: played although they have one drop or an odd tempo
  never = new Set(); // songs you don't want to hear: neither played nor sung, unless you put one in the queue yourself
  out(t) { return t.artist === 'Demo' || this.never.has(t.id) || (t.copyOf && this.never.has(t.copyOf)); }
  outlines = new Map();
  async outlineOf(t) {
    if (!this.outlines.has(t.id)) { const p = await this.library.peaks?.(t).catch(() => null); this.outlines.set(t.id, p?.[0]?.length ? outline(p) : null); }
    return this.outlines.get(t.id);
  }
  /** Is `t` the same recording as one of these, under another name? */
  async soundsLike(t, others) {
    for (const o of others) {
      if (o === t || !o.a || Math.abs(t.a.bpm / o.a.bpm - 1) > 0.004) continue; // a copy has the same tempo
      const a = await this.outlineOf(t), b = await this.outlineOf(o); if (a && b && alike(a, b) >= SAME) return true;
      await this.sleep(0);
    }
    return false;
  }

  async choose() { this.choosing = true; try { return await this.pick(); } finally { this.choosing = false; } }

  async prepare(deck, track) {
    this.loading = true;
    try {
      this.reset(deck);
      await this.loadDeck(deck, track);
      return true;
    } catch (e) {
      this.error = `Couldn't load ${track.title}: ${e.message}`;
      this.remember(track);
      return false;
    } finally { this.loading = false; }
  }

  adopt(deck) { // you loaded a deck yourself: mix that in next
    if (!this.enabled || this.phase !== 'play') return;
    this.next = deck; this.plan = null; this.chosenByUser = true; this.changed();
  }

  reset(deck) { for (const k of ['trim', 'lo', 'mid', 'hi', 'filter', 'vol', ...Object.keys(EFFECTS)]) if (deck.p[k] !== DEFAULTS[k]) deck.set(k, DEFAULTS[k], 'auto'); }

  /** How to mix these two: not always the same way. Once chosen it stays, unless more is known about the songs. */
  wayFor(o) {
    const pairKey = o.from.id + '>' + o.to.id; if (!this.opts.variety || this.asked === pairKey) { this.way = null; return planMix(o); }
    const ways = waysOf(o, planMix, follows), known = [pairKey, o.style, o.bars, o.maxPlay, o.split, !!o.from.map?.tv, !!o.to.map?.tv, !!o.to.words].join(), same = this.way?.known === known && ways.filter((w) => w.key === this.way.key);
    const w = same?.length ? same.reduce((a, b) => (Math.abs(b.plan.start - this.way.start) + Math.abs(b.plan.inPos - this.way.inPos) < Math.abs(a.plan.start - this.way.start) + Math.abs(a.plan.inPos - this.way.inPos) ? b : a)) : chooseWay(ways, this.ways, this.pairs.get(pairKey), this.rand());
    this.way = { known, pairKey, key: w.key, move: w.move, start: w.plan.start, inPos: w.plan.inPos }; return { ...w.plan };
  }
  makePlan(asap = false) {
    const c = this.cur, n = this.next;
    const split = [c, n].every((d) => d.parts.state === 'ready'), style = this.opts.style === 'mashup' && !split ? 'auto' : this.opts.style;
    const w = c.track.mixOut == null && leaving(c.track);
    this.plan = this.wayFor({ from: c.track, to: n.track, now: c.time(), tempo: c.p.tempo, key: c.key, ...this.opts, ...(w && { maxPlay: 0 }), style, startedAt: this.startedAt, asap, split }); this.plan.asap = asap;
    if (style !== this.opts.style) { const bad = [c, n].map((d) => d.parts).find((p) => ['error', 'missing'].includes(p.state)); this.plan.why = bad ? 'a song could not be split' : 'the songs are still being split'; }
    // No mashup in this pair: with time to spare, try another song, unless you chose this one.
    if (this.plan.why && style === 'mashup' && !asap && !this.chosenByUser && !this.fromQueue && this.skipped.size < 3 && (this.plan.start - c.time()) / c.p.tempo > 75) { this.skipped.add(n.track.id); this.next = this.plan = null; this.changed(); return; }
    n.set('tempo', this.plan.tempo, 'auto'); n.set('semis', this.plan.shift, 'auto');
    n.seek(Math.max(0, this.plan.inPos));
    this.changed();
  }
  mixNow() { if (this.enabled && this.phase === 'play' && this.next?.track && !this.loading) { this.pressed = true; this.makePlan(true); } }

  async tick() {
    if (this.loading || this.choosing) return;
    const e = this.engine;
    if (this.trial && this.phase !== 'mix' && !(this.phase === 'play' && this.plan && this.next?.track && this.cur.playing && !e.other(this.cur).playing)) return this.setEnabled(false); // you took over: the preview ends there
    if (this.phase === 'idle') {
      const t = await this.choose();
      if (!t || !this.enabled || this.phase !== 'idle') return;
      const deck = e.decks[0].playing ? e.decks[1] : e.decks[0];
      if (!(await this.prepare(deck, t)) || !this.enabled) return;
      this.cur = deck; this.next = null; this.plan = null; this.phase = 'play'; this.startedAt = t.mixIn ?? t.a.mixIn;
      e.setCross(deck.id ? 1 : -1, 'auto');
      deck.play({ pos: this.startedAt });
      this.remember(t); this.changed();
      return;
    }
    if (this.phase === 'play') return this.whilePlaying();
    this.whileMixing();
  }

  /** Look for a voice again? When the last one wasn't ready in time, or it is done and there is room for a second one. */
  again(c) {
    const l = this.looks, f = this.feature; if (!l || l.id !== c.track.id || l.n >= 6) return false;
    if (f.missed) { l.sung = Math.max(0, l.sung - 1); l.after = 0; return true; }
    return l.sung < 2 && c.time() - l.at > 20;
  }
  voices = async () => new Set();
  /** Is there a song whose voice would sound good over the one playing? Then line it up on the vocal deck, once the song has been split. */
  async lookForVoice() {
    const c = this.cur, t = c.track, f = this.feature; if (!this.opts.feature || !(this.opts.mash || this.opts.style === 'mashup') || this.trial || this.looking || (this.lookedAt === t.id && !this.again(c)) || !['auto', 'mashup'].includes(this.opts.style) || !this.plan || this.plan.asap || c.parts.state !== 'ready' || !t.map?.tv || !f.free() || this.guest.active || this.guest.loading) return;
    const room = (wait = 12) => ({ now: Math.max(c.time() + wait * c.p.tempo, this.lookedAt === t.id && this.looks?.after || 0), until: this.plan.start - (6 * 240) / c.grid.bpm }), stale = () => !this.enabled || this.cur !== c || c.track !== t || this.phase !== 'play' || !this.plan || !f.free();
    if (this.lookedAt !== t.id || this.looks?.id !== t.id) this.looks = { id: t.id, n: 0, sung: 0, after: 0 }; this.lookedAt = t.id; this.looking = true; f.missed = null; Object.assign(this.looks, { n: this.looks.n + 1, at: c.time() });
    try {
      const late = Date.now() - RECENT, next = this.next?.track, hand = await this.voices(), out = []; // `hand`: the songs whose voice can be sung at once. Any other is split first, which takes a minute or two
      const near = await voicesFor(t, this.library.tracks, { rest: () => this.sleep(0), avoid: (x) => (hand.size ? this.sung.slice(-Math.min(40, Math.ceil(hand.size / 2))) : this.sung).includes(x.id) || this.recent.get(x.id) > late || x === next || this.out(x) || (next && sameSong(x, next)) || (x.link && this.library.locked?.has(x.link)) });
      const ready = near.filter((x) => hand.has(x.track.id)), rest = near.filter((x) => !hand.has(x.track.id));
      for (const [list, wait] of [[ready.slice(0, 40), 12], [rest.slice(0, 16), 110]]) {
        for (const { track } of list) { if (stale()) return; const p = planFeature({ bed: t, voice: track, ...room(wait), tempo: c.p.tempo, key: c.key, matchKey: this.opts.matchKey }); if (p) out.push({ track, p }); await this.sleep(0); }
        if (out.length) break;
      }
      if (!out.length || stale()) return; const top = Math.max(...out.map((x) => x.p.score)), x = draw(out.filter((y) => y.p.score >= top - 6), (y) => Math.exp((y.p.score - top) / 4), this.rand());
      this.sung = [...this.sung, x.track.id].slice(-40); Object.assign(this.looks, { sung: this.looks.sung + 1, after: x.p.back + (16 * 240) / c.grid.bpm }); this.changed(); await f.set(c, x.track, x.p);
    } finally { this.looking = false; this.changed(); }
  }

  /** Counts how often each bar of the playing song has really been heard. A jump doesn't count. `past`: take what came before as heard. */
  count(past = false) {
    const c = this.cur, t = c.track, x = ((c.time() - c.grid.offset) * c.grid.bpm) / 240; if (this.rep?.id !== t.id) this.rep = { id: t.id, n: [], x };
    const r = this.rep, l = c.state.loop, d = x - r.x, was = r.x; r.x = x; if (past) for (let b = 0; b < x; b++) r.n[b] = 1;
    const add = (a, b) => { for (let k = Math.max(0, Math.floor(a)); k < b; k++) r.n[k] = (r.n[k] || 0) + Math.min(b, k + 1) - Math.max(a, k, 0); };
    if (d >= 0 && d < 2) add(was, x);
    else if (d < 0 && l) { const a = ((l.a / this.engine.ctx.sampleRate - c.grid.offset) * c.grid.bpm) / 240, b = ((l.b / this.engine.ctx.sampleRate - c.grid.offset) * c.grid.bpm) / 240; if (b - was + x - a < 2 && b >= was && x >= a) { add(was, b); add(a, x); } }
  }
  /** Bars of the second drop heard so far. */
  get heard() { const w = this.cur?.track && leaving(this.cur.track), r = this.rep; return w && r?.id === this.cur.track.id ? r.n.reduce((s, v, b) => s + (b >= w.second ? v || 0 : 0), 0) : 0; }
  async whilePlaying() {
    const c = this.cur, o = this.engine.other(c);
    if (!c.playing) {
      if (o.playing) { this.cur = o; this.next = this.plan = null; this.startedAt = o.time(); this.remember(o.track); this.changed(); }
      else if (c.time() >= c.duration - 0.05) { this.phase = 'idle'; this.changed(); } // ran out: start a fresh track
      return;
    }
    if (o.playing) { this.next = this.plan = null; return; } // you are mixing by hand: stay out of the way
    this.count();
    if (this.glideFrom && (this.opts.glide || this.glideFrom.climb) && !c.sync) {
      const p = ramp(beatAt(c.grid, c.time()), this.glideFrom.beat, this.glideFrom.beat + (this.glideFrom.climb || 32));
      if (c.p.tempo !== this.glideFrom.last) this.glideFrom = null; // you moved the tempo: keep yours
      else { c.set('tempo', this.glideFrom.tempo + (1 - this.glideFrom.tempo) * (this.glideFrom.climb ? p : ease(p)), 'auto'); this.glideFrom.last = c.p.tempo; if (p >= 1) this.glideFrom = null; }
      if (this.glideFrom?.climb) return; // what comes next is chosen once it is up to speed
    }
    if (!this.next) {
      const t = await this.choose();
      if (!t || !this.enabled || this.phase !== 'play' || this.cur !== c || o.playing) return;
      if (this.next) return; // you loaded something while I was looking
      this.chosenByUser = false;
      if (!(await this.prepare(o, t)) || !this.enabled || this.phase !== 'play') return;
      this.next = o; this.plan = null;
    }
    if (['mashup', 'vocal'].includes(this.opts.style)) for (const d of [c, this.next]) if (d.parts.state === 'none' && d.track.a.duration >= SAMPLE) this.split(d);
    if (!this.plan) this.makePlan();
    if (!this.plan) return;
    if (this.feature.active && this.plan.start - Math.max(c.time(), this.feature.plan.back) < 240 / c.grid.bpm) this.feature.stop(); // the next mix came closer
    this.lookForVoice();
    const n0 = this.next, plan = this.plan, now = this.engine.ctx.currentTime;
    const left = (plan.start - c.time(now)) / (c.state.rate || 1), beat = 60 / c.bpm;
    if (left < -0.5 && !c.state.free && !c.state.loop) { if (this.trial) this.setEnabled(false); else { this.plan = null; this.way = null; this.makePlan(); if (this.plan && this.plan.start < c.time()) this.makePlan(true); } return; } // you jumped past the planned start: plan again from here, by the same rules; at once only when there is no place left
    if (plan.type === 'echo' && this.opts.style !== 'echo' && !plan.into) { // the two can't overlap at all (tempos too far apart, or no room): no echo then, the old song sweeps away over its last two bars
      const r = ramp(-left, -8 * beat, -0.1 * beat); if (r > 0 || this.sweeping) { this.auto(c, 'filter', 0.6 * ease(r)); this.auto(c, 'vol', (1 - ramp(r, 0.3, 1)) ** 0.7); this.sweeping = r > 0; }
    } else if (plan.type === 'echo' && left < 4 * beat && !c.p.echo) { this.auto(c, 'echo.beats', 0.75); this.auto(c, 'echo.amt', 0.7); this.auto(c, 'echo', true); }
    if (plan.type === 'mashup' && left < 90) this.guest.want(plan.over === 'from' ? c : n0);
    const home = c.id ? 1 : -1; // if you left the crossfader part-way, slide it back before the next track enters
    if (left < 8 * beat && this.engine.cross !== home) { const gap = home - this.engine.cross; this.engine.setCross(Math.abs(gap) < 0.02 ? home : this.engine.cross + gap * 0.04, 'auto'); }
    if (left < 0.15 && !c.state.loop && !c.state.free && !c.rolling) {
      this.note?.({ mix: c.track.title, into: n0.track.title, how: plan.touch || (plan.type === 'echo' && this.opts.style !== 'echo' && !plan.into ? 'gap' : plan.type), heard: leaving(c.track) ? Math.round((this.heard + heardFrom(plan, c.track.a) - this.rep.x) * 10) / 10 : 'no drop', bar: Math.round(this.rep.x), drop: leaving(c.track)?.second ?? null, by: plan.asap ? (this.pressed ? 'mix now' : 'late') : 'plan' }); this.pressed = false;
      const n = this.next, side = n.id ? 1 : -1;
      if (plan.type !== 'echo') { n.set('tempo', plan.type === 'climb' ? c.bpm / 2 / n.grid.bpm : matchRatio(n.grid.bpm, c.bpm), 'auto'); }
      this.held.clear(); this.phase = 'mix'; this.glideFrom = null; this.x0 = this.engine.cross; this.x1 = side;
      if (['mashup', 'bass', 'filter', 'climb'].includes(plan.type)) this.mash(0);
      if (plan.type === 'lift') { plan.from = c.p.tempo; plan.to = c.p.tempo / matchRatio(n.grid.bpm, c.bpm); }
      const from = { at: now + Math.max(0, left) + Math.max(0, -plan.inPos) / n.p.tempo, pos: Math.max(0, plan.inPos) + Math.max(0, -left) * n.p.tempo }; // a file can start just after its first bar line
      n.play(from);
      if (plan.type === 'mashup' && this.guest.ready(plan.over === 'from' ? c : n)) { // the voice goes on the vocal deck
        const at = now + Math.max(0, left);
        if (plan.over === 'from') this.guest.start(c, { at, pos: c.time(at), share: 0, voice: 1, by: plan.start + (0.8 * 240) / c.grid.bpm }); else this.guest.start(n, from);
      }
      n.half = plan.type === 'climb'; n.sync = plan.type !== 'echo';
      this.changed();
    }
  }

  /** Set every control for this point of a mashup or a blend. */
  mash(x) {
    const s = this.plan.type === 'mashup' ? mashupAt(this.plan, x) : blendAt(this.plan, x);
    if (s.from.reverb && !this.cur.p.reverb) this.auto(this.cur, 'reverb.amt', 0.35);
    for (const [d, set] of [[this.cur, s.from], [this.next, s.to]]) for (const k in set) this.auto(d, k, k === 'vocals' && this.guest.owner === d ? this.guest.sing(set[k]) : set[k]);
    this.crossTo(this.x0 + (this.x1 - this.x0) * s.cross);
  }
  auto(deck, name, v) { if (!this.held.has(deck.id + name) && deck.p[name] !== v) deck.set(name, v, 'auto'); }
  crossTo(x) { if (!this.held.has('cross')) this.engine.setCross(x, 'auto'); }

  whileMixing() {
    const { cur: c, next: n, plan } = this;
    if (n.state.pending) return;
    if (!n.playing) { if (!c.playing) return; this.finish(true); return; } // you stopped the new track: carry on with the old
    const total = plan.type === 'mashup' ? lengthOf(plan) : plan.bars, p = clamp((n.time() - plan.inPos) / ((total * 4 * 60) / n.grid.bpm), 0, 1);
    this.progress = p;
    const mix = (x) => this.crossTo(this.x0 + (this.x1 - this.x0) * x);
    if (plan.type === 'mashup') {
      if (plan.jump && p * total >= plan.jump.at) { const by = (plan.jump.bars * 240) / n.grid.bpm; plan.jump = null; plan.inPos += by; n.seek(n.time() + by); return; } // unheard: on to its next verse
      this.mash(p * total);
    }
    else if (plan.type === 'lift') {
      const s = liftAt(p, plan.bars, plan.blend);
      this.auto(c, 'tempo', plan.from + (plan.to - plan.from) * s.speed); this.auto(c, 'trim', s.trim); // the new song follows, locked to the beat
      if ((1 - p) * total * 240 < 0.02 * n.grid.bpm) { this.finish(false); return; } // all the new song, on the beat
      mix(s.cross);
    }
    else if (plan.type === 'echo') {
      this.auto(c, 'vol', 0); // the echo tail keeps ringing
      mix(1 - 0.35 * (1 - ramp(p, 0.1, 0.9)));
      if (p > 0.6) this.auto(c, 'echo', false);
    } else this.mash(p * total);
    if (p >= 1) this.finish(false);
  }

  finish(keepOld) {
    const climbed = !keepOld && this.plan.type === 'climb';
    const [stay, go] = keepOld ? [this.cur, this.next] : [this.next, this.cur];
    if (this.guest.owner === go) this.guest.stop();
    if (go.playing) go.pause();
    go.sync = stay.sync = false; stay.pushRate();
    if (this.plan.type === 'lift' && !keepOld && Math.abs(stay.p.tempo - 1) < 0.002) stay.set('tempo', 1, 'auto');
    for (const k of [...(['mashup', 'bass', 'filter', 'climb'].includes(this.plan.type) ? ['trim'] : []), 'lo', 'mid', 'hi', 'filter', 'vol', 'echo', 'reverb']) this.auto(stay, k, DEFAULTS[k]);
    this.reset(go);
    if (this.plan.type === 'mashup' || this.plan.hush) for (const k of ['vocals', 'inst', 'beats']) { this.auto(stay, k, k === 'vocals' && this.guest.owner === stay ? this.guest.sing(1) : 1); go.set(k, 1, 'auto'); }
    if (this.guest.owner) this.guest.mirror(); this.guest.release(); // back to its own deck between two lines
    this.crossTo(stay.id ? 1 : -1);
    this.cur = stay; this.next = this.plan = null; this.phase = 'play'; this.chosenByUser = false; this.held.clear();
    this.skipped.clear();
    if (!keepOld && this.way) { const w = this.way; this.ways = [...this.ways, [w.key, w.move]].slice(-6); this.pairs.delete(w.pairKey); this.pairs.set(w.pairKey, w.key); if (this.pairs.size > 400) this.pairs.delete(this.pairs.keys().next().value); }
    this.way = null;
    if (!keepOld) { this.startedAt = stay.time(); this.remember(stay.track); }
    this.glideFrom = stay.p.tempo !== 1 ? { beat: beatAt(stay.grid, stay.time()), tempo: stay.p.tempo, last: stay.p.tempo, ...(climbed && { climb: climbBeats(stay.bpm, stay.grid.bpm) }) } : null;
    if (this.trial) this.setEnabled(false);
    this.changed();
  }
}
