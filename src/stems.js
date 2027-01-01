// Vocals, instruments and beats for the track on a deck. The local server does the splitting and keeps the result.
import { sleep } from './sleep.js';
const RATE = 44100, api = (path, id, opt = {}) => fetch(`/api/stems${path}?id=${id}`, { ...opt, headers: { 'x-autodj': '1' } });
export const MAX_LENGTH = 16 * 60 - 5;

async function resample(channels, from, to, length) {
  if (from === to) return channels;
  const off = new OfflineAudioContext(channels.length, length, to), b = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate: from });
  channels.forEach((c, i) => b.copyToChannel(c, i));
  const s = new AudioBufferSourceNode(off, { buffer: b }); s.connect(off.destination); s.start();
  const r = await off.startRendering();
  return channels.map((_, i) => r.getChannelData(i));
}
let crew, jobs = 0; const waiting = new Map();
/** Hand heavy work to a worker. The arrays given are moved there, not copied. */
function work(job, data, move) {
  if (!crew) { crew = new Worker(new URL('./parts.worker.js', import.meta.url), { type: 'module' }); crew.onmessage = ({ data: { id, r, error } }) => { const p = waiting.get(id); waiting.delete(id); error ? p.no(new Error(error)) : p.ok(r); }; crew.onerror = (e) => { for (const p of waiting.values()) p.no(new Error(e.message || 'The worker stopped')); waiting.clear(); crew = null; }; }
  return new Promise((ok, no) => { waiting.set(++jobs, { ok, no }); crew.postMessage({ id: jobs, job, ...data }, move); });
}
/** Copies of a song's two channels, taken one at a time so the page can draw in between. */
export async function copies(buffer) { const L = buffer.getChannelData(0).slice(); await sleep(0); return [L, buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0).slice()]; }

/** The words of a split track as [[seconds, word], ...], or null if they can't be had. The server works them out once and keeps them. */
export async function listen(track, wanted = () => true) {
  let s = await (await api('/words', track.id, { method: 'POST' })).json();
  while (s.state === 'waiting' || s.state === 'working') { if (!wanted()) return null; await sleep(1000); s = await (await api('/words', track.id)).json(); }
  if (s.state === 'error') throw new Error(s.error);
  return s.state === 'ready' ? s.words : null;
}

/** The songs whose voice is at hand, so it can be sung over another song at once. */
export async function voicesAtHand() { try { const { voices, split } = await (await api('/voices', 'list')).json(); return new Set([...voices, ...split]); } catch { return new Set(); } }

const away = () => Object.assign(new Error('the PA5510N server is not running'), { wait: true });
/** Fetch the parts of a song as 16-bit [vocals L, R, drums L, R], as long as `buffer`. Splits it first when `make`. Null if stopped, unavailable or (without `make`) not split yet. */
async function partsOf(track, buffer, { make = true, voice = false, going = () => true, report = () => {}, tries = 2 } = {}) {
  let s = await (await api('', track.id)).json();
  const alone = voice && s.voice && s.state !== 'ready' && track.map?.tv; // only its voice is needed, and that was kept
  if (s.state !== 'ready' && !alone) {
    if (!s.available) { report({ state: 'missing' }); return null; }
    if (!make) return null;
    if (s.state === 'none' || s.state === 'error') {
      const n = Math.round((buffer.length * RATE) / buffer.sampleRate);
      const ch = buffer.sampleRate === RATE ? await copies(buffer) : await resample([buffer.getChannelData(0), buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0)], buffer.sampleRate, RATE, n).then((c) => c.map((x) => x.slice()));
      const { pcm } = await work('pcm', { ch }, ch.map((c) => c.buffer));
      s = await (await api('', track.id, { method: 'POST', body: pcm })).json();
    }
    while (s.state !== 'ready') {
      if (s.state === 'error') throw Object.assign(new Error(s.error), { wait: /disk space/.test(s.error) });
      if (!going()) return null; // the server finishes it anyway, ready for next time
      report({ state: 'working', progress: s.progress || 0 });
      await sleep(500);
      s = await (await api('', track.id)).json();
      if (s.state === 'none') { if (!tries) throw new Error('Splitting was interrupted'); return partsOf(track, buffer, { make, going, report, tries: tries - 1 }); } // the Mac slept and the job was dropped: ask again
    }
  }
  if (!going()) return null;
  const r = await api(alone ? '/voice' : '/file', track.id); if (!r.ok) throw new Error('The split file is missing');
  let raw = await r.arrayBuffer(), ch; if (alone) ({ raw } = await work('voice', { raw }, [raw])); const sr = buffer.sampleRate;
  if (sr !== RATE) { ch = (await work('open', { raw }, [raw])).ch; ch = (await resample(ch, RATE, sr, buffer.length)).map((c) => c.slice()); raw = null; }
  const [L, R] = track.map?.tv ? [] : await copies(buffer);
  const done = await work('finish', { raw, ch, L, R, sr, length: buffer.length }, [raw, ...(ch || []).map((c) => c.buffer), L?.buffer, R?.buffer].filter(Boolean));
  if (done.map) track.map = done.map;
  ch = done.ch;
  return ch;
}

/**
 * Get the parts of `track` ready on `deck`. Splits it first if needed (`make`), reporting progress on deck.parts.
 * deck.parts: { state: none | working | ready | error | missing, progress, error }
 */
export async function prepare(deck, track, buffer, make = true, voice = false) {
  const same = () => deck.track === track, tell = (parts) => { if (same()) { deck.parts = parts; deck.engine.emit('param', { deck, name: 'parts' }); } };
  if (['working', 'ready'].includes(deck.parts.state)) return;
  if (buffer.duration > MAX_LENGTH) return tell({ state: 'error', error: 'Tracks over 16 minutes are too long to split' });
  if (make) tell({ state: 'working', progress: 0 });
  try {
    const ch = await partsOf(track, buffer, { make, voice, going: same, report: tell });
    if (!ch || !same()) return;
    deck.setParts(ch);
    tell({ state: 'ready' });
  } catch (e) { tell({ state: 'error', error: e.message }); }
}

/** Freeze the splitter for a while, or let it go on. It uses all of the graphics chip, which makes the screen stutter. */
export const hold = (on) => fetch('/api/stems/hold?id=hold&on=' + (on ? 1 : 0), { method: 'POST', headers: { 'x-autodj': '1' } }).catch(() => {});

/** Find out how a song is built without putting it on a deck. The large split file is dropped again unless it was already kept, or `inUse`. */
export async function study(track, load, inUse, onMap, voices = null) {
  const check = async (path) => { try { return await (await api(path, track.id)).json(); } catch { throw away(); } };
  const s = await check(''), kept = s.state === 'ready';
  if (!s.available) throw Object.assign(new Error('splitting is not set up'), { wait: true });
  if (track.map?.tv && track.words && (s.voice || !voices)) return;
  if (!track.map?.tv || !kept) {
    const buffer = await load().catch(async (e) => { await check(''); throw e; });
    if (buffer.duration > MAX_LENGTH) throw new Error('Tracks over 16 minutes are too long to split');
    try { await partsOf(track, buffer); } catch (e) { await check(''); throw e; }
    onMap();
  }
  if (!track.words) try { const w = await listen(track); if (w) track.words = w; } catch (e) { await check(''); throw e; }
  if (!kept && !inUse()) await api('', track.id, { method: 'DELETE' }).catch(() => {});
}
