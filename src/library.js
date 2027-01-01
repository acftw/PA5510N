// The track collection. Built to stay quick with tens of thousands of files:
//  - music is linked where it is when the browser allows it, and copied only when it doesn't
//  - waveforms live in the database and are read when a track goes on a deck
//  - analysis runs on several threads, visible tracks first, and steps back while music is playing
// Everything stays on this computer (IndexedDB).
import { bassOf } from './whole.js';
import { apply, kickRuns, beatStop, dropRuns, snug, SETTLED } from './settle.js';
import { sameTempo } from './analysis.js';
import { outline, repeats } from './alike.js';
import { isAiff, decodeAiff, readTags, readCover } from './formats.js';

const AUDIO = /\.(wav|wave|mp3|aiff?|aifc|flac|m4a|aac|mp4|ogg|oga|opus|webm)$/i;
export const isAudio = (name) => AUDIO.test(name) && !name.startsWith('.');
export const SAMPLE = 45; // anything shorter (seconds) is a sample or loop, not a song
const wrap = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const finished = (tx) => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error); });
const same = (name, size) => name + '|' + size;

export class Library extends EventTarget {
  tracks = [];
  byId = new Map();
  byFile = new Map();
  byPath = new Map(); // linked files: exact location
  jobs = new Map(); // id -> track, in order
  running = 0; later = []; // work for the analysis threads when all are taken
  roots = new Map(); // linked folders and files: key -> handle
  locked = new Set(); // linked roots that need permission again

  constructor(ctx, isPlaying = () => false) {
    super();
    Object.assign(this, { ctx, isPlaying });
    this.size = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 3)));
    this.waiting = new Map(); this.idle = [];
    for (let i = 0; i < this.size; i++) {
      const w = new Worker(new URL('./analysis.worker.js', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }) => { const p = this.waiting.get(data.id), next = this.later.shift(); this.waiting.delete(data.id); if (next) w.postMessage(...next); else this.idle.push(w); data.error ? p.no(new Error(data.error)) : p.ok(data.result); };
      this.idle.push(w);
    }
  }
  /** Tell the page something changed. Bursts are merged into one update. */
  changed(now = false) {
    if (now) { clearTimeout(this.timer); this.timer = null; this.dispatchEvent(new Event('change')); }
    else this.timer ??= setTimeout(() => { this.timer = null; this.dispatchEvent(new Event('change')); }, 400);
  }
  get(id) { return this.byId.get(id); }
  index(t) { this.byId.set(t.id, t); this.byFile.set(same(t.file, t.size), t); if (t.link) this.byPath.set(t.link + '|' + t.path, t); }

  async open() {
    const r = indexedDB.open('autodj', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('tracks', { keyPath: 'id' }); r.result.createObjectStore('files'); };
    this.db = await wrap(r);
    const all = await wrap(this.store('tracks').getAll());
    for (const t of all) { if (t.file && !isAudio(t.file)) t.error ||= 'Not a sound file'; this.index(t); }
    this.tracks = all.sort((a, b) => a.added - b.added);
    this.changed(true);
    const heavy = all.filter((t) => t.a?.peaks); // saved by an earlier version: move waveforms out of the track list
    for (let i = 0; i < heavy.length; i += 50) {
      const tx = this.db.transaction(['tracks', 'files'], 'readwrite');
      for (const t of heavy.slice(i, i + 50)) { tx.objectStore('files').put(t.a.peaks, 'peaks:' + t.id); delete t.a.peaks; tx.objectStore('tracks').put(this.row(t)); }
      await finished(tx);
    }
    for (const key of new Set(all.map((t) => t.link).filter(Boolean))) {
      const handle = await wrap(this.store('files').get(key));
      if (handle) { this.roots.set(key, handle); if ((await handle.queryPermission({ mode: 'read' })) !== 'granted') this.locked.add(key); }
    }
    navigator.storage?.persist?.();
    for (const t of all) if (!t.a && !t.error) this.jobs.set(t.id, t);
    this.changed(true);
    // Only one open tab analyses at a time.
    if (navigator.locks) navigator.locks.request('autodj-analysis', () => { this.leader = true; this.pump(); return new Promise(() => {}); }); else { this.leader = true; this.pump(); }
  }
  /** Ask to use linked folders again after a restart. Must be called from a click. */
  async unlock(keys = [...this.locked]) {
    for (const k of keys) if (this.locked.has(k) && (await this.roots.get(k).requestPermission({ mode: 'read' })) === 'granted') this.locked.delete(k);
    this.changed(true); this.pump();
    return !keys.some((k) => this.locked.has(k));
  }

  store(name, mode = 'readonly') { return this.db.transaction(name, mode).objectStore(name); }
  row({ status, ...t }) { return t; }
  save(t) { return wrap(this.store('tracks', 'readwrite').put(this.row(t))); }

  /**
   * Add files: [{ file, root?, link?, path? }]. With `root` (a browser folder/file handle) or `link` (a folder the
   * local server reads, 'srv:<id>') the music is linked, not copied.
   * A file already in the library is not added twice; if it was a copy and is now linked, the copy is dropped.
   */
  async add(items, onProgress) {
    const found = [], roots = new Map();
    for (const { root } of items) if (root && !roots.has(root)) {
      let key; for (const [k, h] of this.roots) if (await h.isSameEntry(root)) key = k;
      if (!key) { key = 'root:' + crypto.randomUUID(); await wrap(this.store('files', 'readwrite').put(root, key)); this.roots.set(key, root); }
      this.locked.delete(key); roots.set(root, key);
    }
    for (let i = 0; i < items.length;) {
      const tx = this.db.transaction(['tracks', 'files'], 'readwrite'), tracks = tx.objectStore('tracks'), files = tx.objectStore('files'), fresh = [];
      for (let bytes = 0, n = 0; i < items.length && n < 100 && bytes < 2e8; i++, n++) {
        const { file, root, path } = items[i], link = items[i].link || (root && roots.get(root)), twin = this.byFile.get(same(file.name, file.size));
        // Same name and size in another place of the same folder is a different file (sample packs do this).
        const old = (link && this.byPath.get(link + '|' + path)) || (link && twin?.link === link ? null : twin);
        if (old) {
          found.push(old);
          if (link && (!old.link || (old.link !== link && this.locked.has(old.link)))) { old.link = link; old.path = path; this.byPath.set(link + '|' + path, old); tracks.put(this.row(old)); files.delete(old.id); }
          continue;
        }
        const t = { id: crypto.randomUUID(), file: file.name, size: file.size, added: Date.now() + i / 1e5, title: file.name.replace(/\.[^.]+$/, ''), artist: '', cues: Array(8).fill(null), mixIn: null, mixOut: null };
        if (link) Object.assign(t, { link, path }); else { files.put(file, t.id); bytes += file.size; }
        tracks.put(t); fresh.push(t); found.push(t); this.byFile.set(same(t.file, t.size), t); if (link) this.byPath.set(link + '|' + path, t);
      }
      try { await finished(tx); } catch (e) { for (const t of fresh) { this.byFile.delete(same(t.file, t.size)); this.byPath.delete(t.link + '|' + t.path); } throw e; }
      for (const t of fresh) { this.tracks.push(t); this.index(t); this.jobs.set(t.id, t); }
      this.changed(); onProgress?.(i, items.length); this.pump();
    }
    this.changed(true);
    return found;
  }

  /** Move these tracks to the front of the analysis queue (what is on screen, or what you want to play). */
  prioritise(tracks) { this.first = tracks.filter((t) => this.jobs.has(t.id)); }
  async ready(t) {
    if (this.jobs.has(t.id)) { this.urgent = t; this.pump(); }
    while (!t.a && !t.error) await new Promise((r) => this.addEventListener('change', r, { once: true }));
    if (t.error) throw new Error(t.error);
    return t;
  }
  take() {
    const ok = (t) => t && this.jobs.has(t.id) && !(t.link && this.locked.has(t.link));
    let t = ok(this.urgent) ? this.urgent : null; this.urgent = null;
    while (!t && this.first?.length) { const f = this.first.shift(); if (ok(f)) t = f; }
    if (!t) for (const j of this.jobs.values()) if (ok(j)) { t = j; break; }
    if (t) this.jobs.delete(t.id);
    return t;
  }
  pump() {
    if (!this.leader && !this.urgent) return;
    const limit = this.isPlaying() ? 1 : this.size;
    while (this.running < limit) { const t = this.take(); if (!t) return; this.running++; this.analyse(t).finally(() => { this.running--; setTimeout(() => this.pump(), this.isPlaying() ? 250 : 0); }); }
  }
  async analyse(t) {
    if (!this.byId.has(t.id)) return;
    t.status = 'Analysing';
    let peaks;
    try {
      const bytes = await this.bytes(t);
      Object.assign(t, readTags(bytes, t.file));
      const { channels: [L, R], sr } = await this.samples(bytes);
      const r = await this.ask({ id: t.id, L, R, sr, near: t.mine }, R ? [L.buffer, R.buffer] : [L.buffer]);
      peaks = r.peaks; delete r.peaks; t.a = r; if (peaks?.[0]?.length) { r.bass = bassOf(peaks); r.kicks = kickRuns(r, peaks); r.kick = r.kicks[0]?.[0] ?? null; r.stop = beatStop(r, peaks); snug(r, peaks); r.drops = dropRuns(r, peaks); }
      t.found = { bpm: r.bpm, offset: r.offset, key: r.key };
    } catch (e) { t.error = /decod/i.test(e.message) ? "This browser can't read this file" : e.message; }
    t.status = null;
    if (this.byId.has(t.id)) {
      const tx = this.db.transaction(['tracks', 'files'], 'readwrite');
      tx.objectStore('tracks').put(this.row(t)); if (peaks) tx.objectStore('files').put(peaks, 'peaks:' + t.id);
      await finished(tx).catch(() => {});
    }
    this.changed(!this.jobs.size);
  }
  /** Hand work to a free analysis thread, or to the next one that is. */
  ask(job, give = []) { return new Promise((ok, no) => { this.waiting.set(job.id, { ok, no }); const w = this.idle.pop(); if (w) w.postMessage(job, give); else this.later.push([job, give]); }); }
  /** You know its tempo better (null: back to what was found). The whole song is read again by it: where it starts, its bars, its drops. */
  async retempo(t, bpm) {
    const was = [t.mine, t.a, t.found]; if (bpm) t.mine = bpm; else delete t.mine;
    const key = t.a && t.found && JSON.stringify(t.a.key) !== JSON.stringify(t.found.key) ? t.a.key : null; await this.analyse(t);
    if (t.error) { const why = t.error; delete t.error; [t.mine, t.a, t.found] = was; if (t.mine == null) delete t.mine; await this.save(t); throw new Error(why); }
    if (key) t.a.key = key; delete t.a.peaks; if (this.byId.has(t.id)) await this.save(t); return t.a;
  }
  /** Songs read by an earlier version, which leaned towards 125 BPM: is that really the tempo? If not, read the song again. `busy` ones wait. Returns those that changed. */
  async recheck(busy = () => false, moved = () => {}, rest = async () => {}) {
    const todo = this.tracks.filter((t) => t.a && t.a.sure == null && t.a.duration >= SAMPLE), out = [];
    for (const t of todo) {
      if (busy(t) || !this.byId.has(t.id)) continue;
      if (t.found && Math.abs(t.found.bpm - t.a.bpm) > 1e-6) { t.a.sure = 99; t.mine = t.a.bpm; await this.save(t); continue; } // you set it yourself
      const p = await this.peaks(t).catch(() => null); if (!p?.[0]?.length) continue;
      const r = await this.ask({ id: 'pulse:' + t.id, peaks: p, at: t.a.bpm }).catch(() => null); if (!r) continue;
      if (!busy(t) && !sameTempo(r.bpm, t.a.bpm, 0.02) && r.sure > 1.25 * r.was) { const was = t.a; await this.analyse(t); if (t.error || !t.a) { delete t.error; t.a = was; t.a.sure = Math.round(r.was * 100) / 100; await this.save(t); } else { out.push(t); moved(t); } } // the file is away: keep it, but don't trust it
      else if (!busy(t)) { t.a.sure = Math.round(Math.max(r.was, sameTempo(r.bpm, t.a.bpm, 0.02) ? r.sure : 0) * 100) / 100; await this.save(t); }
      await rest();
    }
    if (out.length) this.changed(); return out;
  }
  /** Half-rate audio for analysis: a quarter of the work, same answers. */
  async samples(bytes) {
    if (isAiff(bytes)) { const { sampleRate: sr, channels } = decodeAiff(bytes); return { channels, sr }; }
    const b = await new OfflineAudioContext(2, 1, 22050).decodeAudioData(bytes);
    return { channels: [...Array(Math.min(2, b.numberOfChannels)).keys()].map((c) => b.getChannelData(c).slice()), sr: b.sampleRate };
  }

  async bytes(t) {
    if (!t.link) { const blob = await wrap(this.store('files').get(t.id)); if (!blob) throw new Error('The audio file is missing from storage'); return blob.arrayBuffer(); }
    if (t.link.startsWith('srv:')) {
      const r = await fetch(`/api/file?id=${t.link.slice(4)}&path=${encodeURIComponent(t.path)}`, { headers: { 'x-autodj': '1' } }).catch(() => { throw new Error('the PA5510N server is not running'); });
      if (!r.ok) throw new Error('the file has been moved or renamed');
      return r.arrayBuffer();
    }
    if (this.locked.has(t.link) && !(await this.unlock([t.link]).catch(() => false))) throw new Error('allow access to your music folder first');
    let h = this.roots.get(t.link);
    try {
      if (h?.kind === 'directory') { const parts = t.path.split('/'), name = parts.pop(); for (const p of parts) h = await h.getDirectoryHandle(p); h = await h.getFileHandle(name); }
      return await (await h.getFile()).arrayBuffer();
    } catch { throw new Error('the file has been moved or renamed'); }
  }
  /** Address of the picture stored in a track's file, or null. The last 60 are kept. */
  cover(t) {
    const all = (this.covers ??= new Map());
    if (!all.has(t.id)) {
      if (this.locked.has(t.link)) return Promise.resolve(null);
      all.set(t.id, this.bytes(t).then(readCover).then((b) => b && URL.createObjectURL(b), () => null));
      if (all.size > 60) { const [id, old] = all.entries().next().value; all.delete(id); old.then((u) => u && URL.revokeObjectURL(u)); }
    }
    return all.get(t.id);
  }
  /** Songs read by an earlier version: check their first bar and find their breakdowns, a few at a time. `busy` songs wait for the next start. */
  async settleAll(busy = () => false, moved = () => {}, rest = async () => {}) {
    const todo = this.tracks.filter((t) => t.a && t.a.settled !== SETTLED && t.a.duration > 60); let n = 0;
    for (let i = 0; i < todo.length; i += 10) {
      const some = todo.slice(i, i + 10), peaks = await Promise.all(some.map((t) => this.peaks(t).catch(() => null))), done = [];
      some.forEach((t, j) => { const p = peaks[j], f = t.found; if (!p?.[0]?.length || busy(t) || !this.byId.has(t.id)) return; const fixed = !!t.a.settled || !f || f.offset !== t.a.offset || f.bpm !== t.a.bpm; if (apply(t.a, p, { fixed })) { n++; t.found.offset = t.a.offset; } moved(t); done.push(t); });
      if (done.length) { const tx = this.db.transaction('tracks', 'readwrite'); for (const t of done) tx.objectStore('tracks').put(this.row(t)); await finished(tx).catch(() => {}); }
      await rest();
    }
    if (todo.length) this.changed(); return n;
  }
  /** Look at every waveform once: how much low end it has tells a whole song from a voice or a stem. `cue(t)` may set cues; true = it changed. */
  async lookOver(cue = () => false, rest = async () => {}) {
    const todo = this.tracks.filter((t) => t.a && t.a.duration >= SAMPLE); let n = 0;
    for (let i = 0; i < todo.length; i += 10) {
      const done = []; for (const t of todo.slice(i, i + 10)) {
        let hit = false; if (t.a.bass == null || !t.a.kicks || t.a.stop == null || !t.a.drops || !t.a.snug) { const p = await this.peaks(t).catch(() => null); if (p?.[0]?.length) { t.a.bass = bassOf(p); t.a.kicks = kickRuns(t.a, p); t.a.kick = t.a.kicks[0]?.[0] ?? null; t.a.stop = beatStop(t.a, p); if (!t.a.snug) { const f = t.found, mine = f && (f.offset !== t.a.offset || f.bpm !== t.a.bpm); if (mine) t.a.snug = 1; else { const d = snug(t.a, p); if (d && f) f.offset = t.a.offset; } } t.a.drops = dropRuns(t.a, p); hit = true; } }
        if ((cue(t) || hit) && this.byId.has(t.id)) done.push(t);
      }
      if (done.length) { n += done.length; const tx = this.db.transaction('tracks', 'readwrite'); for (const t of done) tx.objectStore('tracks').put(this.row(t)); await finished(tx).catch(() => {}); await rest(); }
    }
    if (n) this.changed(); return n;
  }
  /** Find the songs that are here more than once. The best copy of each gets `copies` (how many others), the rest `copyOf` (its id). Returns how many extra copies there are. */
  async markRepeats(rest) {
    const songs = this.tracks.filter((t) => t.a && t.a.duration >= 60), sig = songs.map((t) => t.id + t.a.bpm + (t.map?.tv || '')).sort().join(), key = (t) => (t.copyOf || '') + (t.copies || '');
    let h = 0; for (let i = 0; i < sig.length; i++) h = (h * 31 + sig.charCodeAt(i)) | 0; const mark = `${songs.length}.${h}`; if (songs.every((t) => t.checked === mark)) return songs.filter((t) => t.copyOf).length;
    const groups = await repeats(songs, async (t) => { const p = await this.peaks(t).catch(() => null); return p?.[0]?.length ? outline(p) : null; }, rest), was = new Map(songs.map((t) => [t, key(t)]));
    for (const t of songs) { delete t.copyOf; delete t.copies; t.checked = mark; }
    for (const [best, ...more] of groups) { best.copies = more.length; for (const t of more) t.copyOf = best.id; }
    const tx = this.db.transaction('tracks', 'readwrite'); for (const t of songs) if (this.byId.has(t.id)) tx.objectStore('tracks').put(this.row(t)); await finished(tx).catch(() => {});
    if (songs.some((t) => was.get(t) !== key(t))) this.changed(); return songs.filter((t) => t.copyOf).length;
  }
  peaks(t) { return wrap(this.store('files').get('peaks:' + t.id)); }
  async decode(bytes) {
    if (!isAiff(bytes)) return this.ctx.decodeAudioData(bytes);
    const { sampleRate, channels } = decodeAiff(bytes), sr = this.ctx.sampleRate;
    const b = new AudioBuffer({ length: channels[0].length, numberOfChannels: channels.length, sampleRate });
    channels.forEach((c, i) => b.copyToChannel(c, i));
    if (sampleRate === sr) return b;
    const off = new OfflineAudioContext(channels.length, Math.ceil(b.duration * sr), sr), s = new AudioBufferSourceNode(off, { buffer: b });
    s.connect(off.destination); s.start();
    return off.startRendering();
  }
  async audio(t) { const [buffer, peaks] = await Promise.all([this.bytes(t).then((b) => this.decode(b)), wrap(this.store('files').get('peaks:' + t.id))]); return { buffer, peaks }; }

  async remove(t) {
    this.tracks = this.tracks.filter((x) => x !== t);
    this.byId.delete(t.id); this.byFile.delete(same(t.file, t.size)); this.byPath.delete(t.link + '|' + t.path); this.jobs.delete(t.id);
    const tx = this.db.transaction(['tracks', 'files'], 'readwrite');
    tx.objectStore('tracks').delete(t.id); tx.objectStore('files').delete(t.id); tx.objectStore('files').delete('peaks:' + t.id);
    await finished(tx);
    this.changed(true);
  }
}

/** Everything playable in a dropped or chosen folder, as items for add(). */
export async function scan(handle) {
  if (handle.kind === 'file') return isAudio(handle.name) ? [{ file: await handle.getFile(), root: handle, path: '' }] : [];
  const out = [];
  const walk = async (dir, prefix) => {
    const files = [];
    for await (const [name, h] of dir.entries()) { if (h.kind === 'directory') { if (!name.startsWith('.')) await walk(h, prefix + name + '/'); } else if (isAudio(name)) files.push(h.getFile().then((file) => ({ file, root: handle, path: prefix + name }), () => null)); }
    out.push(...(await Promise.all(files)).filter(Boolean));
  };
  await walk(handle, '');
  return out;
}
