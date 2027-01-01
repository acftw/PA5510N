import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';
import { test } from './harness.mjs';
const make = (heals) => { const log = [], e = Object.create(Engine.prototype); let k = 0; e.decks = [{ playing: true }]; e.emit = (n) => log.push(n); e.ctx = { state: 'running', currentTime: 1, suspend: async () => { log.push('suspend'); }, resume: async () => { log.push('resume'); if (++k >= heals) e.ctx.runs = true; } }; return { e, log }; };
test('sound: a clock that stands still is restarted, then reported; one that runs, or has nothing to play, is left alone', async () => {
  const warn = console.warn; console.warn = () => {};
  const run = async ({ e }, n) => { for (let i = 0; i < n; i++) { if (e.ctx.runs) e.ctx.currentTime += 0.5; e.awake(); if (i % 3 === 0) await new Promise((r) => setTimeout(r, 65)); } };
  const a = make(1); await run(a, 14); assert.deepEqual(a.log, ['suspend', 'resume']);
  const b = make(99); await run(b, 11); assert.equal(b.log.filter((x) => x === 'stuck').length, 1);
  const c = make(1); c.e.ctx.runs = true; await run(c, 8); assert.deepEqual(c.log, []);
  const d = make(1); d.e.decks = [{ playing: false }]; await run(d, 8); assert.deepEqual(d.log, []); console.warn = warn;
});
