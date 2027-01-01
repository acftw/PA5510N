import assert from 'node:assert/strict';
import { pack, unpack, toText, fromText } from '../src/move.js';
import { test } from './harness.mjs';
test('library move: what was learned about a song keeps its form', () => {
  const t = [{ id: 1, names: { 0: 'Drop' }, map: { v: Uint8Array.from({ length: 20000 }, (_, i) => i % 256), tv: new Uint8Array(0) }, words: [[1, 'é']] }]; assert.deepEqual(fromText(toText(t)), t); assert.ok(fromText(toText(t))[0].map.v instanceof Uint8Array); assert.throws(() => toText(new Float32Array(2)));
});
test('library move: everything comes out as it went in', () => {
  const a = Uint8Array.from({ length: 1001 }, (_, i) => i % 256), items = [{ key: 'peaks:1', parts: [a, new Uint8Array(0), a.slice(5)] }, { key: 'é', type: 'audio/wav', parts: [a] }], out = unpack(pack(items).buffer);
  assert.deepEqual(out.map((x) => [x.key, x.type]), [['peaks:1', undefined], ['é', 'audio/wav']]); assert.deepEqual(out[0].parts, items[0].parts); assert.deepEqual(out[1].parts[0], a);
});
