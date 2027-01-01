import assert from 'node:assert/strict';
import { AutoDJ } from '../src/automix.js';
import { outline, alike, SAME } from '../src/alike.js';
import { test } from './harness.mjs';

let n = 0;
const song = (title, artist = title, bpm = 128) => ({ id: 's' + n++, title, artist, a: { bpm, offset: 0, key: { pc: 0, minor: true }, energy: 5, duration: 240, mixIn: 0, outro: 200, end: 240 } });
function setup(tracks) {
  const e = new EventTarget(); e.emit = (k) => e.dispatchEvent(new Event(k)); e.decks = [{ id: 0 }, { id: 1 }]; e.other = (d) => e.decks[1 - d.id];
  const lib = { tracks, get: (id) => tracks.find((t) => t.id === id) }, dj = new AutoDJ(e, lib, null, null, async () => {});
  dj.cur = Object.assign(e.decks[0], { track: tracks[0], bpm: 128, key: tracks[0].a.key }); dj.enabled = true; dj.phase = 'play'; dj.remember(tracks[0]);
  const line = async () => { const t = await dj.choose(); dj.next = Object.assign(e.decks[1], { track: t }); dj.plan = {}; return t; };
  return { dj, line };
}
test('skip: drops the song lined up and never brings it back while others are left', async () => {
  const all = ['Now', 'Aurora', 'Basalt', 'Cinder', 'Dapple'].map((x) => song(x)), { dj, line } = setup(all), seen = [];
  for (let i = 0; i < 4; i++) { seen.push((await line()).title); assert.equal(dj.skip().title, seen[i]); assert.equal(dj.next, null); assert.equal(dj.plan, null); }
  assert.equal(new Set(seen).size, 4); assert.ok(!seen.includes('Now'));
  const again = await line(); assert.ok(again && again.title !== 'Now' && again.title !== seen[3], 'all skipped: starts over, but not with the last one');
});
test('skip: goes to the next song in your queue, and does nothing when nothing is lined up or a mix is running', async () => {
  const all = ['Now', 'Aurora', 'Basalt', 'Cinder'].map((x) => song(x)), { dj, line } = setup(all); dj.queue = [all[2].id, all[3].id];
  assert.equal(dj.skip(), null); assert.equal(await line(), all[2]); dj.skip(); assert.equal(await line(), all[3]);
  dj.phase = 'mix'; assert.equal(dj.skip(), null); assert.ok(dj.next); dj.phase = 'play'; dj.loading = true; assert.equal(dj.canSkip, false); dj.loading = false; dj.trial = true; assert.equal(dj.canSkip, false);
});
test('repeats: no other copy or version of a song just heard, skipped or playing', async () => {
  const all = [song('Loop (Extended Mix)', 'Garrix'), song('Loop (Radio Edit)', 'Garrix'), song('Believe (Extended Mix)', 'Party'), song('Believe', 'Party'), song('Gravity', 'Jaimes', 150)], { dj, line } = setup(all);
  assert.equal((await line()).artist, 'Party'); dj.skip(); assert.equal((await line()).title, 'Gravity', 'the far tempo beats a copy'); dj.skip(); assert.ok(await line(), 'copies only when nothing else is left');
});
test('repeats: remembers across a reopened window, for six hours', async () => {
  const all = ['Now', 'Aurora', 'Basalt'].map((x) => song(x)), { dj, line } = setup(all);
  dj.recent.set(all[1].id, Date.now() - 3600e3); assert.equal(await line(), all[2]);
  dj.recent.set(all[1].id, Date.now() - 7 * 3600e3); dj.recent.set(all[2].id, Date.now() - 60e3); assert.equal(await line(), all[1]);
});

/** A made-up waveform: the same seed is the same recording; `late` seconds of silence first, a little noise like a second encoding. */
function wave(seed, late = 0, level = 1, noise = 0) {
  const n = 120 * 150, r = (i, k) => { const x = Math.sin((i + 1) * 12.9898 + k * 78.233 + seed * 37.719) * 43758.5453; return x - Math.floor(x); };
  return [0, 1, 2].map((b) => Uint8Array.from({ length: n }, (_, i) => { const j = i - late * 150; return j < 0 ? 0 : Math.min(255, (40 + 180 * r(Math.floor(j / 40), b) + noise * r(i, 9)) * level); }));
}
test('repeats: the same recording is recognised by its sound, not other songs', () => {
  const a = outline(wave(1)); assert.ok(alike(a, outline(wave(1, 0, 0.7, 30))) > 0.9); assert.ok(alike(a, outline(wave(1, 2.3))) > SAME, 'starting later'); assert.ok(alike(a, outline(wave(2))) < 0.4);
});
test('repeats: one song saved under two names is not played twice', async () => {
  const all = [song('FISHER & AR/CO - Ocean (Extended Mix)', 'Groove Bassment'), song('Ocean (Extended Mix)-2', 'FISHER & ARCO'), song('Gravity', 'Jaimes', 140)], { dj, line } = setup(all), w = [wave(1), wave(1, 0, 0.9, 20), wave(3)];
  dj.library.peaks = async (t) => w[all.indexOf(t)]; assert.equal((await line()).title, 'Gravity');
  dj.library.peaks = async () => { throw Error('gone'); }; dj.outlines.clear(); assert.ok(await dj.choose(), 'no waveform: carries on');
});
