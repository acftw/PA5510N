import { analyze } from './analysis.js';

onmessage = ({ data: { id, L, R, sr } }) => {
  try {
    const result = analyze(L, R || L, sr);
    postMessage({ id, result }, result.peaks.map((p) => p.buffer));
  } catch (e) {
    postMessage({ id, error: String(e.message || e) });
  }
};
