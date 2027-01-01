// The number crunching around splitting, kept off the page so the screen never stops.
import { mapParts } from './mashup.js';
import { addTones } from './tone.js';

const int = (x, n) => { const o = new Int16Array(n); for (let i = 0, z = Math.min(n, x.length); i < z; i++) o[i] = Math.max(-1, Math.min(1, x[i])) * 32767; return o; };
const JOBS = {
  /** A stereo WAV with a voice to the splitter's own form, with nothing for the drums. */
  voice({ raw }) {
    const v = new DataView(raw); let at = 12, size = 0; while (at + 8 <= raw.byteLength) { size = v.getUint32(at + 4, true); if (v.getUint32(at) === 0x64617461) break; at += 8 + size + (size % 2); }
    const n = Math.floor(Math.min(size, raw.byteLength - at - 8) / 4), a = new Int16Array(raw.slice(at + 8, at + 8 + n * 4)), o = new Int16Array(n * 4); for (let i = 0; i < n; i++) { o[i] = a[2 * i]; o[n + i] = a[2 * i + 1]; } raw.transfer?.(0); return [{ raw: o.buffer }, [o.buffer]];
  },
  /** Two channels of sound to the 16-bit form the splitter wants. */
  pcm({ ch: [L, R] }) { const o = new Int16Array(L.length + R.length); o.set(int(L, L.length)); o.set(int(R, R.length), L.length); return [{ pcm: o }, [o.buffer]]; },
  /** The splitter's file to four channels of `floats`, for changing the rate. */
  open({ raw }) { const a = new Int16Array(raw), n = a.length / 4, ch = [0, 1, 2, 3].map((c) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = a[c * n + i] / 32768; return o; }); return [{ ch }, ch.map((c) => c.buffer)]; },
  /** Four channels exactly as long as the song, each in its own memory, and (with L, R) the map of what happens in them. */
  finish({ raw, ch, L, R, sr, length }) {
    const a = raw && new Int16Array(raw), n = a && a.length / 4;
    const out = [0, 1, 2, 3].map((c) => { if (!a) return int(ch[c], length); const o = new Int16Array(length); o.set(a.subarray(c * n, c * n + Math.min(n, length))); return o; }); raw?.transfer?.(0); // give it back now, not at the next clean-up
    return [{ ch: out, map: L && addTones(mapParts(L, R, out, sr), L, R, out, sr) }, out.map((c) => c.buffer)];
  },
};
onmessage = ({ data: { id, job, ...d } }) => { try { const [r, move] = JOBS[job](d); postMessage({ id, r }, move); } catch (e) { postMessage({ id, error: String(e.message || e) }); } };
