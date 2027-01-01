// Variety: so that two evenings, or two mixes in a row, don't go the same way. Only between choices that already fit.
import { think } from './brain.js';
import { breakBars, buildBars } from './settle.js';
import { switches } from './feel.js';
import { leaving, cuesOf } from './leave.js';

/** One of `list` by weight. `r` is a number from 0 to 1. */
export function draw(list, weight, r) {
  const w = list.map((x) => Math.max(0, weight(x))), sum = w.reduce((s, v) => s + v, 0); let left = r * sum;
  for (let i = 0; i < list.length; i++) if ((left -= w[i]) < 0) return list[i];
  return list[list.length - 1];
}
/** 1 for a song you haven't heard for long, down to 0.15 for one played today. */
export const rested = (at, now = Date.now()) => (at == null ? 1 : 1 - 0.85 * Math.exp(-Math.max(0, now - at) / (3 * 864e5)));

const BEST = 0.5; // how often the usual way is taken when it wasn't used just now
const barAt = (t, a) => Math.round(((t - a.offset) * a.bpm) / 240);
/**
 * Every good way to go from one song to the next: [{ key, move, weight, plan }], the usual one first.
 * It can trade the lows slowly, pass through the filter or leave in an echo (`touch`), last longer or shorter, sweep the filter, leave after an earlier drop, bring the new song in at another of its sections, or be one of the vocal moves.
 * `plan(o)` is planMix, `follows` its buildup rule. Your own markers, a tempo lift, the way into and out of an 85 BPM song and "mix now" stay as they are.
 */
export function waysOf(o, plan, follows) {
  const { from, to, now, startedAt = 0, maxPlay = 0, asap, style = 'auto', split = true, bars = 16 } = o, usual = plan(o), out = [{ key: 'usual', move: usual.entry ? 'entry' : usual.type, weight: usual.type === 'echo' ? 0.2 : 1, plan: usual }];
  // The same moment, another hand-over: what happens with the lows, the filter and the echo.
  const touches = () => {
    if (style !== 'auto' || !['bass', 'filter'].includes(usual.type) || usual.hush?.on > usual.bars - 1) return;
    for (const [touch, weight] of [['lows', usual.clash <= 2 ? 1 : 0], ['pass', 0.9], ['wash', usual.sung ? 0.8 : 0]]) if (weight) out.push({ key: touch, move: touch, weight, plan: { ...usual, touch } });
  };
  // The user's rule: when somebody sings during the transition, half the time it ends in an echo out (`half`). For those songs only, and only when the new song comes in at its time, 64 beats
  // into the second drop. Two voices that would clash and can't be taken out yet are kept apart by a filter pass the other times.
  if (style === 'auto' && ['bass', 'filter'].includes(usual.type) && !usual.last && from.mixOut == null && to.mixIn == null) {
    if (usual.sung && usual.spot) out.push({ key: 'echo', move: 'echo', weight: 0, half: true, plan: { ...usual, touch: 'echo', ...(usual.touch && { apart: true }) } });
    if (usual.touch) { out[0].key = out[0].move = usual.touch; return out; }
  }
  if (asap && !usual.last && from.mixOut == null && to.mixIn == null) touches();
  if (usual.last || asap || from.mixOut != null || to.mixIn != null || usual.type === 'lift' || usual.type === 'climb' || usual.into || !['auto', 'bass', 'filter'].includes(style)) return out;
  if (style === 'auto' && o.mash !== false && split && !maxPlay && !switches(from.a, to.a)) for (const x of think(o)) if (x.score >= 60 && x.plan.start > now && (!usual.spot || x.plan.verse || x.plan.start + 240 / from.a.bpm > usual.start + (usual.pre * 240) / from.a.bpm)) out.push({ key: x.move, move: x.move, weight: x.score / 75, plan: x.plan });
  const g = from.a, h = to.a, near = usual.clash <= 2, types = style !== 'auto' ? [style] : near ? ['bass', 'filter'] : ['filter'], lengths = style === 'auto' ? [bars, bars / 2, bars * 2].filter((b) => b >= 8 && b <= 32) : [bars];
  // Leave as an earlier drop ends and the song breaks down, once it has played for 64 bars.
  const drops = buildBars(g).map(([, d]) => d), end = barAt(g.outro, g), off = leaving(from), leaves = [null, ...(maxPlay ? [] : breakBars(g).filter((b) => b >= barAt(startedAt, g) + 64 && b <= end - 16 && (!off || (b >= off.from && b <= off.to)) && (off || drops.some((d) => d < b && b - d <= 40))))]; if (usual.spot) leaves.length = 1; // it comes in with the second drop: that is the way to do it
  // Every song comes in on its first beat, or now and then on its vocals (the user's rule): nowhere else.
  const lands = [null, ...cuesOf(to).slice(1)];
  const seen = new Set([sig(usual)]);
  if (usual.spot) for (const type of types) for (let spot = 0; spot < 9; spot++) { const p = plan({ ...o, style: type, spot }); if (!p?.spot || p.type !== type || seen.has(sig(p)) || !follows(p, from, to)) continue; seen.add(sig(p)); out.push({ key: `${type} ${p.spot}`, move: type, plan: p, weight: p.spot === usual.spot ? 1 : 0.7 }); }
  if (!usual.spot) for (const type of types) for (const n of lengths) for (const leave of leaves) for (const land of lands) {
    if (n === 32 && leave !== null) continue; // a long blend is for a long outro
    const p = plan({ ...o, style: type, bars: n, leave, land }); if (!p || p.type !== type || p.lost || seen.has(sig(p)) || !follows(p, from, to)) continue; seen.add(sig(p));
    out.push({ key: [type, p.bars, leave === null ? 'end' : 'early', land === null ? 'usual' : 'section'].join(' '), move: type, plan: p, weight: (type === 'filter' && near ? 0.5 : 1) * (p.bars === bars ? 1 : 0.6) * (leave === null ? 1 : 0.5) * (land === null ? 1 : 3) });
  }
  const many = {}; for (const x of out) many[x.key] = (many[x.key] || 0) + 1; for (const x of out) x.weight /= many[x.key]; // ten sections to come in on are not ten times as good
  // Many second-best ways together must not crowd out the best one: they share what it leaves them.
  const rest = out.slice(1).reduce((n, x) => n + x.weight, 0), most = (out[0].weight * (1 - BEST)) / BEST; if (out[0].move !== 'echo' && rest > most) for (const x of out.slice(1)) x.weight *= most / rest;
  touches();
  return out;
}
const sig = (p) => [p.type, p.touch || '', p.bars, p.start.toFixed(2), p.inPos.toFixed(2)].join();
/** Pick one way; a `half` one by the toss of a coin. `last`: the keys of the latest mixes, newest last; `before`: how this very pair went last time. */
export const choose = (all, last, before, r) => { const coin = all.find((w) => w.half), ways = coin ? all.filter((w) => w !== coin) : all; if (coin) { if (r < 0.5) return coin; r = (r - 0.5) * 2; } return draw(ways, (w) => last.slice(-4).reduce((x, [k, m]) => x * (k === w.key ? 0.3 : m === w.move ? 0.8 : 1), w.weight) * (last.length && last[last.length - 1][1] === w.move ? 0.1 : 1) * (before === w.key ? 0.15 : 1), r); };
