import assert from 'node:assert/strict';
import { Study, nextSong } from '../src/study.js';
import { test } from './harness.mjs';

const song = (id, o = {}) => ({ id, a: { duration: 200 }, ...o });
/** A run over `tracks` with everything outside faked. `each` runs at every wait and can change the world or stop the run. */
function setup(tracks, { learn = async (t) => { t.map = { tv: 1 }; t.words = []; }, each = () => {}, world = {} } = {}) {
  const saved = [], order = [], lib = { tracks, locked: new Set(), jobs: new Map(), get: (id) => tracks.find((t) => t.id === id), save: async (t) => saved.push(t.id) };
  const s = new Study(lib, { sleep: async () => { each(s, world); if (s.why === 'done') s.stop(); }, busy: () => world.busy || '', power: async () => world.power || null, learn: async (t) => { order.push(t.id); await learn(t, s); } });
  return { s, lib, saved, order };
}
test('library run: does every song once, saves each, skips samples, unread and finished ones', async () => {
  const { s, saved, order } = setup([song('a'), song('b', { map: { tv: 1 }, words: [] }), song('kick', { a: { duration: 2 } }), { id: 'unread' }, song('c'), song('d', { studied: 2 })]);
  await s.start(); assert.deepEqual(order, ['a', 'c']); assert.deepEqual(saved, ['a', 'c']); assert.deepEqual(s.counts(), { all: 4, done: 4, failed: 0 });
});
test('library run: a bad song is skipped and counted, and can be tried again', async () => {
  let broken = true; const { s, order } = setup([song('a'), song('b')], { learn: async (t) => { if (t.id === 'a' && broken) throw new Error('bad'); } });
  await s.start(); assert.deepEqual(order, ['a', 'b']); assert.equal(s.counts().failed, 1); broken = false; await s.start(true); assert.deepEqual(s.counts(), { all: 2, done: 2, failed: 0 });
});
test('library run: when the server or disk is the trouble it waits and retries, failing no songs', async () => {
  let n = 0; const { s, order } = setup([song('a')], { learn: async () => { if (n++ < 9) throw Object.assign(new Error('no server'), { wait: true }); } });
  await s.start(); assert.equal(order.length, 10); assert.deepEqual(s.counts(), { all: 1, done: 1, failed: 0 });
});
test('library run: stops after five failures in a row instead of failing the whole library', async () => { const { s, order } = setup([...Array(20).keys()].map((i) => song('s' + i)), { learn: async () => { throw new Error('x'); } }); await s.start(); assert.equal(order.length, 5); assert.ok(!s.on && /5 songs/.test(s.why)); });
test('library run: waits while music plays and on a low battery, then carries on', async () => {
  const world = { busy: 'music' }, seen = []; const { s, order } = setup([song('a')], { world, each: (st, w) => { seen.push([st.why, order.length]); if (w.busy) { w.busy = ''; w.power = { charging: false, level: 0.1 }; } else if (w.power) w.power = { charging: true, level: 0.1 }; } });
  await s.start(); assert.deepEqual(seen.map((x) => x[1]), [0, 0, 1]); assert.match(seen[1][0], /battery/); assert.deepEqual(order, ['a']);
});
test('library run: pause stops after the current song, and starting twice does not run twice', async () => {
  const { s, order } = setup([song('a'), song('b')], { learn: async (t, st) => { if (t.id === 'a') st.stop(); } }); await Promise.all([s.start(), s.start()]); assert.deepEqual(order, ['a']); assert.equal(s.state, 'off'); await s.start(); assert.deepEqual(order, ['a', 'b']);
});
test('library run: songs in a folder that needs permission are left for later', () => { assert.equal(nextSong([song('a', { link: 'x' }), song('b')], new Set(['x'])).id, 'b'); });
test('library run: a half-done song is frozen while you use the app or play, unless a deck needs the splitter', async () => {
  const holds = [], s = new Study({ tracks: [] }, { hold: async (on) => holds.push(on), busy: () => busy, urgent: () => urgent }); let busy = '', urgent = false; Object.assign(s, { on: true, state: 'working' });
  await s.watch(100); assert.deepEqual(holds, []); await s.watch(1); await s.watch(5); assert.deepEqual(holds, [true, true]); await s.watch(100); await s.watch(100); assert.deepEqual(holds, [true, true, false]);
  busy = 'paused while music plays'; await s.watch(100); assert.equal(holds.at(-1), true); urgent = true; await s.watch(100); assert.equal(holds.at(-1), false); urgent = false; await s.watch(100); s.on = false; await s.watch(0); assert.equal(holds.at(-1), false);
});
