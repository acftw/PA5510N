import { analyze, pulseOf } from './analysis.js';

onmessage = ({ data: { id, L, R, sr, near, peaks, at } }) => {
  try {
    if (peaks) return postMessage({ id, result: pulseOf(peaks, at) }); // only how sure its tempo is
    const result = analyze(L, R || L, sr, near);
    postMessage({ id, result }, result.peaks.map((p) => p.buffer));
  } catch (e) {
    postMessage({ id, error: String(e.message || e) });
  }
};
