// What kind of dance track is this? Told from its groove, because hardly any file says.
// Techno, tech house and bouncy house hit hard and leave gaps between the hits; progressive and festival tracks are a steady wall of sound.
// Checked on 236 songs by artists known for one or the other: about 85 in 100 come out right.
const spread = (x) => { const m = x.reduce((s, v) => s + v, 0) / x.length || 1; return Math.sqrt(x.reduce((s, v) => s + (v / m - 1) ** 2, 0) / x.length); };
/** Above 0 = punchy with gaps, below 0 = full and flowing. `level(band, t0, t1)` reads the waveform, `bars` are the times of the bars with a full low end. Null when there is too little to go on. */
export function feelOf(level, bars, bar) {
  if (bars.length < 24) return null;
  const beat = [0, 1, 2].map(() => new Array(8).fill(0)); for (const t of bars) for (let k = 0; k < 3; k++) for (let i = 0; i < 32; i++) beat[k][i % 8] += level(k, t + (i * bar) / 32, t + ((i + 1) * bar) / 32) / bars.length / 4;
  const [lo, mid, hi] = beat.map((b) => b.map((v) => v + 1)), sum = (x) => x.reduce((s, v) => s + v, 0);
  return Math.round((2.562 * spread(mid) + 2.355 * spread(hi) + 1.607 * spread(lo) - 0.125 * Math.log(sum(hi) / sum(lo)) - 0.227 * Math.log(sum(mid) / sum(lo)) - 2.474) * 100) / 100;
}
/** Going from one of these songs to the other changes the genre. */
export const switches = (a, b) => a?.feel != null && b?.feel != null && a.feel > 0 !== b.feel > 0 && Math.abs(a.feel - b.feel) > 1;
