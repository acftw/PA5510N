// Auto DJ's own judgement: for two songs, weigh up every move learned from the user and say which is best, how good it is, and why.
import { clamp, keyDistance, transpose } from './music.js';
import { planVerse, planEntry, barsOf, lineOf, balance, stretch, reach, LEAD, MAX_STRETCH } from './mashup.js';
import { sectionsOf } from './structure.js';
import { notesOf, harmony } from './harmony.js';
import { sameSong } from './match.js';

const near = (from, to, tempo) => 1 - clamp(Math.abs(stretch(from, to, tempo) - 1) / MAX_STRETCH, 0, 1) ** 1.2;
/** How well the voice sits on the music, over the whole stretch, and how bad its worst 8 bars are. Null when the notes can't tell. */
function fit(voice, b, music, a, len, shift) {
  const V = notesOf(voice), M = notesOf(music); if (!V || !M) return null; const h = [];
  for (let i = 0; i + 8 <= len; i += 8) { const x = harmony(V, b + i, M, a + i, 8, shift); if (x !== null) h.push(x); }
  return h.length ? { mean: h.reduce((s, x) => s + x, 0) / h.length, low: Math.min(...h) } : null;
}
/** 1 when the words keep moving on, towards 0 when a few of them go round and round. */
function fresh(t, b, len) {
  const w = 240 / t.a.bpm, t0 = t.a.offset + b * w, said = t.words.filter(([x]) => x > t0 - 0.5 && x < t0 + len * w).map((x) => x[1].toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
  return said.length ? Math.min(1, new Set(said).size / said.length / 0.6) : 0;
}
/**
 * Every move that would work for these two, best first: [{ move, score 0-100, plan, why }]. Empty when they don't belong together.
 * Only for split songs whose words are known; anything else is a plain blend, which needs no judgement.
 */
export function think(o) {
  const { from, to, tempo = 1, key = from.a.key } = o, out = [];
  if (from === to || !from.map?.tv || !to.map?.tv || sameSong(from, to) || near(from, to, tempo) <= 0) return out;
  const A = barsOf(from), B = barsOf(to), moved = (((key.pc - from.a.key.pc) % 12) + 18) % 12 - 6, energy = 1 - Math.min(1, Math.abs(from.a.energy - to.a.energy) / 5);
  const verses = []; planVerse({ ...o, all: verses }); const entry = planEntry(o);
  for (const [move, base] of [...verses.map((p) => ['verse', p]), ...(entry ? [['entry', entry]] : [])]) {
    const a = Math.round((base.start - from.a.offset) / A.bar) + LEAD, b = Math.round((base.inPos - to.a.offset) / B.bar) + LEAD, len = base.entry || base.verse.drop;
    // The key names only suggest a shift. The notes themselves decide it.
    let best = null;
    for (const s of o.matchKey === false ? [0] : [0, 1, -1, 2, -2]) { const f = fit(to, b, from, a, len, s - moved); if (f) { const v = 0.7 * f.mean + 0.3 * f.low - 0.03 * Math.abs(s) + (s === base.shift ? 0.08 : 0); if (!best || v > best.v) best = { v, s, ...f }; } }
    if (!best || best.v < 0.15) continue; // it would clash
    const { q, faults } = lineOf(to, b, len), { short } = balance(to, b, from, a, len), clash = keyDistance(transpose(to.a.key, best.s), key), t = near(from, to, tempo);
    // Over mostly drums and bass there are few notes to agree with. The user's own favourite is like that, so matching keys count for something then.
    const notes = clash <= 1 ? Math.max(0.4, best.v) : best.v;
    const score = (45 * Math.min(1, notes) + 20 * t + 15 * (1 - Math.min(3, clash) / 3) + 10 * energy + 10) * (0.5 + 0.5 * q) * (0.75 + 0.25 * fresh(to, b, len)) * (1 - 0.06 * Math.min(6, short));
    const wait = move === 'verse' ? 1 - 0.1 * clamp((base.verse.back - len - 16) / 48, 0, 1) : 1; // better not to leave the new song waiting for minutes
    out.push({ move, score: Math.round(score * wait), plan: { ...base, shift: best.s, clash }, harmony: best.mean, low: best.low, at: { a, b, len }, why: [
      best.mean >= 0.75 ? 'the voice fits the chords closely' : best.mean >= 0.5 ? 'the voice fits the chords' : 'the voice mostly fits', clash <= 1 ? 'keys match' : 'keys are a step apart', Math.abs(stretch(from, to, tempo) - 1) < 0.005 ? 'same tempo' : 'close tempo', ...faults.map((f) => f.toLowerCase())] });
  }
  const best = new Map(); for (const x of out) if (!best.has(x.move) || x.score > best.get(x.move).score) best.set(x.move, x); // the best way to do each move
  return [...best.values()].sort((x, y) => y.score - x.score);
}
