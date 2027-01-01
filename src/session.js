// New code while the music plays. The app opens the changed version behind this one, it loads the same songs, takes over at the same spot in the
// same moment, and this one goes. Only between mixes, and never if the new version doesn't work.
import { sleep } from './sleep.js';
import { inApp } from './move.js';

export const standby = inApp && location.hash === '#standby';
const post = (type, body) => globalThis.webkit.messageHandlers.app.postMessage({ type, body }), tell = (body) => post('relay', body);
const FADE = 0.04, LISTS = ['queue', 'played', 'ways', 'sung', 'startedAt', 'chosenByUser', 'fromQueue', 'way', 'lookedAt', 'glideFrom', 'rep'];
const files = () => fetch('/api/version', { headers: { 'x-autodj': '1' } }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

/** The audio clock's time at a moment of the Mac's clock (ms). The clocks move in small steps: the furthest of many looks is the true one. */
async function clock(ctx) { let off = -Infinity; for (let i = 0; i < 24; i++) { off = Math.max(off, ctx.currentTime - Date.now() / 1000); await sleep(4); } return (ms) => ms / 1000 + off; }

export function session({ engine: e, lib, auto, loadDeck, toast, setLayout, isFour, isBusy, onSwitch, badge }) {
  const waiting = () => (auto.feature.active && auto.feature.phase === 'wait' ? auto.vocalDeck() : null); // a voice lined up for later: the new version finds it again
  /** Nothing going on that a switch would spoil. */
  const calm = () => {
    const on = e.decks.filter((d) => d.playing), c = auto.cur;
    if (on.length > 1 || isBusy() || auto.loading || auto.choosing || auto.trial || auto.trying || auto.phase === 'mix' || (auto.feature.active && !waiting())) return false;
    if (on.some((d) => !d.state.playing || d.state.loop || d.state.free || d.scratching || d.rolling || d.bend || d.duration - d.time() < 12)) return false;
    return !(auto.enabled && (auto.phase === 'idle' || (auto.plan && on[0] === c && auto.plan.start - c.time() < 12) || (waiting() && auto.feature.plan?.at - c?.time() < 12)));
  };
  const state = (at) => ({
    four: isFour(), master: e.volume, quantize: e.quantize, cross: e.cross,
    decks: e.decks.map((d) => (d.track && d !== waiting() ? { id: d.id, track: d.track.id, pos: d.time(at), playing: d.playing, split: d.parts.state === 'ready', p: { ...d.p }, sync: d.sync, cue: d.cue } : null)),
    auto: { ...Object.fromEntries(LISTS.map((k) => [k, auto[k]])), ...(waiting() && { lookedAt: null }), opts: auto.opts, pairs: [...auto.pairs], recent: [...auto.recent], passed: [...auto.passed], skipped: [...auto.skipped], enabled: auto.enabled, phase: auto.phase, cur: auto.cur?.id ?? null, next: auto.next?.track ? auto.next.id : null },
  });
  const same = (s) => s && JSON.stringify(s.decks.map((d) => d && [d.id, d.track, d.playing]));
  const fade = (to, t) => { const g = e.master.gain, v = e.volume ** 2; g.cancelScheduledValues(t); g.setValueAtTime(to ? 0 : v, t); g.linearRampToValueAtTime(to ? v : 0, t + FADE); };

  // ---- the version that is playing
  let busy = false, sent = null, timer, bad = null, seen = null, took = false;
  const stop = (why) => { clearTimeout(timer); busy = false; sent = null; badge(''); post('cancel'); if (why) toast(why); };
  const limit = (ms, why) => { clearTimeout(timer); timer = setTimeout(() => { bad = seen; stop(why); }, ms); };
  const FAIL = 'The changed version doesn’t start, so I’m staying on this one.';
  async function update() { if (!inApp) return location.reload(); if (busy) return; busy = true; took = false; badge('Update: loading…'); post('standby'); limit(45000, FAIL); }
  async function whenCalm() { clearTimeout(timer); while (busy && !calm()) { badge('Update: after this mix'); await sleep(500); } return busy; }
  const old = {
    async up() { if (!(await whenCalm())) return; badge('Update: loading…'); sent = state(); limit(90000, FAIL); tell({ k: 'load', s: sent }); },
    async loaded() {
      if (!(await whenCalm())) return; const now = state(); if (same(now) !== same(sent)) return old.up(); // another song came on meanwhile
      const at = await clock(e.ctx); if (!calm()) return old.loaded(); const T = Date.now() + 450, was = auto.enabled; tell({ k: 'take', T, s: state(at(T)) }); auto.enabled = false; fade(0, at(T)); took = true;
      timer = setTimeout(() => { if (!took) return; auto.enabled = was; fade(1, e.ctx.currentTime); bad = seen; stop(FAIL); }, 4000);
    },
    playing() { took = false; clearTimeout(timer); for (const d of e.decks) if (d.playing) d.pause(); post('swap'); },
    failed({ why }) { if (!busy) return; bad = seen; stop(`${FAIL} (${why})`); },
  };
  // ---- the version that takes over
  const deckState = (d, s) => { for (const k in s.p) if (d.p[k] !== s.p[k]) d.set(k, s.p[k], 'load'); d.cue = s.cue; };
  const fresh = {
    async load({ s }) {
      auto.loading = true; setLayout(s.four); e.quantize = s.quantize;
      for (const x of s.decks) { const d = e.decks[x?.id], t = x && lib.get(x.track); if (!x || d.track === t) continue; await loadDeck(d, t); }
      for (const d of e.decks) if (d.track && !s.decks[d.id]) d.eject();
      for (const x of s.decks) if (x?.split) for (let i = 0; i < 300 && !['ready', 'error', 'missing'].includes(e.decks[x.id].parts.state); i++) await sleep(100);
      auto.loading = false; tell({ k: 'loaded' });
    },
    async take({ s, T }) {
      const { opts, pairs, recent, passed, skipped, enabled, phase, cur, next, ...rest } = s.auto; e.setMaster(s.master);
      for (const x of s.decks) if (x) { const d = e.decks[x.id]; deckState(d, x); if (!x.playing) d.seek(x.pos); }
      e.setCross(s.cross, 'auto'); Object.assign(auto, rest, { pairs: new Map(pairs), recent: new Map(recent), passed: new Set(passed), skipped: new Set(skipped) }); Object.assign(auto.opts, opts);
      const at = await clock(e.ctx), t = Math.max(at(T), e.ctx.currentTime + 0.02), late = t - at(T); fade(1, t);
      for (const x of s.decks) if (x?.playing) e.decks[x.id].play({ at: t, pos: x.pos + late * x.p.tempo });
      for (const x of s.decks) if (x?.sync) e.decks[x.id].sync = true;
      if (enabled) Object.assign(auto, { enabled, phase, cur: e.decks[cur] ?? null, next: e.decks[next] ?? null, plan: null }); auto.changed();
      await sleep(Math.max(0, T - Date.now()) + 1000 * FADE + 60); tell({ k: 'playing' }); history.replaceState(null, '', location.pathname); onSwitch(); toast('Updated. You are on the latest version.');
    },
  };
  if (inApp) addEventListener('relay', ({ detail: m }) => { const f = (standby && location.hash === '#standby' ? fresh : old)[m.k]; if (f) Promise.resolve(f(m)).catch((x) => (f === fresh[m.k] ? tell({ k: 'failed', why: x.message }) : stop(`Couldn’t switch: ${x.message}`))); });

  /** Look for changed files. Styles are swapped in place; code waits until the files have been left alone for a moment. */
  async function watch() {
    let now = await files(), last = now, ready = false; const key = (f) => JSON.stringify(f);
    for (;;) {
      await sleep(2000); if (ready && !busy && !e.decks.some((d) => d.playing)) { ready = false; update(); } const f = await files(); if (!f || !now) { now ??= f; continue; }
      const still = key(f) === key(last); last = f; if (!still || key(f) === key(now) || busy) continue;
      const changed = [...new Set([...Object.keys(f), ...Object.keys(now)])].filter((k) => f[k] !== now[k]); now = f; seen = key(f); if (seen === bad) continue;
      if (changed.every((k) => k === 'style.css')) { const l = document.querySelector('link[rel=stylesheet]'), n = l.cloneNode(); n.href = 'style.css?' + Date.now(); n.onload = () => l.remove(); l.after(n); continue; }
      if (inApp) { ready = true; badge('Update ready: click, or it loads when nothing plays'); } else badge('Load the update'); // never in the middle of your music
    }
  }
  watch(); return { update, calm, state, up: () => tell({ k: 'up' }) };
}
