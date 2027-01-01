// Which notes are sounding: 12 numbers (C, C sharp ... B) for every half second, for the voice and for the music behind it.
import { chromagram } from './analysis.js';
export const TONE = 0.5;

export function toneOf(x, sr) {
  const { rows, rate, lag } = chromagram(x, x, sr), n = Math.ceil(x.length / sr / TONE), out = new Uint8Array(n * 12), sum = new Float64Array(12);
  for (let i = 0; i < n; i++) {
    sum.fill(0); let c = 0;
    for (let f = Math.max(0, Math.round((i * TONE - lag) * rate)); f < Math.max((i + 1) * TONE - lag, 0) * rate && f < rows.length; f++, c++) for (let k = 0; k < 12; k++) sum[k] += rows[f][k];
    if (c) for (let k = 0; k < 12; k++) out[i * 12 + k] = Math.round((sum[k] / c) * 255);
  }
  return out;
}
/** Adds the notes to a map from mapParts: tv for the voice, ti for the instruments. */
export function addTones(map, L, R, parts, sr) {
  const n = L.length, x = new Float32Array(n), k = 1 / 32768;
  for (let i = 0; i < n; i++) x[i] = (parts[0][i] + parts[1][i]) * k * 0.5;
  map.tv = toneOf(x, sr);
  for (let i = 0; i < n; i++) x[i] = (L[i] + R[i]) * 0.5 - (parts[0][i] + parts[1][i] + parts[2][i] + parts[3][i]) * k * 0.5;
  map.ti = toneOf(x, sr);
  return map;
}
