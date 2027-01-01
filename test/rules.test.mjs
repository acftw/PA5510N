import assert from 'node:assert/strict';
import { planMix, follows, blendAt } from '../src/automix.js';
import { buildsAgree } from '../src/mashup.js';
import { switches, feelOf } from '../src/feel.js';
import { guideOf } from '../src/guide.js';
import { outline, repeated, repeats } from '../src/alike.js';
import { test } from './harness.mjs';

const BAR = 240 / 128, song = (o = {}) => ({ title: o.title || 'Song', a: { bpm: 128, offset: 0, phrase: 0, mixIn: 0, introEnd: (o.intro ?? 16) * BAR, outro: 96 * BAR, end: 112 * BAR, duration: 112 * BAR, key: { pc: 0, minor: true }, energy: 6, loudness: -10, breaks: (o.breaks || []).map((b) => b * BAR), builds: (o.builds || []).map((x) => x.map((b) => b * BAR)), feel: o.feel } });
const mix = (from, to, o = {}) => planMix({ from, to, now: 5, tempo: 1, key: from.a.key, style: 'bass', ...o }), bar = (t) => Math.round(t / BAR);

test('buildups: a blend never puts a buildup over something else', () => {
  const plain = song({ title: 'Plain' }), old = song({ title: 'Old', builds: [[96, 104]] }), fresh = song({ title: 'New', builds: [[8, 16]] });
  for (const [a, b] of [[old, plain], [plain, fresh], [old, fresh]]) for (const o of [{}, { maxPlay: 120, startedAt: 0 }, { asap: true, now: 90 * BAR }]) { const p = mix(a, b, o); assert.ok(p.type === 'echo' || (follows(p, a, b) && buildsAgree(a, bar(p.start), b, bar(p.inPos), p.bars - 1)), JSON.stringify(p)); }
  assert.notEqual(mix(old, plain).type, 'echo'); // it finds another place first
});
test('buildups: two that line up may play together, and your own markers are left alone', () => {
  assert.ok(buildsAgree(song({ builds: [[40, 48]] }), 32, song({ builds: [[24, 32]] }), 16, 16)); assert.ok(!buildsAgree(song({ builds: [[40, 48]] }), 32, song({ builds: [[20, 28]] }), 16, 16));
  const old = song({ builds: [[96, 104]] }); old.mixOut = 96 * BAR; assert.equal(bar(mix(old, song()).start), 96);
});
test('genre switch: the intro plays along first, and the new bass is heard before the breakdown', () => {
  const old = song({ feel: -1.5 }), to = (feel, breaks = [24]) => song({ title: 'New', feel, breaks });
  const same = mix(old, to(-1)); assert.equal(bar(same.inPos), 0, 'from its first bar, not the middle of its intro');
  const p = mix(old, to(0.6)); assert.ok(p.genre); assert.equal(bar(p.inPos), 0); assert.equal(p.cut, undefined); const s = blendAt(p, 9); assert.equal(s.from.lo, -1); assert.equal(s.to.lo, 0); assert.ok(s.from.vol > 0.9);
  for (const down of [12, 16, 20, 24, 32]) { const q = mix(old, to(0.6, [down])); assert.ok(down - bar(q.inPos) - q.bars / 2 >= Math.min(8, q.bars / 2), `breakdown at ${down}: ${JSON.stringify(q)}`); assert.ok(q.cut == null || q.cut >= q.bars); }
});
test('genre: told apart by the groove', () => {
  const read = (f) => (k, t0) => f(k, Math.round((t0 / BAR) * 32) % 8), bars = Array.from({ length: 40 }, (_, i) => i * BAR), punchy = feelOf(read((k, i) => [[200, 160, 40, 10, 10, 10, 10, 10], [180, 60, 10, 10, 90, 20, 10, 10], [20, 10, 10, 10, 150, 60, 10, 10]][k][i]), bars, BAR), full = feelOf(read((k, i) => 100 + 10 * (i % 2)), bars, BAR);
  assert.ok(punchy > 0 && full < 0, `${punchy} ${full}`); assert.ok(switches({ feel: punchy }, { feel: full })); assert.ok(!switches({ feel: -0.4 }, { feel: 0.4 })); assert.ok(!switches({}, { feel: 2 })); assert.equal(feelOf(() => 1, bars.slice(0, 5), BAR), null);
});
test('four decks: the extra decks follow the one that leads, and never in a circle', () => {
  const D = (...on) => ['A', 'B', 'C', 'D'].map((n, id) => ({ id, n, track: {}, playing: on.includes(n), sync: false })), who = (d, i, x) => guideOf(d, d[i], x).n;
  assert.equal(who(D('A', 'B'), 3, -1), 'A'); assert.equal(who(D('A', 'B'), 3, 1), 'B'); assert.equal(who(D('B'), 2, -1), 'B'); assert.equal(who(D('C'), 3, 0), 'C'); assert.equal(who(D('C'), 0, 0), 'C'); assert.equal(who(D('B', 'C'), 0, 0), 'B'); assert.equal(who(D(), 0, 0), 'B'); assert.equal(who(D('D'), 2, 0), 'A');
  const d = D('C'); d[2].sync = true; assert.equal(guideOf(d, d[0], 0).n, 'B');
});
const peaks = (seed, secs = 200, shift = 0) => { let r = seed; const v = Array.from({ length: secs + 20 }, () => [0, 1, 2].map(() => (r = (r * 16807) % 2147483647) % 256)); return [0, 1, 2].map((k) => Uint8Array.from({ length: secs * 150 }, (_, i) => v[Math.floor((i / 150 + shift) * 1)][k])); };
test('repeats: the same recording under another name is one song; other versions are not', async () => {
  const t = (id, title, p, extra = {}) => ({ id, title, size: 1, p, a: { bpm: 128, duration: 200 }, ...extra }), all = [t(1, 'Ocean (Extended Mix)', peaks(7)), t(2, 'track final 2', peaks(7, 200, 1), { map: { tv: 1 } }), t(3, 'Ocean (Instrumental)', peaks(7)), t(4, 'Another Song', peaks(99))];
  const g = await repeats(all, async (x) => outline(x.p)); assert.deepEqual(g.map((x) => x.map((y) => y.id)), [[2, 1]]);
  const a = t(5, 'Together x Heroes', null), b = t(6, 'Together', null, { a: { bpm: 128, duration: 230 } }); assert.ok(!repeated(a, { ...b, title: 'Something Else' }, 0.68)); assert.ok(!repeated(a, b, 0.55)); assert.ok(repeated(a, { ...a }, 0.55));
});
