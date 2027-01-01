import assert from 'node:assert/strict';
import { AutoDJ, planMix, follows } from '../src/automix.js';
import { cuesOf } from '../src/leave.js';
import { waysOf, choose, rested } from '../src/vary.js';
import { keyDistance } from '../src/music.js';
import { test } from './harness.mjs';

const BAR = 240 / 128; let n = 0, seed = 1; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const song = (o = {}) => ({ id: 'v' + n, title: 'Tune ' + 'abcdefghijklmnopqrstuvwxyz'[n % 26] + n++, a: { bpm: 128, offset: 0, phrase: 0, mixIn: 0, introEnd: 16 * BAR, outro: 144 * BAR, end: 160 * BAR, duration: 160 * BAR, key: { pc: o.pc ?? 0, minor: true }, energy: o.energy ?? 5, loudness: -10, breaks: [32, 80].map((b) => b * BAR), builds: [[40, 48], [96, 104]].map((x) => x.map((b) => b * BAR)), ...o.a } });
const args = (from, to, o = {}) => ({ from, to, now: 5, tempo: 1, key: from.a.key, style: 'auto', bars: 16, startedAt: 0, ...o });
function dj(tracks) { const e = Object.assign(new EventTarget(), { emit() {}, decks: [{ id: 0 }, { id: 1 }] }), d = new AutoDJ(e, { tracks, get: (id) => tracks.find((t) => t.id === id) }, null, null, async () => {}); d.rand = rand; return d; }

test('variety: many ways to mix the same two songs, and every one keeps the rules', () => {
  for (const feel of [[-1, -1], [-1.5, 0.6]]) {
    const a = song({ a: { feel: feel[0] } }), b = song({ a: { feel: feel[1] } }), ways = waysOf(args(a, b), planMix, follows), long = { ...a, a: { ...a.a, outro: 210 * BAR, end: 226 * BAR, duration: 226 * BAR, breaks: [32, 80, 184].map((x) => x * BAR) } }; assert.ok(ways.length >= 2, String(ways.length)); for (const w of ways) assert.ok(cuesOf(b).includes(Math.round(w.plan.inPos / BAR)), `cued on a real point of the song: ${w.plan.inPos / BAR}`); for (const w of waysOf(args(long, b), planMix, follows)) { const at = Math.round(w.plan.start / BAR) + (w.plan.pre || 0); assert.ok(at >= 120 && at <= 128, `64 to 96 beats after the second drop: ${at}`); }
    for (const { plan: p, key } of ways) {
      assert.ok(follows(p, a, b), key); assert.ok(p.start >= 5 && p.inPos >= 0 && p.start + p.bars * BAR <= a.a.end + BAR, key); if (key.includes('early')) assert.ok(p.start >= 56 * BAR);
      if (feel[1] > 0) { const swap = p.inPos / BAR + p.bars / 2; assert.ok(32 - swap >= Math.min(8, p.bars / 2), `straight into the breakdown: ${key} ${JSON.stringify(p)}`); }
    }
  }
});
test('variety: your markers and the switch in the settings leave it as it was', () => {
  const a = song(), b = song(); const quick = waysOf(args(a, b, { asap: true }), planMix, follows); assert.ok(quick.every((w) => w.plan.start === quick[0].plan.start && w.plan.inPos === quick[0].plan.inPos), 'mix now: the same moment, whatever happens with the lows'); assert.equal(waysOf(args({ ...a, mixOut: 96 * BAR }, b), planMix, follows).length, 1);
  const d = dj([a, b]); d.opts.variety = false; assert.deepEqual(d.wayFor(args(a, b)), planMix(args(a, b)));
});
test('variety: the way changes from mix to mix, but not once it is chosen', () => {
  const a = song(), b = song(), d = dj([a, b]), seen = new Set(), o = args(a, b);
  for (let i = 0; i < 12; i++) { const p = d.wayFor(o), again = d.wayFor({ ...o, now: 20 }); assert.equal(p.start, again.start); assert.equal(p.inPos, again.inPos); seen.add(p.start + ',' + p.inPos + ',' + p.bars + p.type); d.ways.push([d.way.key, d.way.move]); d.pairs.set(d.way.pairKey, d.way.key); d.way = null; }
  assert.ok(seen.size >= 2, String(seen.size));
  const two = [{ key: 'x', move: 'm', weight: 1 }, { key: 'y', move: 'm', weight: 1 }]; let same = 0; for (let i = 0; i < 400; i++) same += choose(two, [['x', 'm']], 'x', rand()).key === 'x'; assert.ok(same < 60, String(same));
});
test('variety: opens with another calm song, and picks other songs that are just as well in key', async () => {
  const tracks = Array.from({ length: 40 }, (_, i) => song({ energy: i % 10, pc: i % 4 ? 0 : 6 })), first = new Set(), next = new Set();
  for (let i = 0; i < 20; i++) { const d = dj(tracks), t = await d.pick(); assert.ok(t.a.energy <= 3, 'calm'); first.add(t.id); d.cur = { track: tracks[1], bpm: 128, key: tracks[1].a.key }; const u = await d.pick(); assert.ok(keyDistance(u.a.key, tracks[1].a.key) <= 1); next.add(u.id); }
  assert.ok(first.size >= 6 && next.size >= 6, `${first.size} ${next.size}`);
  assert.ok(rested(Date.now()) < 0.2 && rested(Date.now() - 20 * 864e5) > 0.95 && rested(undefined) === 1);
});

test('variety: the lows, the filter and the echo are used in turn, and no hand-over comes twice in a row', () => {
  const a = song(), b = song(), d = dj([a, b]), o = args(a, b, { mash: false }), seen = {}; let was = null, twice = 0;
  for (let i = 0; i < 200; i++) { const p = d.wayFor(o), m = p.touch || p.type; seen[m] = (seen[m] || 0) + 1; twice += m === was; was = m; d.ways = [...d.ways, [d.way.key, d.way.move]].slice(-6); d.way = null; }
  assert.ok(!seen.wash && !seen.echo, 'no echo of any kind without vocals'); assert.ok(waysOf(o, (x) => ({ ...planMix(x), sung: true }), follows).some((w) => w.plan.touch === 'wash'));
  for (const m of ['bass', 'filter', 'lows', 'pass']) assert.ok(seen[m] >= 15, JSON.stringify(seen)); assert.ok(twice < 20, `twice in a row ${twice}`);
});

test('variety: an echo out half the time when somebody sings during the transition, and never otherwise', () => {
  const a = song(), b = song(), plan = (more) => (o) => ({ ...planMix(o), ...more });
  const count = (more) => { let n = 0, was = []; for (let i = 0; i < 1000; i++) { const w = choose(waysOf(args(a, b, { mash: false }), plan(more), follows), was, null, rand()); was = [...was, [w.key, w.move]].slice(-6); if (w.plan.touch === 'echo') n++; else if (more.touch) assert.equal(w.plan.touch, 'pass'); } return n; };
  assert.ok(planMix(args(a, b)).spot); for (const touch of [undefined, 'pass']) assert.ok(Math.abs(count({ sung: true, ...(touch && { touch }) }) - 500) < 60); assert.equal(count({}), 0); assert.equal(count({ sung: true, spot: undefined }), 0, 'only when the new song comes in at its time');
});
