// Moves the library from one window to another (Chrome to the Mac app), and keeps a copy of it next to the app in library/.
const H = { 'x-autodj': '1' }, wrap = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), finished = (tx) => new Promise((ok, no) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => no(tx.error); });
export const inApp = !!globalThis.webkit?.messageHandlers?.app;
const PART = 48e6;
/** JSON would turn the byte arrays that say what sings and plays where into plain lists of numbers. */
export const toText = (x) => JSON.stringify(x, (_, v) => { if (!ArrayBuffer.isView(v)) return v; if (!(v instanceof Uint8Array)) throw new Error('unknown kind of data'); let s = ''; for (let i = 0; i < v.length; i += 8192) s += String.fromCharCode(...v.subarray(i, i + 8192)); return { $bytes: btoa(s) }; });
export const fromText = (s) => JSON.parse(s, (_, v) => (typeof v?.$bytes === 'string' ? Uint8Array.from(atob(v.$bytes), (c) => c.charCodeAt(0)) : v));

/** Many byte arrays as one: their lengths and names in front. */
export function pack(items) {
  const head = new TextEncoder().encode(JSON.stringify(items.map(({ key, parts, type }) => ({ key, type, sizes: parts.map((p) => p.length) })))), size = items.reduce((n, i) => n + i.parts.reduce((m, p) => m + p.length, 0), 4 + head.length), out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, head.length); out.set(head, 4); let at = 4 + head.length; for (const i of items) for (const p of i.parts) { out.set(p, at); at += p.length; } return out;
}
export function unpack(buf) {
  const n = new DataView(buf).getUint32(0), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))); let at = 4 + n;
  return head.map(({ key, type, sizes }) => ({ key, type, parts: sizes.map((s) => { const p = new Uint8Array(buf.slice(at, at + s)); at += s; return p; }) }));
}
async function call(q, opt = {}) { const r = await fetch('/api/library?' + q, { ...opt, headers: H }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'the server did not answer'); return r; }

/** Save the whole library next to the app. Returns { songs, lost }: `lost` files can't be moved, because only this browser may open them. */
export async function saveLibrary(lib, say = () => {}) {
  const stamp = Date.now().toString(36), all = lib.tracks.map((t) => lib.row(t)); let items = [], size = 0, parts = 0, lost = 0, done = 0;
  const flush = async () => { if (items.length) await call(`part=${stamp}-${parts++}`, { method: 'POST', body: pack(items) }); items = []; size = 0; };
  for (let i = 0; i < all.length; i += 60) {
    const some = all.slice(i, i + 60), s = lib.store('files'), got = await Promise.all(some.map(async (t) => [t, ...(await Promise.all([wrap(s.get('peaks:' + t.id)), t.link ? null : wrap(s.get(t.id))]))]));
    for (const [t, peaks, blob] of got) {
      if (peaks) { items.push({ key: 'peaks:' + t.id, parts: peaks }); size += peaks.reduce((n, p) => n + p.length, 0); }
      if (blob) { items.push({ key: t.id, type: blob.type || 'audio/wav', parts: [new Uint8Array(await blob.arrayBuffer())] }); size += blob.size; } else if (!t.link || !t.link.startsWith('srv:')) lost++;
      if (size > PART) await flush();
    }
    done += some.length; say(done / all.length);
  }
  await flush(); await call('done=' + stamp, { method: 'POST', body: toText({ stamp, parts, made: new Date().toISOString(), tracks: all, local: { ...localStorage } }) });
  return { songs: all.length, lost };
}
/** In the app, the first time: fill the empty library from that copy. The song list goes in last, so a half-done move starts again. */
export async function bringLibrary(say = () => {}) {
  if (!inApp) return 0;
  const r = indexedDB.open('autodj', 1); r.onupgradeneeded = () => { r.result.createObjectStore('tracks', { keyPath: 'id' }); r.result.createObjectStore('files'); }; const db = await wrap(r);
  try {
    if (await wrap(db.transaction('tracks').objectStore('tracks').count())) return 0;
    const m = await call('').then((x) => x.text()).then(fromText).catch(() => null); if (!m?.tracks?.length) return 0;
    for (let i = 0; i < m.parts; i++) {
      const got = unpack(await (await call(`part=${m.stamp}-${i}`)).arrayBuffer()), tx = db.transaction('files', 'readwrite'), s = tx.objectStore('files');
      for (const x of got) s.put(x.type ? new Blob(x.parts, { type: x.type }) : x.parts, x.key); await finished(tx); say((i + 1) / m.parts);
    }
    for (const [k, v] of Object.entries(m.local || {})) localStorage.setItem(k, v);
    const tx = db.transaction('tracks', 'readwrite'); for (const t of m.tracks) tx.objectStore('tracks').put(t); await finished(tx); return m.tracks.length;
  } finally { db.close(); }
}
