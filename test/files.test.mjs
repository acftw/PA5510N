import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeAiff, encodeWav, isAiff, readTags, readCover } from '../src/formats.js';
import { test, sr, sine } from './harness.mjs';

const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length);

test('files: AIFF (16/24-bit, little-endian, float) decodes exactly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'autodj-')), L = sine(440, 1), R = sine(660, 1), wav = join(dir, 'a.wav');
  writeFileSync(wav, Buffer.from(encodeWav([L, R], sr)));
  for (const [ff, fmt] of [['AIFF', 'BEI16'], ['AIFF', 'BEI24'], ['AIFC', 'BEF32'], ['AIFC', 'BEI16'], ['AIFC', 'LEI16']]) {
    const out = join(dir, `${ff}${fmt}.aif`);
    try { execFileSync('afconvert', [wav, out, '-f', ff, '-d', fmt], { stdio: 'pipe' }); } catch (e) { if (fmt === 'LEI16') continue; throw e; }
    const b = ab(readFileSync(out)); assert.ok(isAiff(b));
    const d = decodeAiff(b); assert.equal(d.sampleRate, sr); assert.equal(d.channels.length, 2); assert.equal(d.channels[0].length, sr);
    for (let i = 0; i < sr; i += 7) { assert.ok(Math.abs(d.channels[0][i] - L[i]) < 1e-4); assert.ok(Math.abs(d.channels[1][i] - R[i]) < 1e-4); }
  }
});
test('files: tags', () => {
  const frame = (id, s) => { const t = Buffer.from('\0' + s, 'latin1'), h = Buffer.alloc(10); h.write(id); h.writeUInt32BE(t.length, 4); return Buffer.concat([h, t]); };
  const body = Buffer.concat([frame('TIT2', 'Song'), frame('TPE1', 'Band')]), head = Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, body.length]);
  assert.deepEqual(readTags(ab(Buffer.concat([head, body])), 'x.mp3'), { title: 'Song', artist: 'Band' });
  assert.deepEqual(readTags(new ArrayBuffer(64), '01 - Band - My_Song.wav'), { title: 'My Song', artist: 'Band' });
  assert.deepEqual(readTags(new ArrayBuffer(0), 'loop.wav'), { title: 'loop', artist: '' });
});

test('cover art: read from MP3, FLAC and M4A, and absent files give none', async () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]), u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; }, box = (t, ...x) => { const b = Buffer.concat(x); return Buffer.concat([u32(b.length + 8), Buffer.from(t), b]); };
  const buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length), same = async (b) => assert.deepEqual(Buffer.from(await b.arrayBuffer()), jpg);
  for (const desc of [Buffer.from([0, 0x68, 0x69, 0]), null]) { // plain and UTF-16 descriptions
    const body = Buffer.concat([Buffer.from([desc ? 0 : 1]), Buffer.from('image/jpeg\0'), Buffer.from([3]), desc ? desc.subarray(1) : Buffer.from([0xff, 0xfe, 0x61, 0, 0, 0]), jpg]);
    const fr = Buffer.concat([Buffer.from('APIC'), u32(body.length), Buffer.alloc(2), body]);
    await same(readCover(buf(Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, fr.length >> 7, fr.length & 127]), fr]))));
  }
  const pic = Buffer.concat([u32(3), u32(10), Buffer.from('image/jpeg'), u32(0), Buffer.alloc(16), u32(jpg.length), jpg]);
  await same(readCover(buf(Buffer.concat([Buffer.from('fLaC'), Buffer.from([0x86, 0, 0, pic.length]), pic]))));
  await same(readCover(buf(Buffer.concat([box('ftyp', Buffer.from('M4A ')), box('moov', box('mvhd', u32(0)), box('udta', box('meta', u32(0), box('ilst', box('covr', box('data', u32(13), u32(0), jpg))))))]))));
  assert.equal(readCover(new ArrayBuffer(64)), null); assert.equal(readCover(new ArrayBuffer(0)), null);
});
