import assert from 'node:assert/strict';
import { Windows } from '../src/windows.js';
import { test } from './harness.mjs';

/** Two windows on one channel, and a clock. */
function two() {
  const t = { now: 0 }, state = [{}, {}], ch = [{}, {}]; ch.forEach((c, i) => (c.postMessage = (data) => ch[1 - i].onmessage({ data })));
  const w = [0, 1].map((i) => new Windows(() => state[i], ch[i], () => t.now)); return { t, state, w };
}
test('windows: one hears when music plays in the other, and when it stops', () => {
  const { state, w: [a, b] } = two(); assert.equal(a.playing, false); state[1].playing = true; b.tell(); assert.equal(a.playing, true); assert.equal(b.playing, false); assert.equal(a.preparing, false);
  state[1].playing = false; state[1].preparing = true; b.tell(); assert.equal(a.playing, false); assert.equal(a.preparing, true);
});
test('windows: a closed or silent window is forgotten', () => {
  const { t, state, w: [a, b] } = two(); state[1].playing = true; b.tell(); b.tell(true); assert.equal(a.playing, false); b.tell(); t.now = 4000; assert.equal(a.playing, true); t.now = 6000; assert.equal(a.playing, false);
});
