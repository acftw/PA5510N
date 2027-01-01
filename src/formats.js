// File-format helpers: AIFF decoding (Chrome has none), WAV writing, and tag reading.

const str = (v, o, n) => { let s = ''; for (let i = 0; i < n; i++) s += String.fromCharCode(v.getUint8(o + i)); return s; };

export function isAiff(buf) {
  if (buf.byteLength < 12) return false;
  const v = new DataView(buf);
  return str(v, 0, 4) === 'FORM' && /^AIF[FC]$/.test(str(v, 8, 4));
}

function float80(v, o) {
  const e = v.getUint16(o), hi = v.getUint32(o + 2), lo = v.getUint32(o + 6);
  const x = (hi * 2 ** 32 + lo) * 2 ** ((e & 0x7fff) - 16383 - 63);
  return e & 0x8000 ? -x : x;
}

/** @returns {{sampleRate:number, channels:Float32Array[]}} */
export function decodeAiff(buf) {
  const v = new DataView(buf);
  let comm, ssnd;
  for (let o = 12; o + 8 <= buf.byteLength;) {
    const id = str(v, o, 4), size = v.getUint32(o + 4);
    if (id === 'COMM') {
      comm = {
        ch: v.getUint16(o + 8), frames: v.getUint32(o + 10), bits: v.getUint16(o + 14), rate: float80(v, o + 16),
        comp: size >= 22 ? str(v, o + 26, 4) : 'NONE',
      };
    } else if (id === 'SSND') ssnd = o + 16 + v.getUint32(o + 8);
    o += 8 + size + (size & 1);
  }
  if (!comm || !ssnd) throw new Error('This AIFF file has no audio data');
  const comp = comm.comp.toLowerCase();
  const isFloat = comp === 'fl32' || comp === 'fl64';
  if (!isFloat && !['none', 'twos', 'sowt', 'in24', 'in32'].includes(comp)) throw new Error(`AIFF compression "${comm.comp}" is not supported`);
  const bytes = comp === 'fl64' ? 8 : comp === 'fl32' ? 4 : Math.ceil(comm.bits / 8);
  const le = comp === 'sowt';
  const read = {
    1: (o) => v.getInt8(o) / 128,
    2: (o) => v.getInt16(o, le) / 32768,
    3: le ? (o) => (v.getInt8(o + 2) * 65536 + v.getUint16(o, true)) / 8388608
          : (o) => (v.getInt8(o) * 65536 + v.getUint16(o + 1)) / 8388608,
    4: comp === 'fl32' ? (o) => v.getFloat32(o) : (o) => v.getInt32(o, le) / 2147483648,
    8: (o) => v.getFloat64(o),
  }[bytes];
  if (!read) throw new Error(`${comm.bits}-bit AIFF is not supported`);
  const frame = bytes * comm.ch;
  const n = Math.min(comm.frames, Math.floor((buf.byteLength - ssnd) / frame));
  const channels = [];
  for (let c = 0; c < Math.min(2, comm.ch); c++) {
    const d = new Float32Array(n);
    for (let i = 0, o = ssnd + c * bytes; i < n; i++, o += frame) d[i] = read(o);
    channels.push(d);
  }
  return { sampleRate: comm.rate, channels };
}

export function encodeWav(channels, sampleRate) {
  const n = channels[0].length, ch = channels.length;
  const buf = new ArrayBuffer(44 + n * ch * 2);
  new Uint8Array(buf).set(new Uint8Array(wavHeader(n, ch, sampleRate)));
  const out = new Int16Array(buf, 44);
  for (let i = 0; i < n; i++) for (let c = 0; c < ch; c++) out[i * ch + c] = Math.max(-1, Math.min(1, channels[c][i])) * 32767;
  return buf;
}

export function wavHeader(n, ch, sampleRate) {
  const buf = new ArrayBuffer(44), v = new DataView(buf);
  const put = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  put(0, 'RIFF'); v.setUint32(4, 36 + n * ch * 2, true); put(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  put(36, 'data'); v.setUint32(40, n * ch * 2, true);
  return buf;
}

function id3(buf, at) {
  const v = new DataView(buf), out = {};
  if (at + 10 > buf.byteLength || str(v, at, 3) !== 'ID3') return out;
  const ver = v.getUint8(at + 3);
  const synch = (o) => (v.getUint8(o) << 21) | (v.getUint8(o + 1) << 14) | (v.getUint8(o + 2) << 7) | v.getUint8(o + 3);
  const end = Math.min(buf.byteLength, at + 10 + synch(at + 6));
  const v2 = ver === 2, head = v2 ? 6 : 10;
  const want = v2 ? { TT2: 'title', TP1: 'artist' } : { TIT2: 'title', TPE1: 'artist' };
  for (let o = at + 10; o + head < end;) {
    const id = str(v, o, v2 ? 3 : 4);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = v2 ? (v.getUint8(o + 3) << 16) | v.getUint16(o + 4) : ver === 4 ? synch(o + 4) : v.getUint32(o + 4);
    if (size <= 0 || o + head + size > end) break;
    if (want[id]) {
      const enc = v.getUint8(o + head), bytes = new Uint8Array(buf, o + head + 1, size - 1);
      const label = ['windows-1252', 'utf-16', 'utf-16be', 'utf-8'][enc] || 'utf-8';
      out[want[id]] = new TextDecoder(label).decode(bytes).split('\0')[0].trim();
    }
    if (id === (v2 ? 'PIC' : 'APIC') && !out.pic) { // text encoding, image type, kind, description, then the image
      const end = o + head + size, wide = [1, 2].includes(v.getUint8(o + head)); let p = o + head + 1;
      if (v2) p += 3; else while (v.getUint8(p++)) ;
      p++; if (wide) { while (v.getUint16(p)) p += 2; p += 2; } else while (v.getUint8(p++)) ;
      if (p < end) out.pic = new Uint8Array(buf, p, end - p);
    }
    o += head + size;
  }
  return out;
}

function flacTags(buf) {
  const v = new DataView(buf), out = {};
  for (let o = 4; o + 4 < buf.byteLength;) {
    const type = v.getUint8(o), size = (v.getUint8(o + 1) << 16) | v.getUint16(o + 2);
    if ((type & 127) === 6 && !out.pic) { let p = o + 8; p += 4 + v.getUint32(p); p += 4 + v.getUint32(p); p += 16; out.pic = new Uint8Array(buf, p + 4, v.getUint32(p)); }
    if ((type & 127) === 4) {
      let p = o + 4; p += 4 + v.getUint32(p, true);
      let count = v.getUint32(p, true); p += 4;
      while (count-- > 0) {
        const n = v.getUint32(p, true);
        const [k, ...val] = new TextDecoder().decode(new Uint8Array(buf, p + 4, n)).split('=');
        if (/^(title|artist)$/i.test(k)) out[k.toLowerCase()] ??= val.join('=');
        p += 4 + n;
      }
    }
    if (type & 128) break;
    o += 4 + size;
  }
  return out;
}

/** The cover picture inside a file, as a Blob, or null. */
export function readCover(buf) {
  const t = tagsOf(buf); let pic = t.pic;
  try {
    const v = new DataView(buf);
    if (str(v, 4, 4) === 'ftyp') { // MP4: walk moov > udta > meta > ilst > covr > data
      let o = 0, end = buf.byteLength;
      for (const want of ['moov', 'udta', 'meta', 'ilst', 'covr', 'data']) {
        for (;;) { if (o + 8 > end) return null; const n = v.getUint32(o) || end - o; if (str(v, o + 4, 4) === want) { end = o + n; o += want === 'meta' ? 12 : 8; break; } if (n < 8) return null; o += n; }
      }
      pic = new Uint8Array(buf, o + 8, end - o - 8);
    }
  } catch { return null; }
  const type = pic && (pic[0] === 0xff && pic[1] === 0xd8 ? 'image/jpeg' : pic[0] === 0x89 && pic[1] === 0x50 ? 'image/png' : pic[8] === 0x57 && pic[9] === 0x45 ? 'image/webp' : null);
  return type ? new Blob([pic], { type }) : null;
}

function tagsOf(buf) {
  let tags = {};
  try {
    const v = new DataView(buf), magic = str(v, 0, 4);
    if (magic.startsWith('ID3')) tags = id3(buf, 0);
    else if (magic === 'fLaC') tags = flacTags(buf);
    else if (magic === 'FORM' || magic === 'RIFF') {
      for (let o = 12; o + 8 <= buf.byteLength;) {
        const size = v.getUint32(o + 4, magic === 'RIFF');
        if (/^id3 $/i.test(str(v, o, 4))) { tags = id3(buf, o + 8); break; }
        o += 8 + size + (size & 1);
      }
    }
  } catch { /* damaged tags: use the filename */ }
  return tags;
}

/** Title and artist from tags, falling back to an "Artist - Title" filename. */
export function readTags(buf, filename) {
  const tags = tagsOf(buf);
  const base = filename.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim();
  const m = base.match(/^(?:\d+[.\s-]+)?(.+?)\s+[-–]\s+(.+)$/);
  return { title: tags.title || (m ? m[2] : base), artist: tags.artist || (m ? m[1] : '') };
}
