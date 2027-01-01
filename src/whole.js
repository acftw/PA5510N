// Is this file a whole song, or only a voice or a single stem? Auto DJ must never play an acapella as if it were a song.
const VOICE = /acc?app?ell?a|vocals?[ _-]*only|isolated[ _-]*vocals?|[[(]vocals?[\])]|[ _-]vocals$/i, STEM = /\bstems?\b/i;
export const THIN = 0.27; // measured on 637 files: voices and stems have 0.00 to 0.26 as much low end as middle, whole songs nearly always over 0.3
const high = (x) => x.sort((a, b) => a - b)[Math.floor(x.length * 0.75)] || 0;
/** How strong the low end is next to the middle, from the stored waveform, in the fuller parts of the file. */
export function bassOf(peaks, rate = 150) {
  const w = rate * 2, n = Math.floor(peaks[0].length / w), lane = (p) => [...Array(n).keys()].map((i) => { let s = 0; for (let j = i * w; j < (i + 1) * w; j += 3) s += p[j]; return s / Math.ceil(w / 3); });
  return Math.round((high(lane(peaks[0])) / (high(lane(peaks[1])) + 1)) * 100) / 100;
}
const memo = new WeakMap();
/** Once split we know for sure: hardly anything but singing in it. */
function onlySung(map) { if (!memo.has(map)) { const sum = (x) => { let s = 0; for (const v of x) s += v * v; return s; }; memo.set(map, sum(map.v) > 4 * (sum(map.m) + sum(map.d) + 1)); } return memo.get(map); }
const name = (t) => `${t.title || ''} ${(t.file || '').replace(/\.[^.]+$/, '')}`.trim().replace(/%5B/gi, '[').replace(/%5D/gi, ']').replace(/%28/g, '(').replace(/%29/g, ')').replace(/%20/g, ' ');
/** '' for a whole song, 'voice' for an acapella, 'part' for something else that isn't a song by itself. */
export function partial(t) {
  if (VOICE.test(name(t)) || VOICE.test(t.title || '') || (t.map?.v && t.map.m && onlySung(t.map))) return 'voice';
  return STEM.test(name(t)) || (t.a?.bass != null && t.a.bass < THIN) ? 'part' : '';
}
