// Which two songs make a good mashup, which don't, and why.
import { clamp, fmtTime, keyDistance } from './music.js';
import { sectionsOf } from './structure.js';
import { barsOf, stretch, recipe, lineOf, balance, LEAD, HAND, MAX_STRETCH, MAX_SHIFT } from './mashup.js';
import { notesOf, harmony } from './harmony.js';

const memo = new WeakMap(), VOICE = { Chorus: 1, Vocal: 0.7, Verse: 0.65, Build: 0.6, Drop: 0.5 }, BED = { Drop: 1, Groove: 0.8, Chorus: 0.65, Vocal: 0.55, Verse: 0.5, Break: 0.35, Build: 0.35 };
/** What a song has to offer: stretches of singing, and stretches of music to sing over. */
export function offers(t) {
  const notes = notesOf(t), secs = notes && sectionsOf(t); if (!secs) return null;
  const sig = [t.a.bpm, t.a.offset, t.a.end, t.words?.length].join(), old = memo.get(t.map); if (old?.sig === sig) return old.out;
  const { sung, full, n } = barsOf(t), mean = (x, a, l) => { let s = 0; for (let i = a; i < a + l; i++) s += x[i] || 0; return s / l; };
  const voices = [], beds = [];
  for (const s of secs) {
    const len = s.bars >= 16 ? 16 : s.bars >= 8 ? 8 : 0; if (!len || s.bar < LEAD || s.bar + len + HAND > n) continue;
    const next = secs.find((x) => x.name === 'Drop' && x.bar > s.bar && (x.bar - s.bar) % 8 === 0 && x.bar - s.bar <= 16);
    if (VOICE[s.name] && mean(sung, s.bar, 8) >= 0.5 && mean(sung, s.bar, 2) >= 0.4) {
      const l = next && s.name !== 'Drop' ? next.bar - s.bar : len; // stop where its own drop hits
      const lands = !!next && s.name !== 'Drop', add = (bar, len, lands) => {
        if (len < 8 || mean(sung, bar, len) < 0.45 || mean(sung, bar, 2) < 0.4 || voices.some((v) => v.bar === bar && v.len === len)) return;
        voices.push({ name: s.name, bar, len, at: t.a.offset + (bar * 240) / t.a.bpm, lands, worth: Math.min(1, VOICE[s.name] + (lands ? 0.2 : 0)) - (len < 16 ? 0.05 : 0), ...lineOf(t, bar, len) });
      };
      add(s.bar, l, lands); if (l >= 16) { add(s.bar, 8, false); add(s.bar + 8, l - 8, lands); } // half of it may be the better half
    }
    if (BED[s.name] && mean(full, s.bar, 8) >= 0.35) beds.push({ name: s.name, bar: s.bar, len, at: s.at, worth: BED[s.name] });
  }
  const best = (x) => x.sort((a, b) => b.worth * (b.q ?? 1) - a.worth * (a.q ?? 1)).slice(0, 4), out = { notes, voices: best(voices), beds: best(beds) };
  memo.set(t.map, { sig, out }); return out;
}

const core = (s) => s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** Two files of one song (remixes, edits, copies) are not a mashup. */
const named = (a, b) => { const x = core(a.title), y = core(b.title); return !!x && !!y && (x === y || (Math.min(x.length, y.length) > 7 && (` ${x} `.includes(` ${y} `) || ` ${y} `.includes(` ${x} `)))); };
/** The song's own name, without the artist in front of it. */
const nameOf = (t) => core(t.title.split(/\s[-–—]\s/).pop());
/** Is one of these in the other: a mashup made with it, a remix, another edit? Then they don't follow each other. */
export function shares(a, b) {
  if (named(a, b)) return true; const all = (t) => ` ${t.title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ')} `, x = nameOf(a), y = nameOf(b);
  return (x.length > 5 && all(b).includes(` ${x} `)) || (y.length > 5 && all(a).includes(` ${y} `));
}
export function sameSong(a, b) {
  if (!(a.words?.length >= 30 && b.words?.length >= 30)) { // no words to compare: the same name counts, unless clearly by other people
    const p = core(a.artist || '').split(' ').filter((w) => w.length > 2), q = new Set(core(b.artist || '').split(' ')); return named(a, b) && (!p.length || q.size < 2 && q.has('') || p.some((w) => q.has(w)));
  }
  const grams = (t) => (t.grams?.n === t.words.length ? t.grams.s : (Object.defineProperty(t, 'grams', { configurable: true, enumerable: false, value: { n: t.words.length, s: new Set(t.words.slice(3).map((_, i) => t.words.slice(i, i + 4).map((w) => core(w[1])).join(' '))) } }), t.grams.s));
  const g = grams(a), k = grams(b); let c = 0; for (const s of g) if (k.has(s)) c++;
  return c > Math.min(g.size, k.size) * (named(a, b) ? 0.1 : 0.4);
}

export const GREAT = 85, GOOD = 75;
export const VERDICT = (s) => (s >= GREAT ? 'Great' : s >= GOOD ? 'Good' : s >= 60 ? 'Worth a try' : 'Avoid');
/**
 * Judge the voice of `voice` over the music of `bed`. Null if either isn't analysed yet, else
 * { score 0-100, verdict, why: [reasons], harmony, shift, part: { voice, bed }, bars } or { score: 0, verdict: 'Avoid', why } when it can't work.
 */
export function judge(bed, voice, { say = true } = {}) {
  const no = (w) => ({ score: 0, verdict: 'Avoid', why: [w], harmony: null });
  if (bed === voice || !bed.a || !voice.a) return null;
  const ratio = stretch(bed, voice), off = Math.abs(ratio - 1);
  if (off > MAX_STRETCH) return no(`Tempos are too far apart (${Math.round(voice.a.bpm)} and ${Math.round(bed.a.bpm)})`);
  const A = offers(bed), B = offers(voice); if (!A || !B) return null;
  if (!B.voices.length) return no('No long enough stretch of singing'); if (!A.beds.length) return no('No full stretch of music to sing over');
  if (sameSong(bed, voice)) return no('Another version of the same song');
  const tempo = 1 - (off / MAX_STRETCH) ** 1.4, energy = 1 - Math.min(1, Math.abs(bed.a.energy - voice.a.energy) / 5);
  let best = null;
  for (let s = -MAX_SHIFT; s <= MAX_SHIFT; s++) {
    const spots = []; let sum = 0;
    for (const v of B.voices) for (const m of A.beds) {
      if (v.lands && m.len < v.len) continue; // it would stop short of its own drop
      const bars = Math.min(v.len, m.len), h = harmony(B.notes, v.bar, A.notes, m.bar, bars, s); if (h !== null) { spots.push([v, m, bars, h]); sum += h; }
    }
    // With this many places to try, one will fit by luck. A real match holds wherever the two songs meet.
    for (const [v, m, bars, here] of spots) {
      const h = 0.4 * here + 0.6 * (sum / spots.length);
      let score = 50 * h + 20 * tempo + 20 * (v.worth * 0.6 + m.worth * 0.4) + 10 * energy - 5 * Math.abs(s); // moving a voice costs some of its natural sound
      if (h < 0.5) score *= 0.35 + h * 1.3;
      const { short } = balance(voice, v.bar, bed, m.bar, bars);
      score *= (0.5 + 0.5 * v.q) * (1 - 0.06 * Math.min(6, short)); // a broken line spoils a mashup however well the notes fit
      if (!best || score > best.score) best = { short, score, harmony: h, shift: s, part: { voice: v, bed: m }, bars };
    }
  }
  if (!best) return no('Too few clear notes to compare');
  best.score = Math.round(clamp(best.score, 0, 100)); best.verdict = VERDICT(best.score);
  if (say) {
    const h = best.harmony, { voice: v, bed: m } = best.part, pct = Math.abs(ratio - 1) * 100;
    best.why = [h >= 0.75 ? 'The voice fits the chords closely' : h >= 0.55 ? 'The voice fits the chords' : h >= 0.38 ? 'Some notes may rub' : 'The voice clashes with the chords',
      `${v.name === 'Vocal' ? 'Vocal' : v.name} (${fmtTime(v.at)}) over the ${m.name.toLowerCase()} (${fmtTime(m.at)})${v.lands && h >= 0.38 ? ', then its own drop' : ''}`,
      pct < 0.5 ? 'Same tempo' : `Voice ${pct.toFixed(pct < 2 ? 1 : 0)}% ${ratio > 1 ? 'faster' : 'slower'}`, ...(best.shift ? [`Key ${best.shift > 0 ? 'up' : 'down'} ${Math.abs(best.shift)}`] : []), ...v.faults, ...(best.short > 2 ? ['The voice is faint'] : []), ...(energy < 0.45 ? ['Very different energy'] : [])];
  }
  return best;
}
/** The plan Auto DJ performs for a judged pair. */
export const planOf = (bed, voice, j) => ({ ...recipe(bed, voice, { over: 'to', bars: j.bars, a: j.part.bed.bar, b: j.part.voice.bar, shift: j.shift, parts: [j.part.bed.name, j.part.voice.name] }), asap: true });

/** The better way round for two songs: { bed, voice, ...judgement }, or null when one isn't analysed. */
export function pair(x, y, opts) {
  const a = judge(x, y, opts), b = judge(y, x, opts);
  return !a && !b ? null : !b || (a && a.score >= b.score) ? { bed: x, voice: y, ...a } : { bed: y, voice: x, ...b };
}
/** Everything for one song, best first: { well, not }. `not` holds songs whose tempo and key look right on paper but don't work. `rest` is awaited now and then so the page can draw. */
export async function partners(t, tracks, rest = async () => {}) {
  const well = [], not = []; if (!offers(t)) return { well, not };
  let since = performance.now();
  for (const o of tracks) {
    if (o === t || !o.map?.tv) continue;
    const p = pair(t, o);
    if (p?.score >= 60) well.push({ track: o, ...p });
    else if (p && p.harmony !== null && keyDistance(t.a.key, o.a.key) <= 1) not.push({ track: o, ...p });
    if (performance.now() - since > 6) { await rest(); since = performance.now(); }
  }
  const seen = new Set(), once = (p) => { const k = copyOf(p.track); return !seen.has(k) && seen.add(k); }; // the same file twice is one suggestion
  return { well: well.sort((a, b) => b.score - a.score).filter(once), not: not.sort((a, b) => a.score - b.score).filter(once) };
}
const copyOf = (t) => core(t.title) + '|' + core(t.artist || '') + '|' + Math.round(t.a.duration);
/** Songs worth analysing next to go with `t`: close in tempo and in a matching key. A guess, going by numbers only. */
export function guesses(t, tracks, n = 8) {
  const out = [], seen = new Set();
  for (const o of tracks) {
    if (o === t || !o.a || (o.map?.tv && t.map?.tv) || o.studyError || o.a.duration < 90) continue;
    const off = Math.abs(stretch(t, o) - 1); if (off > MAX_STRETCH / 2 || keyDistance(t.a.key, o.a.key) > 1) continue;
    out.push({ track: o, off, cost: off * 60 + Math.abs(t.a.energy - o.a.energy) * 0.5 + keyDistance(t.a.key, o.a.key) * 0.3 });
  }
  return out.sort((a, b) => a.cost - b.cost).filter((p) => { const k = copyOf(p.track); return !seen.has(k) && !sameSong(t, p.track) && seen.add(k); }).slice(0, n);
}

/** Finds the best pairs in the whole library a little at a time, so nothing stalls. Call step() when idle. */
export class PairFinder {
  best = []; done = []; seen = new Set(); i = 0; j = 0;
  /** Works for up to `ms`; returns true while there is more to do. */
  step(tracks, ms = 5) {
    for (const t of tracks) if (t.map?.tv && !this.seen.has(t)) { this.seen.add(t); this.done.push(t); }
    const end = performance.now() + ms;
    while (this.i < this.done.length) {
      while (this.j < this.i) {
        const x = this.done[this.i], y = this.done[this.j++];
        for (const [bed, voice] of [[x, y], [y, x]]) { const r = judge(bed, voice, { say: false }); if (r?.score >= GOOD) this.add({ bed, voice, score: r.score }); }
        if (performance.now() > end) return true;
      }
      this.i++; this.j = 0;
    }
    return false;
  }
  add(p) { if (this.best.length >= 300 && p.score <= this.best[299].score) return; let k = this.best.findIndex((x) => x.score < p.score); if (k < 0) k = this.best.length; this.best.splice(k, 0, p); this.best.length = Math.min(this.best.length, 300); }
  /** The best pairs, no song more than twice, so one favourite doesn't fill the list. */
  top(n, tracks) { const c = new Map(), out = [], have = new Set(tracks); for (const p of this.best) { if (!have.has(p.bed) || !have.has(p.voice) || (c.get(p.bed) || 0) > 1 || (c.get(p.voice) || 0) > 1) continue; for (const t of [p.bed, p.voice]) c.set(t, (c.get(t) || 0) + 1); out.push(p); if (out.length >= n) break; } return out; }
}
