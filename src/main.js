import { Engine, EFFECTS, PARTS } from './engine.js';
import { health } from './health.js';
import { voicesAtHand, prepare, listen, hold, copies, study as studySong } from './stems.js';
import { partners, pair, guesses, planOf, judge, PairFinder, GREAT, GOOD } from './match.js';
import { Windows } from './windows.js';
import { Study, isDone, QUIET, VERSION as STUDIED } from './study.js';
import { sleep } from './sleep.js';
import { Library, scan, isAudio, SAMPLE } from './library.js';
import { sameTempo } from './analysis.js';
import { AutoDJ, unsure } from './automix.js';
import { sectionsOf, cuePoints, roughCues, COLOR } from './structure.js';
import { partial } from './whole.js';
import { introOf, leaving } from './leave.js';
import { Sampler } from './sampler.js';
import { knob, drawWave, drawOverview, drawMeter, drawMeters, drawPeaks, drawJog, drawText, drawLights, jogInput, CUE_COLORS } from './widgets.js';
import { h, popup, menu, ask, closePopup, refreshPopup } from './popup.js';
import { DEMOS, renderDemo } from './demo.js';
import { encodeWav } from './formats.js';
import { beatAt, camelotName, keyName, keyDistance, transpose, fmtTime, clamp, mod, matchRatio } from './music.js';
import { EXTRA } from './guide.js';
import { reach } from './mashup.js';
import { bringLibrary, saveLibrary, inApp } from './move.js';
import { session, standby } from './session.js';

const $ = (q, el = document) => el.querySelector(q), $$ = (q, el = document) => [...el.querySelectorAll(q)];
const COLORS = ['#58a9d0', '#f0686d', '#e0a93f', '#b48af0'], FILL = ['#2f7396', '#a83a3f', '#8a621a', '#6a46a8'], LETTER = ['A', 'B', 'C', 'D'];
const press = (el, on) => { const v = String(!!on); if (el.getAttribute('aria-pressed') !== v) el.setAttribute('aria-pressed', v); };
const text = (el, t) => { if (el.textContent !== t) el.textContent = t; };
const btn = (label, onclick, props = {}) => h('button', { textContent: label, onclick, ...props });
const toggle = (label, on, onclick, props = {}) => h('button', { textContent: label, onclick, 'aria-pressed': String(!!on), ...props });
/** Make a button act the moment it is pressed, not when it is let go. Keyboard presses still work as usual. */
const quick = (b) => {
  const act = b.onclick; let done = false;
  b.onpointerdown = (e) => { if (!e.button) { done = true; act.call(b, e); } };
  b.onclick = (e) => { const skip = done && e.detail > 0; done = false; if (!skip) act.call(b, e); };
  return b;
};
const store = { get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, set: (k, v) => localStorage.setItem(k, JSON.stringify(v)) };
const svg = (d, w = 12) => `<svg width="${w}" height="12" viewBox="0 0 ${w} 12" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const ICON = { play: svg('M1 1h3v10H1zM6 1h3v10H6zM12 1l9 5-9 5z', 22), eject: svg('M6 1l5 6H1zM1 9h10v2H1z'), stop: svg('M2 2h8v8H2z'), prev: svg('M1 1h2v10H1zM11 1v10L4 6z'), next: svg('M9 1h2v10H9zM1 1v10l7-5z'), left: svg('M9 1v10L2 6z'), right: svg('M3 1v10l7-5z'),
  less: '<svg width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6.5 1L1.500 6l5 5"/></svg>', more: '<svg width="8" height="12" viewBox="0 0 8 12" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M1.500 1l5 5-5 5"/></svg>',
  gear: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><circle cx="12" cy="12" r="5"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5M4 4l4 4M16 16l4 4M20 4l-4 4M8 16l-4 4"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 4l12-2v14a3.500 3 0 1 1-2-2.700V7l-8 1.300V19a3.500 3 0 1 1-2-2.700z"/></svg>' };
const art = (url) => (url ? h('img', { src: url, alt: '' }) : h('div', { className: 'cover', innerHTML: ICON.note }));
/** Windows narrower than the design shrink the whole surface instead of squeezing it. */
let scale = 1;
const fitWindow = () => { scale = clamp(innerWidth / 1480, 0.5, 1); document.documentElement.style.setProperty('--z', scale); };
fitWindow(); addEventListener('resize', fitWindow);
/** Horizontal faders show how far along they are. */
const fillBar = (r) => r.style.setProperty('--v', `${((r.value - r.min) / (r.max - r.min)) * 100}%`);
addEventListener('input', (e) => e.target.type === 'range' && fillBar(e.target), true);
let toastTimer;
const toast = (msg) => { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 4500); };

const moved = await bringLibrary((x) => text($('#status'), `Moving your library in… ${Math.round(x * 100)}%`)).catch((e) => { console.warn(e); return 0; });
const engine = await Engine.create(), lib = new Library(engine.ctx, () => engine.decks.some((d) => d.playing)), sampler = new Sampler(engine);
engine.addEventListener('stuck', () => { const n = +sessionStorage.restarts || 0; if (!inApp || n >= 3) return toast('The sound of this window has stopped. Close it and open it again.'); sessionStorage.restarts = n + 1; location.hash = auto.enabled ? '#start' : ''; location.reload(); });
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => engine.ctx.state !== 'running' && engine.ctx.resume(), true);

// ---------------------------------------------------------------- loading
const tickets = [0, 0, 0, 0];
async function loadDeck(deck, track) {
  if (!track.a) throw new Error(track.error || 'still being analysed');
  const ticket = ++tickets[deck.id], { buffer, peaks } = await lib.audio(track);
  const both = await copies(buffer);
  if (ticket !== tickets[deck.id]) throw new Error('another track was loaded instead');
  if (deck.playing) deck.pause();
  deck.load(track, buffer, peaks, both);
  buffers[deck.id] = buffer;
  firstWords(deck);
  if (track.a.duration >= SAMPLE) split(deck, deck.voice || store.get('split', true) || (auto.enabled && ['mashup', 'vocal'].includes(auto.opts.style))); // have the parts ready before they are needed
}
const buffers = [];
/** Split the track on a deck, and remember where it is sung. */
async function split(deck, make = true) {
  const t = deck.track, had = t.map; if (deck.parts.state === 'working') return;
  if (deck.parts.state !== 'ready') {
    const buffer = buffers[deck.id] || (await lib.audio(t)).buffer; if (deck.track !== t) return;
    await prepare(deck, t, buffer, make, deck.voice); if (buffers[deck.id] === buffer) buffers[deck.id] = null; // the deck has its own copy: this one is not needed any more
  }
  if (deck.track !== t || deck.parts.state !== 'ready') return;
  if (t.map !== had || !t.autoCues) learned(t);
  firstWords(deck);
  if (t.words || listening.has(t)) return;
  listening.add(t);
  try { const w = await listen(t, () => engine.decks.some((d) => d.track === t)); if (w) { t.words = w; learned(t); } } catch { /* the words are a bonus: everything works without them */ } finally { listening.delete(t); }
}
const listening = new Set();
/** The app has found out more about how a song is built: set its cues, and let Auto DJ use it. */
/** Put the vocal deck at its first words, unless you moved it. */
function firstWords(deck) {
  const t = deck.track; if (!deck.voice || !t || deck.playing || Math.abs(deck.cue - t.a.mixIn) > 0.01) return;
  const c = cuePoints(t)?.find((x) => x.name === 'Vocal in'); if (c) { deck.cue = c.at; deck.seek(c.at); }
}
const introText = (t) => { const i = introOf(t); return i ? `${i.extended ? 'Extended, ' : ''}${i.bars} bars, then ${{ breakdown: 'a breakdown', vocals: 'vocals', drop: 'its drop', song: 'the song' }[i.then]}` : 'No beat to mix over'; };
function setCues(t) {
  const cues = cuePoints(t) || roughCues(t), ours = t.autoCues ? t.cues.join() === t.autoCues : t.cues.every((c) => c == null); // never touch cues you set, moved or cleared
  if (!cues?.length || !ours || !store.get('autoCue', true)) return false;
  t.cues = t.cues.map((_, i) => cues[i]?.at ?? null); t.names = Object.fromEntries(cues.map((c, i) => [i, c.name])); const was = t.autoCues; t.autoCues = t.cues.join(); return was !== t.autoCues;
}
function learned(t) {
  setCues(t);
  if (lib.get(t.id)) lib.save(t);
  auto.learned(t); if (chosen === t) renderInfo();
}
/** You say what its tempo is (null: what was found): the song is read again by it, so its bars, drops and cues fit, and that stays. */
async function setTempo(t, bpm) {
  if (!t?.a) return; if (bpm != null && !(bpm >= 40 && bpm <= 220)) return toast('Type a tempo between 40 and 220 BPM.');
  toast(bpm ? `Reading “${t.title}” again at ${+bpm.toFixed(2)} BPM…` : `Finding the tempo of “${t.title}” again…`);
  try { await lib.retempo(t, bpm); } catch (e) { toast(`Couldn't read “${t.title}” again: ${e.message}`); return; }
  for (const d of engine.decks) if (d.track === t) d.sendGrid();
  learned(t); auto.replan(true); dirty = dirtyLib = true; toast(`“${t.title}” is now ${t.a.bpm.toFixed(2)} BPM.`);
}
/** A box to type the right tempo in. */
function tempoBox(t) {
  const i = h('input', { type: 'text', inputMode: 'decimal', className: 'tempo', value: t.a.bpm.toFixed(2).replace(/\.?0+$/, ''), ariaLabel: `Tempo of ${t.title}`, title: 'Wrong? Type the right BPM and press Return' });
  let done = false; const go = () => { const v = parseFloat(i.value.replace(',', '.')); if (done || Math.abs(v - t.a.bpm) < 0.006) return; const two = v >= 47 && v < 95 ? v * 2 : v; if (sameTempo(two, t.a.bpm, 1e-4) && Math.abs(two - t.a.bpm) < 0.02) return toast(`${v} and ${two} BPM are the same beat: it is counted as ${two}.`); done = true; setTempo(t, two || 0).then(() => { done = false; if (i.isConnected && t.a) i.value = String(+t.a.bpm.toFixed(2)); }); }; // 85 is counted as 170, as the songs are built
  i.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { go(); i.blur(); } if (e.key === 'Escape') { done = true; i.blur(); } }; i.onfocus = () => i.select(); return i;
}
/** Called when a part is touched: split the track now if that hasn't happened, and say what is going on. */
function needParts(deck) {
  const s = deck.parts.state;
  if (s === 'ready') return;
  if (s === 'missing') return toast('Splitting is not set up on this computer. Run stems/setup.sh once, then restart PA5510N.');
  if (s === 'error') toast(`Couldn't split this track: ${deck.parts.error}. Trying again…`); else toast('Splitting this track. Your change is heard as soon as it is ready.');
  split(deck);
}
const auto = new AutoDJ(engine, lib, loadDeck, split, sleep); auto.vocalDeck = () => (four ? engine.decks[3] : null); auto.voices = voicesAtHand;
Object.assign(window, { dj: { engine, lib, auto, sampler, get study() { return study; } } }); // handy in the browser console

/** Load by hand: asks first whenever music is playing. */
async function userLoad(id, track) {
  let deck = engine.decks[id];
  const extra = deck.id >= EXTRA, other = extra ? engine.decks.find((d) => d !== deck && d.playing) || engine.guide(deck) : engine.other(deck), name = (d) => `Deck ${LETTER[d.id]}`;
  if (deck.playing) {
    const free = !extra && !other.playing;
    const r = await ask({ title: `${name(deck)} is playing “${deck.track.title}”`, text: `Are you sure you want to load “${track.title}” here? The track that is playing will stop.` + (free ? ` You can put it on ${name(other)} instead and keep the music going.` : ''),
      buttons: [{ label: 'Cancel' }, { label: 'Replace it', value: 'here', main: !free }, ...(free ? [{ label: `Use ${name(other)}`, value: 'other', main: true }] : [])] });
    if (!r?.value) return;
    if (r.value === 'other') deck = other;
  } else if (other.playing && !store.get('loadWithoutAsking', false)) {
    const r = await ask({ title: `“${other.track.title}” is playing`, text: `Are you sure you want to load “${track.title}” on ${name(deck)} while ${name(other)} is playing? The music will not stop.`, remember: "Don't ask me again", buttons: [{ label: 'Cancel' }, { label: 'Load it', value: 'yes', main: true }] });
    if (!r?.value) return;
    if (r.remember) store.set('loadWithoutAsking', true);
  }
  if (!track.a && !track.error) { toast(`Analysing ${track.title}…`); try { await lib.ready(track); } catch (e) { return toast(`Couldn't load ${track.title}: ${e.message}`); } }
  while (auto.loading) await new Promise((r) => setTimeout(r, 50));
  const live = auto.enabled && auto.phase === 'play' && auto.cur === deck, o = engine.guide(deck);
  try {
    await loadDeck(deck, track);
    if (extra && !four) setLayout(true);
    if (deck.voice && o.track) { // a voice has to be in key with the music under it
      const s = reach(track.a.key, o.key); if (s) deck.set('semis', s, 'auto'); const far = Math.abs(matchRatio(track.a.bpm, o.bpm) - 1);
      if (far > 0.08) toast(`${track.title} is far from the tempo of deck ${LETTER[o.id]}, so its voice may sound stretched.`); else if (s === null) toast(`The keys of ${track.title} and deck ${LETTER[o.id]} may clash.`);
    }
    if (o.playing && (!auto.enabled || extra)) deck.toggleSync(true); // stay matched to what is playing
    if (live) { auto.startedAt = deck.cue; auto.plan = null; deck.play(); auto.remember(track); }
  } catch (e) { toast(`Couldn't load ${track.title}: ${e.message}`); }
}

// ---------------------------------------------------------------- decks
const BEATS = [[0.25, '¼'], [0.5, '½'], [0.75, '¾'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16'], [32, '32']];
const LOOPS = [[1 / 16, '1/16'], [0.125, '1/8'], [0.25, '1/4'], [0.5, '1/2'], [1, '1'], [2, '2'], [4, '4'], [8, '8'], [16, '16'], [32, '32']];
const loopName = (b) => LOOPS.find(([v]) => Math.abs(v - b) < 1e-3)?.[1] ?? (b ? b.toFixed(1) : '4');
const PAGES = { cues: 'Hot cues', loops: 'Loops', roll: 'Loop roll', jump: 'Beat jump', parts: 'Stems', tricks: 'Tricks', sampler: 'Sampler' };

const views = engine.decks.map((deck) => {
  const el = $('#deck' + deck.id), L = LETTER[deck.id], other = () => engine.guide(deck);
  el.setAttribute('aria-label', 'Deck ' + L); el.setAttribute('role', 'region');
  const slots = store.get('slots' + deck.id, ['echo', 'reverb', 'flanger']);
  let page = store.get('page' + deck.id, 'cues'), extra = store.get('extra' + deck.id, 'loops'), loopSize = 4, range = 0.08;
  el.innerHTML = `
    <div class="info"><div class="badge">${L}</div>${deck.voice ? '<i class="vox">VOCALS</i>' : ''}<div class="art"></div><div class="name"><b></b><span></span></div>
      <div class="tools"><button class="wide gridb" title="Fix the beat grid, set mix points" aria-haspopup="dialog">EDIT</button><button class="wide tap" title="Tap along to set the BPM">TAP</button>
        <button class="back" aria-label="Back 4 beats" title="Back 4 beats">${ICON.left}</button><button class="fwd" aria-label="Forward 4 beats" title="Forward 4 beats">${ICON.right}</button><button class="prev" aria-label="Previous cue" title="Previous cue or start">${ICON.prev}</button><button class="next" aria-label="Next cue" title="Next cue">${ICON.next}</button></div>
      <div class="read"><div class="beats" aria-hidden="true"><canvas></canvas></div><input class="bpm" inputmode="decimal" aria-label="Deck ${L} BPM" title="Type a tempo" disabled>
        <button class="mt" title="Master tempo: hold the key when the tempo changes">MT</button><div class="keys2"><button class="kd" aria-label="Key down a semitone" title="Key down a semitone">${ICON.left}</button><button class="lab" title="Back to the original key">KEY</button><button class="ku" aria-label="Key up a semitone" title="Key up a semitone">${ICON.right}</button><button class="keybtn more" title="Change key" aria-haspopup="dialog"></button></div></div>
      <canvas class="overview" aria-label="Track overview. Click to jump."></canvas>
      <div class="times"><span>ELAPSED<canvas class="el" aria-hidden="true"></canvas></span><span>REMAIN<canvas class="re" aria-hidden="true"></canvas></span><div class="roles"><i class="lead">MASTER</i><i class="follow">SYNC</i></div></div></div>
    <div class="body">
      <div class="ctl">
        <div class="sec fxsec"><button class="strip2 fxb" title="All effects" aria-haspopup="dialog"><span>FX</span></button><div class="fx"></div></div>
        <div class="sec partsec"><button class="strip2 pmenu" title="Quick choices for vocals, instruments and beats" aria-haspopup="menu"><span>STEMS</span></button><div class="parts"></div></div>
        <div class="sec padsec"><button class="strip2 edit" title="Edit cues, loops or pads" aria-haspopup="dialog"><span>PADS</span></button><div class="padbox"><div class="tabs"></div><div class="pads"></div></div></div>
        <div class="sec loopsec"><button class="strip2 lmenu" title="Loop menu, saved loops" aria-haspopup="dialog"><span>LOOP</span></button><div class="loops">
          <button class="slim third lb" aria-label="Move loop back a beat" title="Move the loop back a beat">${ICON.left}</button><span class="cap third">MOVE</span><button class="slim third lf" aria-label="Move loop forward a beat" title="Move the loop on a beat">${ICON.right}</button>
          <button class="third half" aria-label="Halve loop">${ICON.less}</button><button class="third loop" title="Loop on or off"></button><button class="third dbl" aria-label="Double loop">${ICON.more}</button><button class="in" title="Start a loop here">IN</button><button class="out" title="End the loop here">OUT</button></div></div>
      </div>
      <div class="platter">
        <div class="jogbox"><canvas class="jog" tabindex="0" role="slider" aria-label="Deck ${L} jog wheel" title="Drag to scratch. Drag the rim or scroll to nudge."></canvas><button class="round eject" aria-label="Eject" title="Take the track off this deck">${ICON.eject}</button><button class="round stop" aria-label="Stop" title="Stop and go back to the cue. Again: to the start.">${ICON.stop}</button><button class="pill vinyl" title="On: drag the wheel to scratch. Off: dragging nudges the beat.">VINYL</button><button class="pill slip" title="On: after a scratch or loop, carry on where the track would have been">SLIP</button><button class="pill klock" role="switch" aria-label="Deck ${L} key lock" title="On: the key stays the same when the tempo changes. Off: the pitch moves with the tempo, like vinyl.">KEY LOCK<b></b></button></div>
        <div class="pitch"><button class="tval" title="Tempo range and reset" aria-haspopup="menu">+0.0</button><input type="range" class="v" step="0.0005" value="0" aria-label="Deck ${L} tempo, down is faster" title="Down is faster. Double-click to reset."><button class="orig" aria-label="Deck ${L}: back to the original BPM" title="Back to the original BPM">RESET</button></div>
        <div class="bend"><button class="slow" aria-label="Slow down while held" title="Hold to fall back">−</button><button class="fast" aria-label="Speed up while held" title="Hold to push ahead">+</button></div>
        <div class="transport"><button class="cue" title="Paused: set the cue point, hold to preview. Playing: go back to it.">CUE</button><button class="play">${ICON.play}</button><button class="sync" title="Match the other deck's tempo and beat, and stay matched">SYNC</button></div>
      </div>
    </div>`;
  const q = (s) => $(s, el), sr = engine.ctx.sampleRate;
  const save = () => { lib.save(deck.track); auto.replan(); dirty = true; };
  const need = (fn) => (...a) => (deck.track ? fn(...a) : toast(`Load a track on deck ${L} first.`));

  // Vocals, instruments and beats
  const setPart = (k, v) => { deck.set(k, v); needParts(deck); }, solo = (...on) => { deck.only(...on); needParts(deck); };
  const hears = (...on) => Object.keys(PARTS).every((k) => (deck.p[k + '.on'] && deck.p[k] > 0) === on.includes(k));
  const MIXES = [['Full track', 'vocals', 'inst', 'beats'], ['Vocals only', 'vocals'], ['Instrumental', 'inst', 'beats'], ['Beats only', 'beats'], ['No beats', 'vocals', 'inst']];
  const partEls = Object.entries(PARTS).map(([k, name]) => {
    const b = quick(toggle(name === 'Instruments' ? 'Instr.' : name, true, need(() => setPart(k + '.on', !deck.p[k + '.on'])), { title: `${name} on or off` })), f = h('input', { type: 'range', className: 'h', min: 0, max: 1, step: 0.01, value: 1, ariaLabel: `Deck ${L} ${name.toLowerCase()} level`, title: 'Level. Double-click for full.' });
    f.oninput = () => { if (!deck.track) { f.value = deck.p[k]; return; } if (!deck.p[k + '.on']) deck.set(k + '.on', true); setPart(k, +f.value); }; f.ondblclick = () => deck.track && setPart(k, 1);
    return { k, b, f };
  });
  const partMenu = q('.pmenu'); partMenu.onclick = need((e) => menu(e.currentTarget, MIXES.map(([n, ...on]) => ({ label: n, on: hears(...on), act: () => solo(...on) }))));
  q('.parts').append(...partEls.map(({ b, f }) => h('div', { className: 'part' }, b, f)));

  // Effects: three slots on the deck, all of them in the pop-up.
  const amount = (k) => { const i = h('input', { type: 'range', className: 'h', min: 0, max: 1, step: 0.01, value: deck.p[k + '.amt'], ariaLabel: `${EFFECTS[k].name} amount`, title: 'Amount' }); fillBar(i); i.oninput = () => deck.set(k + '.amt', +i.value); return i; };
  const drawSlots = () => q('.fx').replaceChildren(...slots.map((k, i) => h('div', { className: 'slot' }, quick(toggle(EFFECTS[k].name, deck.p[k], () => deck.set(k, !deck.p[k]), { 'data-fx': k })),
    btn('', (e) => menu(e.currentTarget, Object.entries(EFFECTS).map(([id, f]) => ({ label: f.name, on: id === k, act: () => { slots[i] = id; store.set('slots' + deck.id, slots); drawSlots(); dirty = true; } }))), { className: 'more', ariaLabel: `Choose effect for slot ${i + 1}`, title: 'Choose an effect' }),
    Object.assign(amount(k), { id: `amt${deck.id}${i}` }),
    h('button', { className: 'gear', innerHTML: ICON.gear, disabled: !EFFECTS[k].beats, ariaLabel: `${EFFECTS[k].name} timing`, title: EFFECTS[k].beats ? 'Timing' : 'No timing for this effect', onclick: (e) => menu(e.currentTarget, BEATS.map(([v, t]) => ({ label: `Every ${t} beat${v > 1 ? 's' : ''}`, on: deck.p[k + '.beats'] === v, act: () => deck.set(k + '.beats', v) }))) }))));
  drawSlots();
  const fxPopup = (e) => popup(e.currentTarget, `Deck ${L} effects`, () => Object.entries(EFFECTS).map(([k, f]) => {
    const out = h('output', { textContent: Math.round(deck.p[k + '.amt'] * 100) + '%' }), r = amount(k); r.addEventListener('input', () => (out.textContent = Math.round(r.value * 100) + '%'));
    return h('div', { className: 'fxrow' }, toggle(f.name, deck.p[k], () => deck.set(k, !deck.p[k])), r, out,
      f.beats ? h('select', { ariaLabel: f.name + ' timing', onchange: (ev) => { deck.set(k + '.beats', +ev.target.value); ev.target.blur(); } }, BEATS.map(([v, t]) => new Option(`${t} beat${v > 1 ? 's' : ''}`, v, false, deck.p[k + '.beats'] === v))) : h('span'));
  }), { width: 400, color: FILL[deck.id] });

  // Cues
  const setCue = (i, at = deck.snap(deck.time())) => { deck.track.cues[i] = at; save(); };
  const wipeCue = (i) => { deck.track.cues[i] = null; if (deck.track.names) delete deck.track.names[i]; save(); };
  const hitCue = (i) => (deck.track.cues[i] == null ? setCue(i) : deck.jumpTo(deck.track.cues[i]));
  const cuesPopup = need((e) => popup(e.currentTarget, `Deck ${L} cues`, () => [
    ...deck.track.cues.map((c, i) => h('div', { className: 'cuerow' },
      h('button', { className: 'n' + (c != null ? ' set' : ''), style: c != null ? `background:${CUE_COLORS[i]}` : '', textContent: i + 1, title: c != null ? 'Jump here' : 'Set here', onclick: () => hitCue(i) }),
      h('input', { value: deck.track.names?.[i] || '', placeholder: c != null ? 'Name this cue' : 'Empty', disabled: c == null, maxLength: 14, ariaLabel: `Cue ${i + 1} name`, onchange: (ev) => { (deck.track.names ??= {})[i] = ev.target.value.trim(); save(); }, onkeydown: (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') ev.target.blur(); } }),
      h('output', { textContent: c != null ? fmtTime(c) : '' }), btn(c != null ? 'Move' : 'Set', () => setCue(i), { title: 'Put this cue at the current position' }), btn('×', () => wipeCue(i), { disabled: c == null, ariaLabel: `Delete cue ${i + 1}` }))),
    h('div', { className: 'line even' }, btn('Suggest cues', suggest, { title: 'Fill empty cues with the vocal, chorus, drops, breaks and outro' }), btn('Clear all', () => { deck.track.cues.fill(null); deck.track.names = {}; save(); }))], { width: 350, color: FILL[deck.id] }));
  const suggest = () => {
    const t = deck.track, a = t.a, bar = 240 / a.bpm, spots = [['Intro', a.mixIn], ['Drop', a.introEnd], ['Middle', a.offset + Math.round((a.introEnd + a.outro) / 2 / (bar * 8)) * bar * 8], ['Outro', a.outro]], found = cuePoints(t)?.map((c) => [c.name, c.at]);
    for (const [n, at] of found || spots) { const i = t.cues.indexOf(null); if (i >= 0 && at < a.duration && !t.cues.some((c) => c != null && Math.abs(c - at) < bar / 2)) { t.cues[i] = Math.max(0, at); (t.names ??= {})[i] = n; } }
    save();
  };

  // Loops
  const loopsPopup = need((e) => popup(e.currentTarget, `Deck ${L} loops`, () => { const on = deck.state.loop, t = deck.track; return [
    h('div', { className: 'grid8' }, LOOPS.map(([v, n]) => toggle(n, on && Math.abs(deck.loopBeats - v) < 1e-3, () => { loopSize = v; deck.setLoop(v); }, { ariaLabel: `Loop ${n} beats` }))),
    h('div', { className: 'line even' }, btn('Loop in', () => deck.loopIn()), btn('Loop out', () => deck.loopOut() || toast('Press Loop in first, then Loop out a little later.')), on ? btn('Exit', () => deck.region(null)) : btn('Reloop', () => { const l = deck.lastLoop; deck.region(l.a, l.b); }, { disabled: !deck.lastLoop })),
    h('div', { className: 'line even' }, btn('◂ Move 1', () => deck.moveLoop(-1), { disabled: !on }), btn('Move 1 ▸', () => deck.moveLoop(1), { disabled: !on }), btn('◂ Move 4', () => deck.moveLoop(-4), { disabled: !on }), btn('Move 4 ▸', () => deck.moveLoop(4), { disabled: !on })),
    h('hr'), ...(t.loops || []).map((l, i) => h('div', { className: 'line' }, btn(`${fmtTime(l.a)}, ${loopName(l.beats)} beats`, () => { loopSize = l.beats; deck.region(l.a, l.b, l.beats); }, { className: 'grow' }), btn('×', () => { t.loops.splice(i, 1); save(); }, { ariaLabel: 'Delete saved loop' }))),
    btn('Save this loop', () => { (t.loops ??= []).push({ a: on.a / sr, b: on.b / sr, beats: deck.loopBeats }); save(); }, { disabled: !on })]; }, { width: 300, color: FILL[deck.id] }));
  const resize = (f) => { loopSize = clamp(loopSize * f, 1 / 16, 32); if (deck.state.loop) { const l = deck.state.loop, b = clamp(deck.loopBeats * f, 1 / 16, 64); loopSize = b; deck.region(l.a / sr, l.a / sr + (b * 60) / deck.grid.bpm, b); } dirty = true; };
  q('.in').onclick = need(() => deck.loopIn()); q('.out').onclick = need(() => deck.loopOut() || toast('Press In first, then Out a little later.'));
  q('.lb').onclick = () => deck.moveLoop(-1); q('.lf').onclick = () => deck.moveLoop(1);
  q('.half').onclick = () => resize(0.5); q('.dbl').onclick = () => resize(2); q('.loop').onclick = need(() => (deck.state.loop ? deck.region(null) : deck.setLoop(loopSize))); q('.lmenu').onclick = loopsPopup;

  // Key
  q('.kd').onclick = need(() => deck.set('semis', deck.p.semis - 1)); q('.ku').onclick = need(() => deck.set('semis', deck.p.semis + 1)); q('.lab').onclick = need(() => deck.set('semis', 0)); q('.mt').onclick = q('.klock').onclick = () => deck.set('keylock', !deck.p.keylock);
  q('.keybtn').onclick = need((e) => popup(e.currentTarget, `Deck ${L} key`, () => {
    const o = other(), base = deck.track.a.key, keys = [...Array(24).keys()].map((i) => ({ pc: i % 12, minor: i > 11 })).sort((a, b) => parseInt(camelotName(a)) - parseInt(camelotName(b)) || b.minor - a.minor);
    const best = o.track && [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6].reduce((m, s) => { const d = keyDistance(transpose(base, s), o.key); return d < m.d ? { s, d } : m; }, { s: 0, d: 99 });
    return [
      h('div', { className: 'line' }, btn('−', () => deck.set('semis', deck.p.semis - 1), { ariaLabel: 'Key down a semitone' }), h('b', { className: 'grow', style: 'text-align:center;font-size:15px', textContent: `${camelotName(deck.key)} ${keyName(deck.key)}, ${deck.p.semis ? (deck.p.semis > 0 ? '+' : '') + deck.p.semis : 'original'}` }), btn('+', () => deck.set('semis', deck.p.semis + 1), { ariaLabel: 'Key up a semitone' })),
      h('div', { className: 'line even' }, btn('Original key', () => deck.set('semis', 0)), btn(o.track ? `Match deck ${LETTER[o.id]}` : 'Match other deck', () => deck.set('semis', best.s), { disabled: !o.track })),
      h('div', { className: 'keys' }, [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((s) => { const k = transpose(base, s), fits = o.track && keyDistance(k, o.key) <= 1; const b = toggle('', deck.p.semis === s, () => deck.set('semis', s), { className: fits ? 'fit' : '' }); b.append(`${camelotName(k)} ${keyName(k)}`, h('small', { textContent: s ? (s > 0 ? '+' : '') + s : 'original' })); return b; })),
      o.track ? h('p', { textContent: `Outlined keys mix well with deck ${LETTER[o.id]} (${camelotName(o.key)}).` }) : null,
      h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: deck.p.keylock, onchange: (ev) => { deck.set('keylock', ev.target.checked); ev.target.blur(); } }), 'Key lock: hold the key when the tempo changes'),
      h('div', { className: 'line' }, h('label', { className: 'grow', textContent: 'Detected key is wrong? Set it:' }), h('select', { ariaLabel: 'Correct the detected key', onchange: (ev) => { deck.track.a.key = keys[ev.target.selectedIndex]; ev.target.blur(); save(); dirtyLib = true; } }, keys.map((k) => new Option(`${camelotName(k)} ${keyName(k)}`, '', false, camelotName(k) === camelotName(base)))))].filter(Boolean);
  }, { width: 320, color: FILL[deck.id] }));

  // Beat grid and mix points
  let taps = [], tapped;
  const regrid = (fn) => () => { const g = deck.track.a; if (fn(g) === false) return; const bar = 240 / g.bpm, under = g.offset < 0; g.offset = mod(g.offset, bar); if (g.offset > bar * (under ? 0.1 : 0.85)) g.offset -= bar; deck.sendGrid(); save(); dirtyLib = true; };
  const tap = need(regrid((g) => {
    const now = performance.now() / 1000; if (now - taps.at(-1) > 2) taps = []; taps.push(now);
    if (taps.length < 5) { toast(`Keep tapping the beat (${taps.length} of 5)`); return false; }
    const bpm = (60 * (taps.length - 1)) / (taps.at(-1) - taps[0]) / deck.p.tempo; clearTimeout(tapped); tapped = setTimeout(() => { taps = []; setTempo(deck.track, Math.round(bpm * 10) / 10); }, 1200); return false; // once you stop tapping
  }));
  q('.tap').onclick = tap;
  const hop = (n) => need(() => deck.seek(deck.time() + (n * 60) / deck.grid.bpm)), stops = () => [0, ...deck.track.cues.filter((c) => c != null)].sort((a, b) => a - b);
  q('.back').onclick = hop(-4); q('.fwd').onclick = hop(4);
  q('.prev').onclick = need(() => deck.seek(stops().filter((c) => c < deck.time() - 0.4).at(-1) ?? 0)); q('.next').onclick = need(() => { const c = stops().find((x) => x > deck.time() + 0.05); c != null ? deck.seek(c) : toast('No cue after this point.'); });
  const mark = (k) => () => { deck.track[k] = deck.snap(deck.time()); save(); };
  q('.gridb').onclick = need((e) => popup(e.currentTarget, `Deck ${L} grid and mix points`, () => [
    h('div', { className: 'line' }, h('label', { className: 'grow', textContent: 'Wrong tempo? Type the right BPM:' }), tempoBox(deck.track)),
    h('div', { className: 'line even' }, btn('BPM ÷2', () => setTempo(deck.track, deck.track.a.bpm / 2)), btn('BPM ×2', () => setTempo(deck.track, deck.track.a.bpm * 2)), btn('Tap BPM', tap)),
    h('p', { textContent: "If the beat lines don't sit on the kicks, move them here." }),
    h('div', { className: 'line even' }, btn('◂ Grid', regrid((g) => { g.offset -= 0.005; })), btn('Grid ▸', regrid((g) => { g.offset += 0.005; })), btn('Bar starts here', regrid((g) => { g.offset = deck.time(); g.phrase = 0; }))),
    btn('Restore detected BPM, grid and key', () => { const t = deck.track; if (t.found) t.a.key = t.found.key; setTempo(t, null); }), h('hr'),
    h('p', { textContent: 'Choose where Auto DJ mixes this track in and out.' }),
    h('div', { className: 'line even' }, btn(deck.track.mixIn != null ? `In ${fmtTime(deck.track.mixIn)}` : 'Mix in here', mark('mixIn')), btn(deck.track.mixOut != null ? `Out ${fmtTime(deck.track.mixOut)}` : 'Mix out here', mark('mixOut')), btn('Clear', () => { deck.track.mixIn = deck.track.mixOut = null; save(); }))], { width: 330, color: FILL[deck.id] }));
  q('.fxb').onclick = fxPopup;

  const shy = (n) => n.replace('Instruments', 'Instr.').replace('Instrumental', 'Instrum.'), DASH = ['#63b23c', '#c9822f', '#4a78d0'];
  // Performance pads. Each page gives 8 pads: { label, sub, color, lit, down, up }.
  const hold = (kind) => ({ down: () => deck.move(kind), up: () => deck.release() });
  const echoOut = () => { deck.set('echo.beats', 0.75); deck.set('echo.amt', 0.75); deck.set('echo', true); setTimeout(() => deck.set('vol', 0), 90); setTimeout(() => { deck.pause(); deck.set('echo', false); deck.set('vol', 1); }, (6 * 60000) / (deck.bpm || 120)); };
  const pads = {
    cues: () => CUE_COLORS.map((c, i) => { const at = deck.track?.cues[i], set = at != null; return { label: set ? deck.track.names?.[i] || `Cue ${i + 1}` : String(i + 1), sub: set ? fmtTime(at) : '', color: set && c, tip: set ? 'Jump here. Right-click to delete.' : 'Set a cue here', down: () => hitCue(i), alt: () => set && wipeCue(i) }; }),
    loops: () => LOOPS.slice(2).map(([v, n]) => ({ label: n, sub: v > 1 ? 'beats' : 'beat', lit: deck.state.loop && Math.abs(deck.loopBeats - v) < 1e-3, down: () => { loopSize = v; deck.setLoop(v); } })),
    roll: () => [[1 / 16, '1/16'], [0.125, '1/8'], [0.25, '1/4'], [1 / 3, '1/3'], [0.5, '1/2'], [0.75, '3/4'], [1, '1'], [2, '2']].map(([v, n]) => ({ label: n, sub: 'hold', down: () => deck.roll(v), up: () => deck.rollEnd() })),
    jump: () => [-1, -4, -16, -32, 1, 4, 16, 32].map((v) => ({ label: v > 0 ? `${v} ▸` : `◂ ${-v}`, sub: v % 4 ? 'beat' : 'beats', down: () => deck.seek(deck.time() + (v * 60) / deck.grid.bpm) })),
    parts: () => [...Object.entries(PARTS).map(([k, n]) => ({ label: shy(n), dash: DASH[Object.keys(PARTS).indexOf(k)], lit: deck.p[k + '.on'], down: () => setPart(k + '.on', !deck.p[k + '.on']) })), ...MIXES.map(([n, ...on]) => ({ label: shy(n), dash: '#b9b9be', lit: hears(...on), down: () => solo(...on) }))],
    tricks: () => [{ label: 'Brake', down: () => deck.move('brake') }, { label: 'Backspin', down: () => deck.move('spin') }, { label: 'Reverse', sub: 'hold', ...hold('reverse') }, { label: 'Censor', sub: 'hold', ...hold('censor') },
      { label: 'Echo out', down: echoOut }, { label: 'Mute', sub: 'hold', down: () => deck.set('vol', 0), up: () => deck.set('vol', 1) }, { label: 'Kill bass', sub: 'hold', down: () => deck.set('lo', -1), up: () => deck.set('lo', 0) }, { label: 'Kill highs', sub: 'hold', down: () => deck.set('hi', -1), up: () => deck.set('hi', 0) }],
    sampler: () => sampler.names.map((n, i) => ({ label: n, free: true, down: () => sampler.hit(i) })),
  };
  const padBox = q('.pads');
  const padEls = CUE_COLORS.map((_, i) => {
    const b = h('button'); let held = null;
    const down = () => { const p = pads[page]()[i]; if (!p.free && !deck.track) return toast(`Load a track on deck ${L} first.`); p.down(); held = p; };
    const up = () => { held?.up?.(); held = null; };
    b.onpointerdown = (e) => { if (e.button) return; b.setPointerCapture(e.pointerId); down(); }; b.onpointerup = b.onpointercancel = up;
    b.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); e.stopPropagation(); down(); } }; b.onkeyup = b.onblur = up;
    b.oncontextmenu = (e) => { e.preventDefault(); if (deck.track) pads[page]()[i].alt?.(); };
    padBox.append(b); return b;
  });
  const TABS = [['parts', 'Stems'], ['cues', 'Cues'], ['roll', 'Roll']], open = (k) => { page = k; store.set('page' + deck.id, k); if (!TABS.some(([t]) => t === k)) { extra = k; store.set('extra' + deck.id, k); } dirty = true; };
  const tabEls = TABS.map(([k, n]) => [k, toggle(n, false, () => open(k), { title: PAGES[k] })]), more = toggle('', false, () => open(extra)), pick = (e) => menu(e.currentTarget, ['loops', 'jump', 'tricks', 'sampler'].map((k) => ({ label: PAGES[k], on: k === page, act: () => open(k) })));
  q('.tabs').append(...tabEls.map(([, b]) => b), h('div', {}, more, btn('', pick, { className: 'more', ariaLabel: 'More pad pages', title: 'More pad pages' })));
  const drawPads = () => {
    for (const [k, b] of tabEls) press(b, k === page); press(more, page === extra); text(more, { jump: 'Jump' }[extra] || PAGES[extra]);
    pads[page]().forEach((p, i) => { const b = padEls[i], html = p.label + '|' + (p.sub || ''), dash = p.color || p.dash || (p.lit ? COLORS[deck.id] : ''); if (b.dataset.k !== html) { b.dataset.k = html; b.replaceChildren(p.label, ...(p.sub ? [h('small', { textContent: p.sub })] : [])); } b.className = p.color ? 'set' : page === 'cues' ? 'empty' : ''; b.style.setProperty('--dash', dash || '#101012'); b.title = p.tip || ''; p.lit != null ? press(b, p.lit) : b.removeAttribute('aria-pressed'); });
  };
  q('.edit').onclick = (e) => (page === 'cues' ? cuesPopup : ['loops', 'roll'].includes(page) ? loopsPopup : pick)(e);

  // Transport
  q('.stop').onclick = need(() => { const at = !deck.playing && Math.abs(deck.time() - deck.cue) < 0.01; deck.pause(); deck.seek(at ? 0 : deck.cue); });
  q('.eject').onclick = need(async () => {
    if (auto.enabled && [auto.cur, auto.next, auto.guest.owner && auto.guest.d, auto.feature.active && auto.feature.d].includes(deck)) return toast('Auto DJ is using this deck. Turn it off first.');
    if (deck.playing && !(await ask({ title: `Eject “${deck.track.title}”?`, text: 'It is playing, so the music on this deck will stop.', buttons: [{ label: 'Cancel' }, { label: 'Eject', value: 1, main: true }] }))?.value) return;
    tickets[deck.id]++; buffers[deck.id] = null; closePopup(); deck.eject();
  });
  deck.vinyl = store.get('vinyl' + deck.id, true);
  q('.vinyl').onclick = () => { deck.vinyl = !deck.vinyl; store.set('vinyl' + deck.id, deck.vinyl); dirty = true; }; q('.slip').onclick = () => deck.set('slip', !deck.p.slip);
  for (const [c, v] of [['.slow', -0.04], ['.fast', 0.04]]) { const b = q(c), bend = (x) => { deck.bend = x; deck.pushRate(); }; b.onpointerdown = (e) => { b.setPointerCapture(e.pointerId); bend(v); }; b.onpointerup = b.onpointercancel = b.onblur = () => deck.bend && bend(0); b.onkeydown = (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); bend(v); } }; b.onkeyup = () => bend(0); }
  q('.play').onclick = need(() => (deck.playing ? deck.pause() : deck.play()));
  const cue = q('.cue'); let preview = false;
  cue.onpointerdown = (e) => {
    if (!deck.track) return toast(`Load a track on deck ${L} first.`);
    cue.setPointerCapture(e.pointerId);
    if (deck.playing) { deck.pause(); deck.seek(deck.cue); } else if (Math.abs(deck.time() - deck.cue) > 0.01) { deck.cue = deck.snap(deck.time()); deck.seek(deck.cue); } else { deck.play(); preview = true; }
  };
  cue.onpointerup = cue.onpointercancel = () => { if (preview) { preview = false; deck.pause(); deck.seek(deck.cue); } };
  cue.onkeydown = (e) => { if (e.key === 'Enter' && deck.track) { deck.pause(); deck.seek(deck.cue); } };
  q('.sync').onclick = () => deck.toggleSync() || toast('Load a track on another deck to use sync.');

  for (const c of ['play', 'stop', 'sync', 'in', 'out', 'loop', 'half', 'dbl', 'lb', 'lf', 'back', 'fwd', 'prev', 'next', 'kd', 'ku', 'lab']) quick(q('.' + c));

  // Tempo
  const slider = q('.pitch input'), setRange = (r) => { range = r; slider.min = -r; slider.max = r; dirty = true; };
  slider.oninput = () => deck.set('tempo', 1 + +slider.value); slider.ondblclick = q('.orig').onclick = () => original();
  /** Back to the song's own BPM. A synced deck has to let go of the other one first, or it would be pulled straight back. */
  const original = need(() => { const o = other(), was = deck.sync && Math.abs(matchRatio(deck.grid.bpm, o.bpm) - 1) > 1e-4; if (was) deck.sync = false; deck.set('tempo', 1, was || !deck.sync ? 'user' : 'sync'); if (was) toast(`Deck ${L} is back at ${deck.grid.bpm.toFixed(2)} BPM. Sync is off.`); });
  q('.tval').onclick = (e) => menu(e.currentTarget, [{ label: 'Original tempo', act: () => original() }, '-', ...[0.06, 0.08, 0.16, 0.5].map((r) => ({ label: `Slider reaches ±${r * 100}%`, on: r === range, act: () => setRange(r) }))]);
  setRange(0.08);
  const bpm = q('.bpm');
  bpm.onchange = () => { const v = parseFloat(bpm.value), r = v / deck.grid?.bpm; if (r >= 0.5 && r <= 2) { if (Math.abs(r - 1) > range) setRange(Math.abs(r - 1) <= 0.16 ? 0.16 : 0.5); deck.set('tempo', r); } else toast('Enter a tempo between half and double the original.'); bpm.blur(); dirty = true; };
  bpm.onkeydown = (e) => { if (e.key === 'Enter') bpm.blur(); }; bpm.onfocus = () => bpm.select();

  // Jog wheel and waveforms
  const jog = q('.jog'), wave = $('#wave' + deck.id), over = q('.overview');
  jogInput(jog, deck);
  let grab = null;
  wave.onpointerdown = (e) => { if (deck.track) { wave.setPointerCapture(e.pointerId); grab = { x: e.clientX, t: deck.time() }; deck.scratch(grab.t); } };
  wave.onpointermove = (e) => { if (grab) deck.scratch(clamp(grab.t - ((e.clientX - grab.x) / scale / pps) * deck.p.tempo, 0, deck.duration)); };
  wave.onpointerup = wave.onpointercancel = () => { if (grab) deck.release(); grab = null; };
  const seekTo = (e) => deck.track && ((r) => deck.seek(clamp((e.clientX - r.left) / r.width, 0, 1) * deck.duration))(over.getBoundingClientRect());
  over.onpointerdown = (e) => { over.setPointerCapture(e.pointerId); seekTo(e); }; over.onpointermove = (e) => e.buttons && seekTo(e);

  for (const target of [el, wave]) {
    const ok = (e) => e.dataTransfer.types.includes('track') || isFiles(e);
    target.addEventListener('dragover', (e) => { if (ok(e)) { e.preventDefault(); target.classList.add('over'); } });
    target.addEventListener('dragleave', (e) => { if (!target.contains(e.relatedTarget)) target.classList.remove('over'); });
    target.addEventListener('drop', async (e) => {
      target.classList.remove('over');
      const t = lib.get(e.dataTransfer.getData('track'));
      if (t) { e.preventDefault(); return userLoad(deck.id, t); }
      if (!isFiles(e)) return;
      e.preventDefault(); e.stopPropagation(); $('#drop').hidden = true;
      const [first] = await addFiles(await dropped(e));
      if (first) userLoad(deck.id, first);
    });
  }

  let shownArt; const role = (c, on) => q(c).classList.toggle('on', !!on);
  const showArt = async (t) => { if (shownArt === t) return; shownArt = t; q('.art').replaceChildren(...(t ? [art(null)] : [])); const u = t && (await lib.cover(t)); if (u && shownArt === t) q('.art').replaceChildren(art(u)); };
  const refresh = () => {
    const p = deck.p, t = deck.track, on = deck.state.loop;
    showArt(t); el.classList.toggle('playing', deck.playing);
    text(q('.name b'), t ? t.title : ''); text(q('.name span'), t ? (deck.voice && deck.parts.state !== 'ready' ? (deck.parts.state === 'working' ? `Taking the vocals out, ${Math.round((deck.parts.progress || 0) * 100)}%` : deck.parts.state === 'error' ? "Couldn't take the vocals out" : 'Getting the vocals ready…') : t.artist || 'Unknown artist') : deck.voice ? 'Drag a song here to hear only its vocals' : 'Drag a track here');
    bpm.disabled = !t; if (document.activeElement !== bpm) bpm.value = t ? deck.bpm.toFixed(2) : '';
    text(q('.keybtn'), t ? `${camelotName(deck.key)} ${keyName(deck.key)}` : '–'); q('.keybtn').style.color = t && other().track && keyDistance(deck.key, other().key) <= 1 ? 'var(--go)' : '';
    text(q('.lab'), p.semis ? (p.semis > 0 ? '+' : '−') + Math.abs(p.semis) : 'KEY'); press(q('.mt'), p.keylock);
    if (!slider.matches(':active')) slider.value = p.tempo - 1;
    q('.orig').classList.toggle('lit', !!t && Math.abs(p.tempo - 1) > 1e-4);
    const pc = (p.tempo - 1) * 100; text(q('.tval'), (pc > -0.05 ? '+' : '') + (Math.abs(pc) < 0.05 ? 0 : pc).toFixed(1));
    press(q('.sync'), deck.sync); press(q('.play'), deck.playing); q('.play').ariaLabel = deck.playing ? 'Pause' : 'Play';
    role('.follow', deck.sync); role('.lead', engine.decks.some((d) => d !== deck && d.sync && d.track && engine.guide(d) === deck) || (deck.playing && !deck.sync && !engine.decks.some((d) => d !== deck && d.playing)));
    press(q('.vinyl'), deck.vinyl); press(q('.slip'), p.slip); press(q('.klock'), p.keylock); q('.klock').ariaChecked = String(p.keylock); text(q('.klock b'), p.keylock ? 'ON' : 'OFF');
    if (on && deck.loopBeats) loopSize = deck.loopBeats;
    press(q('.loop'), on); text(q('.loop'), loopName(loopSize)); press(q('.in'), deck.inPoint != null); q('.lb').disabled = q('.lf').disabled = !on;
    const ps = deck.parts?.state; q('.partsec').classList.toggle('busy', !!t && ps !== 'ready');
    for (const { k, b, f } of partEls) { press(b, !!t && p[k + '.on']); if (!f.matches(':active')) f.value = p[k]; fillBar(f); }
    text($('span', partMenu), ps === 'working' ? Math.round((deck.parts.progress || 0) * 100) + '%' : 'STEMS'); partMenu.ariaLabel = ps === 'working' ? 'Splitting this track. Quick choices' : 'Quick choices for vocals, instruments and beats';
    $$('[data-fx]', el).forEach((b, i) => { press(b, p[b.dataset.fx]); const r = $(`#amt${deck.id}${i}`); if (!r.matches(':active')) r.value = p[b.dataset.fx + '.amt']; fillBar(r); });
    drawPads();
  };
  const clockText = (s) => `${Math.floor(s / 60)}:${(Math.floor((s % 60) * 10) / 10).toFixed(1).padStart(4, '0')}`;
  /** The parts that move with the music. */
  const elapsed = q('.el'), remain = q('.re'), beats = q('.beats canvas'), tick = (t) => {
    const has = !!deck.track, n = has ? mod(Math.floor(beatAt(deck.grid, t) + 1e-3), 4) : -1, left = Math.max(0, deck.duration - t) / deck.p.tempo;
    drawText(elapsed, has ? clockText(t) : '', '#ededee'); drawText(remain, has ? clockText(left) : '', deck.playing && left < 30 ? '#ffc24b' : '#ededee'); drawLights(beats, n, COLORS[deck.id]);
    q('.cue').classList.toggle('at', has && !deck.playing && Math.abs(t - deck.cue) < 0.01);
  };
  return { deck, el, jog, wave, over, refresh, tick };
});

// ---------------------------------------------------------------- mixer
const strips = engine.decks.map((deck) => {
  const pct = (v) => (v > 0 ? '+' : '') + Math.round(v * 100), ks = {}, box = h('div', { className: 'knobs' });
  for (const [k, label] of [['trim', 'Gain'], ['hi', 'High'], ['mid', 'Mid'], ['lo', 'Low'], ['filter', 'Filter']]) {
    const show = k === 'filter' ? (v) => (v ? (v < 0 ? 'Low ' : 'High ') + Math.abs(Math.round(v * 100)) : 'Off') : k === 'trim' ? pct : (v) => (v <= -1 ? 'Kill' : pct(v));
    box.append((ks[k] = knob(label, { text: show, color: COLORS[deck.id], onInput: (v) => deck.set(k, v) })));
    ks[k].setAttribute('aria-label', `Deck ${LETTER[deck.id]} ${label}`); ks[k].title = 'Drag up or down. Double-click to reset.';
  }
  const vol = h('input', { type: 'range', className: 'v', min: 0, max: 1, step: 0.01, value: 1, ariaLabel: `Deck ${LETTER[deck.id]} volume`, title: 'Volume' });
  vol.oninput = () => deck.set('vol', +vol.value);
  // Decks C and D choose where the crossfader takes them: with A, with B, or always heard.
  const SIDES = [[-1, '◂ A'], [0, 'THRU'], [1, 'B ▸']]; let side = null;
  if (deck.id >= EXTRA) { deck.side = store.get('side' + deck.id, deck.side); engine.route(); side = btn('', () => { deck.side = deck.side === 1 ? -1 : deck.side + 1; store.set('side' + deck.id, deck.side); engine.route(); show(); }, { className: 'side' }); const show = () => { text(side, SIDES.find(([v]) => v === (deck.with || deck).side)[1]); side.title = `Crossfader: ${deck.side ? `fades with deck ${deck.side < 0 ? 'A' : 'B'}` : 'does not affect this deck'}. Click to change.`; }; show(); engine.addEventListener('transport', show); }
  $('#mixer').append(h('div', { className: 'strip ' + ['a', 'b', 'a deckc extra', 'b deckd extra'][deck.id] }, h('span', { className: 'who', textContent: deck.voice ? 'VOX' : LETTER[deck.id] }), box, vol, ...(side ? [side] : [])));
  return { ks, vol };
});
const meters = h('canvas'), samp = h('input', { type: 'range', className: 'v', min: 0, max: 1, step: 0.01, value: sampler.volume, ariaLabel: 'Sampler volume', title: 'Sampler volume' });
samp.oninput = () => (sampler.volume = +samp.value);
$('#mixer').append(h('div', { className: 'mid' }, meters, h('div', { className: 'lab3' }, ...['C', 'A', 'M', 'B', 'D'].map((x) => h('span', { textContent: x, className: 'CD'.includes(x) ? 'extra' : '' }))), btn('SAMPLER', () => { showPane('side', true); showSide('samples'); }, { title: 'Show the sampler' }), samp));
const cross = h('input', { type: 'range', min: -1, max: 1, step: 0.01, value: 0, ariaLabel: 'Crossfader', title: 'Double-click to centre' });
cross.oninput = () => engine.setCross(+cross.value); cross.ondblclick = () => engine.setCross(0);
$('#mixer').append(h('div', { className: 'cross' }, h('span', { textContent: 'A' }), cross, h('span', { textContent: 'B' })));
$('#master').oninput = (e) => engine.setMaster(+e.target.value); engine.setMaster(0.92); fillBar($('#master'));
var four = store.get('four', true);
/** Two decks, or four: C as an extra deck and D for vocals only. */
function setLayout(on) { four = on; store.set('four', on); document.body.classList.toggle('four', on); text($('#layout'), on ? '4 decks' : '2 decks'); fitWindow(); dirty = dirtyLib = true; }
$('#layout').onclick = () => (four && engine.decks.some((d) => d.id >= EXTRA && d.playing) ? toast('Stop decks C and D first.') : setLayout(!four));
$('#quantize').onclick = (e) => { engine.quantize = !engine.quantize; press(e.currentTarget, engine.quantize); };

$('#rec').onclick = async () => {
  if (!engine.rec) { engine.startRecording(); $('#rec').classList.add('on'); return; }
  const blob = await engine.stopRecording(), url = URL.createObjectURL(blob);
  $('#rec').classList.remove('on'); text($('#rec span'), 'Record');
  h('a', { href: url, download: `Mix ${new Date().toLocaleString('sv').replace(/:/g, '.')}.wav` }).click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast('Mix saved to your downloads.');
};

/** `some`: only these decks have changed; the sync lights of the others go along with the next full round. */
const showKnobs = (d) => { const { ks } = strips[d.id]; for (const k in ks) ks[k].show(d.p[k]); };
function refresh(some) {
  for (const v of views) { if (some && !some.has(v.deck)) continue; v.refresh(); showKnobs(v.deck); const { vol } = strips[v.deck.id], x = String(Math.round(v.deck.p.vol * 100) / 100); if (vol.value !== x) vol.value = x; }
  cross.value = engine.cross; refreshPopup();
}

// ---------------------------------------------------------------- Auto DJ
const INTRO = { breakdown: 'a breakdown', vocals: 'vocals', drop: 'its drop', song: 'the song' };
const intoDrop = (p, t) => { const w = leaving(t); return w ? `, ${Math.round((((p.start - t.a.offset) * t.a.bpm) / 240 + (p.pre || 0) * (p.step || 1) - w.second) * 4)} beats into the drop` : ''; };
const wayOf = (p) => p.touch || (p.type === 'echo' && auto.opts.style !== 'echo' && !p.into ? 'gap' : p.type); // what the screen calls a transition
const STYLE = { bass: 'bass swap', lows: 'slow trade of the lows', pass: 'filter pass', wash: 'bass swap and echo tail', filter: 'filter sweep', echo: 'echo out', gap: 'filter fade, then the next song', mashup: 'mashup', lift: 'tempo lift into the drop', climb: 'synced intro, then a climb to its own tempo' };
const mashText = (p, c, n) => (p.over === 'to' ? `${p.parts?.[1] === 'Chorus' ? 'chorus' : 'vocals'} over ${p.parts?.[0] === 'Drop' ? 'the drop of ' : ''}“${c.track.title}”` : `music under the vocals of “${c.track.title}”`);
/** The line at the top: only touched when it says something else. */
const status = { said: null, replaceChildren(...x) { const said = x.map((e) => e.outerHTML ?? e).join(''); if (said === this.said) return; this.said = said; $('#status').replaceChildren(...x); } };
function refreshAuto() {
  press($('#auto'), auto.enabled); $('#mixnow').hidden = !(auto.enabled && auto.phase === 'play' && auto.plan); $('#skipnext').hidden = !(auto.enabled && !auto.trial && auto.phase === 'play'); $('#skipnext').disabled = !auto.canSkip;
  const s = status, b = (t) => h('b', { textContent: t }), c = auto.cur, n = auto.next;
  const f = auto.feature, over = f.plan && b(f.track.title);
  if (f.singing) s.replaceChildren('Mashup: vocals of ', over, ' over ', b(c.track.title));
  else if (auto.trying) s.replaceChildren('Getting ', b(auto.trying.voice.title), ' and ', b(auto.trying.bed.title), ' ready to mash…');
  else if (auto.error) s.replaceChildren(auto.error);
  else if (!auto.enabled) s.replaceChildren(lib.tracks.length ? 'Auto DJ is off. Turn it on to mix your library for you.' : 'Add some music to get started.');
  else if (auto.phase === 'mix' && auto.plan.entry) s.replaceChildren('Mixing ', b(c.track.title), ' into ', b(n.track.title), `, vocals first, ${Math.round((auto.progress || 0) * 100)}%`);
  else if (auto.phase === 'mix' && auto.plan.type === 'mashup') s.replaceChildren('Mashup: ', b(n.track.title), ` ${mashText(auto.plan, c, n)}, ${Math.round((auto.progress || 0) * 100)}%`);
  else if (auto.phase === 'mix' && auto.plan.pre && (auto.progress || 0) * auto.plan.bars < auto.plan.pre) s.replaceChildren(b(n.track.title), ' is running along, not heard yet. The transition starts ', b(`${Math.ceil((auto.plan.pre - (auto.progress || 0) * auto.plan.bars) * 4)} beats`), ` from now${intoDrop(auto.plan, c.track)}.`);
  else if (auto.phase === 'mix') s.replaceChildren('Mixing ', b(c.track.title), ' into ', b(n.track.title), ` with ${wayOf(auto.plan) === 'echo' ? 'an' : 'a'} ${STYLE[wayOf(auto.plan)]}, ${Math.round((auto.progress || 0) * 100)}%`);
  else if (over && c.playing && auto.phase === 'play') s.replaceChildren(`In ${fmtTime(Math.max(0, f.left()) / c.p.tempo)}: vocals of `, over, ' over this song. Next: ', b(n?.track?.title || '…'));
  else if (auto.phase === 'play' && auto.glideFrom?.climb) s.replaceChildren(b(c.track.title), ` is climbing to ${Math.round(c.grid.bpm)} BPM: ${Math.round(c.bpm)} now.`);
  else if (auto.phase === 'play' && auto.plan) { const sh = auto.plan.shift; s.replaceChildren(c.playing ? `${auto.heard >= 1 ? `Second drop: bar ${Math.floor(auto.heard) + 1}. ` : ''}In ${fmtTime((auto.plan.start - c.time()) / c.p.tempo)}: ` : 'Paused. Next: ', b(n.track.title), (auto.plan.entry ? `, vocals first, then its drop ${auto.plan.bars} bars later` : auto.plan.type === 'mashup' ? ` ${mashText(auto.plan, c, n)} for ${auto.plan.bars} bars` : ` with ${wayOf(auto.plan) === 'echo' ? 'an' : 'a'} ${STYLE[wayOf(auto.plan)]} over ${auto.plan.bars} bars${auto.plan.intro ? `, from its first kick (${auto.plan.intro.bars} bar intro, then ${INTRO[auto.plan.intro.then]})` : auto.plan.genre ? ', intro first: new genre' : auto.plan.cut != null ? ', as it breaks down' : ''}`) + (sh ? `, key ${sh > 0 ? 'up' : 'down'} ${Math.abs(sh) > 1 ? Math.abs(sh) + ' semitones' : 'a semitone'}` : '') + (auto.plan.why ? `. No mashup: ${auto.plan.why}.` : '')); }
  else if (auto.phase === 'play') s.replaceChildren(engine.decks.slice(0, 2).every((d) => d.playing) ? 'You are mixing. Auto DJ will carry on when one deck stops.' : lib.tracks.filter((t) => t.a).length < 2 ? 'Playing. Add another track so there is something to mix into.' : 'Playing. Choosing the next track…');
  else s.replaceChildren(lib.tracks.some((t) => t.a) ? 'Loading the first track…' : 'Waiting for music. Add some files to begin.');
  if (engine.rec) text($('#rec span'), 'Stop ' + fmtTime(engine.ctx.currentTime - engine.rec.at));
}
$('#auto').onclick = () => auto.setEnabled(!auto.enabled); $('#mixnow').onclick = () => auto.mixNow();
const skipNext = () => { const t = auto.skip(); if (t) toast(`Skipped “${t.title}”. Choosing another.`); }; $('#skipnext').onclick = skipNext;
auto.recent = new Map(store.get('recent', [])); auto.ways = store.get('ways', []); auto.pairs = new Map(store.get('pairs', [])); let keepSoon; engine.addEventListener('auto', () => { keepSoon ??= setTimeout(() => { keepSoon = null; const now = Date.now(); store.set('recent', [...auto.recent].filter(([, at]) => now - at < 14 * 864e5)); store.set('ways', auto.ways); store.set('pairs', [...auto.pairs]); }, 1500); }); // so the next evening is different
Object.assign(auto.opts, { mash: false }, store.get('auto', {}), { maxPlay: 0 }); // no time limit per track: every song is left 64 beats into its second drop. Mashing by itself is off until you turn it on
auto.note = (x) => fetch('/api/health', { method: 'POST', headers: { 'x-autodj': '1' }, body: JSON.stringify(x) }).catch(() => {});
const setOpt = (k, v) => { auto.setOption(k, v); store.set('auto', auto.opts); };
$('#autoset').onclick = (e) => popup(e.currentTarget, 'Auto DJ settings', () => {
  const pick = (label, k, list) => h('label', {}, label, h('select', { onchange: (ev) => { const v = ev.target.value; setOpt(k, isNaN(+v) ? v : +v); ev.target.blur(); } }, list.map(([v, t]) => new Option(t, v, false, auto.opts[k] === v))));
  const check = (label, get, set) => h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: get, onchange: (ev) => { set(ev.target.checked); ev.target.blur(); } }), label);
  return h('div', { className: 'opts' }, pick('Mix style', 'style', [['auto', 'Choose for me'], ['bass', 'Blend: bass swap, then fade out'], ['filter', 'Filter sweep'], ['echo', 'Echo out'], ['lift', 'Tempo lift: speed up, then cut'], ['vocal', 'Vocal first: new verse in, then its drop'], ['mashup', 'Mashup: vocals over instrumental']]), pick('Mix length', 'bars', [4, 8, 16, 32].map((n) => [n, n + ' bars'])),
    check('Keep it varied: other songs, other ways in', auto.opts.variety, (v) => setOpt('variety', v)), check('Mash songs by itself: vocals of one over another', auto.opts.mash, (v) => { setOpt('mash', v); setOpt('feature', true); if (!v) auto.feature.stop(); }), check('Shift the key to fit', auto.opts.matchKey, (v) => setOpt('matchKey', v)), check('Ease back to original tempo', auto.opts.glide, (v) => setOpt('glide', v)),
    h('hr'), check('Ask before loading while a track plays', !store.get('loadWithoutAsking', false), (v) => store.set('loadWithoutAsking', !v)), check('Split songs into vocals, instruments and beats when loaded', store.get('split', true), (v) => store.set('split', v)), check('Set cues on new songs: vocal, chorus, drops', store.get('autoCue', true), (v) => store.set('autoCue', v)));
}, { width: 310 });

// ---------------------------------------------------------------- learning the library
let analysing = null; // a song you asked to have analysed right now
const preparing = () => !!(analysing || auto.trying) || listening.size > 0 || engine.decks.some((d) => d.parts?.state === 'working');
/** Other open Auto DJ windows: the library run waits for their music too. */
const windows = new Windows(() => ({ playing: engine.decks.some((d) => d.playing), preparing: preparing() }));
let touched = -1e9;
for (const ev of ['pointermove', 'pointerdown', 'wheel', 'keydown', 'dragover']) addEventListener(ev, () => { const rest = performance.now() - touched; touched = performance.now(); if (rest > 1000) watchStudy(); }, { capture: true, passive: true });
const watchStudy = () => study.watch((performance.now() - touched) / 1000);
const study = new Study(lib, { sleep, hold, urgent: () => preparing() || windows.preparing, learn: (t) => studySong(t, () => lib.audio(t).then((r) => r.buffer), () => engine.decks.some((d) => d.track === t), () => learned(t), true), voices: voicesAtHand,
  busy: () => (engine.decks.some((d) => d.playing) || windows.playing ? 'paused while music plays' : preparing() ? 'getting your song ready first' : performance.now() - touched < QUIET * 1000 ? 'waiting while you use the app' : ''),
  power: async () => { const b = await navigator.getBattery?.().catch(() => null); return b ? { charging: b.charging, level: b.level } : null; } });
// First the songs asked for, then the ones Auto DJ could play, so that it soon knows their drops for sure.
study.first = (left) => left.find((t) => auto.always.has(t.id)) || left.find((t) => !auto.out(t) && leaving(t)?.ok);
const studyBox = h('div', { id: 'study' });
function renderStudy() {
  const c = study.counts(), on = study.on, left = study.left(), hours = left && (left > 5400 ? `about ${Math.round(left / 3600)} h left` : `about ${Math.max(1, Math.round(left / 60))} min left`), done = c.done + c.failed >= c.all;
  studyBox.hidden = !c.all;
  studyBox.replaceChildren(h('b', { textContent: done ? 'All songs analysed' : on ? 'Analysing your songs' : 'Song analysis' }), h('progress', { max: c.all || 1, value: c.done, ariaLabel: 'Songs analysed' }),
    h('span', { textContent: `${c.done} of ${c.all}` + (c.failed ? `, ${c.failed} failed` : '') + (on && !done && hours ? `, ${hours}` : '') }),
    ...(on && !done && (study.held || study.why || study.now) ? [h('span', { className: 'dim', textContent: study.held ? 'Waiting while you use the app' : study.why ? study.why[0].toUpperCase() + study.why.slice(1) : study.now.title })] : !on && study.why ? [h('span', { className: 'dim', textContent: study.why })] : []),
    ...(done && !c.failed ? [] : [btn(on && !done ? 'Pause' : done ? 'Try failed songs again' : c.done > 2 ? 'Continue' : 'Analyse library', () => { const go = !on || done; store.set('study', go); if (go) runStudy(true); else study.stop(); renderStudy(); }, { title: 'Finds the vocals, choruses, drops and cues of every song, in the background. Keep PA5510N open while it runs.' })]));
}
study.addEventListener('change', renderStudy);
(async () => { for (;;) { await sleep(3000); windows.tell(); await watchStudy(); } })();
addEventListener('pagehide', () => windows.tell(true)); engine.addEventListener('transport', () => windows.tell());
engine.addEventListener('transport', () => watchStudy()); engine.addEventListener('load', () => matchesLater());
let doneBefore = -1; study.addEventListener('change', () => { const d = study.counts().done; if (d !== doneBefore) { doneBefore = d; matchesLater(); } });
/** One open window works at a time. */
let studyLock;
async function analyseNow(t) {
  if (analysing) return; analysing = t; renderMatches(); watchStudy();
  while (study.now === t && study.state === 'working') await sleep(300); // the library run is on this very song: let it finish
  if (!isDone(t)) try { await studySong(t, () => lib.audio(t).then((r) => r.buffer), () => engine.decks.some((d) => d.track === t), () => learned(t)); t.studied = STUDIED; delete t.studyError; if (lib.get(t.id)) await lib.save(t); } catch (e) { toast(`Couldn't analyse “${t.title}”: ${e.message}`); }
  analysing = null; renderStudy(); renderMatches();
}
function runStudy(retry) {
  if (studyLock) return study.start(retry);
  navigator.locks.request('autodj-study', { ifAvailable: true }, (l) => { if (!l) { toast('Another PA5510N window is already analysing your songs.'); return; } studyLock = l; study.start(retry); return new Promise(() => {}); });
}

// ---------------------------------------------------------------- library
let sort = { k: 'added', d: 1 }, filter = '', folder = 'all', lists = store.get('playlists', []);
const saveLists = () => { store.set('playlists', lists); dirtyLib = true; };
const COLS = [['title', 'Title'], ['artist', 'Artist'], ['duration', 'Length'], ['bpm', 'BPM'], ['key', 'Key'], ['energy', 'Energy']];
const sortVal = (t) => (sort.k === 'key' ? (t.a ? parseInt(camelotName(t.a.key)) * 2 + (t.a.key.minor ? 0 : 1) : 99) : t[sort.k] ?? t.a?.[sort.k] ?? 0);
$('thead tr').append(...COLS.map(([k, label]) => h('th', { className: ['duration', 'bpm', 'energy'].includes(k) ? 'n' : '' }, btn(label, () => { sort = { k, d: sort.k === k ? -sort.d : 1 }; renderLibrary(); }))), h('th'));
const live = () => engine.decks.find((d) => d.playing && d.track) || engine.decks.find((d) => d.track);
const fits = (t) => { const d = live(); return !!(d && t.a && d.track !== t && keyDistance(d.key, t.a.key) <= 1); };
const nearTempo = (t) => { const r = t.a.bpm / live().bpm; return [r, r * 2, r / 2].some((x) => Math.abs(x - 1) < 0.06); };
const isSong = (t) => !t.error && !(t.a && (t.a.duration < SAMPLE || partial(t)));
let heard = new Set();
const FOLDERS = { all: ['Songs', isSong], fits: ['Mixes well now', (t) => isSong(t) && fits(t) && nearTempo(t)], fresh: ['Not played yet', (t) => isSong(t) && !heard.has(t.id)], played: ['Played', (t) => heard.has(t.id)], twins: ['Repeated tracks', (t) => !!(t.copyOf || t.copies)], never: ['Never played', (t) => auto.never.has(t.id)], voices: ['Acapellas', (t) => !!t.a && t.a.duration >= SAMPLE && partial(t) === 'voice'], samples: ['Samples and loops', (t) => !!t.a && (t.a.duration < SAMPLE || partial(t) === 'part')], bad: ["Couldn't read", (t) => !!t.error] };

const HUES = { never: '#8a8a92', all: '#3f9fe0', fits: '#5fb84a', fresh: '#c9c9ce', played: '#c058d8', twins: '#e0a93f', voices: '#b48af0', samples: '#e0762c', bad: '#d04a50' };
const folderIcon = (c) => { const x = document.createElement('i'); x.innerHTML = `<svg width="17" height="14" viewBox="0 0 17 14" fill="none" stroke="${c}" stroke-width="1.500" aria-hidden="true"><path d="M1 12.500V1.500h5l1.500 2H16v9z"/><path d="M6 6.500h5v3.500H6z" fill="${c}" stroke="none"/></svg>`; return x.firstChild; };

function renderFolders() {
  const row = (id, name, n, extra = {}) => { const b = h('button', { onclick: () => { folder = id; dirtyLib = true; $('.scroll').scrollTop = 0; }, ...extra }, folderIcon(HUES[id] || '#d8b23c'), h('span', { textContent: name }), h('small', { textContent: n.toLocaleString() })); if (folder === id) b.setAttribute('aria-current', 'true'); return b; };
  const n = Object.fromEntries(Object.keys(FOLDERS).map((k) => [k, 0])), tests = Object.entries(FOLDERS).map(([k, [, f]]) => [k, f]);
  for (const t of lib.tracks) for (const [k, f] of tests) if (f(t)) n[k]++;
  $('#folders').replaceChildren(h('h2', { textContent: 'Library' }), ...Object.entries(FOLDERS).filter(([id]) => n[id] || !['samples', 'bad', 'twins', 'voices'].includes(id)).map(([id, [name]]) => row(id, name, n[id])), h('h2', { textContent: 'Playlists' }),
    ...lists.map((l) => { const b = row(l.id, l.name, l.ids.filter((id) => lib.get(id)).length, { title: 'Drag tracks here. Right-click for options.', oncontextmenu: (e) => { e.preventDefault(); menu({ x: e.clientX, y: e.clientY }, [{ label: 'Queue all', act: () => { for (const id of l.ids) { const t = lib.get(id); if (t?.a) enqueue(t); } } }, { label: 'Rename', act: () => naming({ x: e.clientX, y: e.clientY }, l) }, { label: 'Delete playlist', act: () => { lists = lists.filter((x) => x !== l); if (folder === l.id) folder = 'all'; saveLists(); } }]); } });
      b.ondragover = (e) => { if (e.dataTransfer.types.includes('track')) { e.preventDefault(); b.classList.add('over'); } }; b.ondragleave = () => b.classList.remove('over'); b.ondrop = (e) => { const id = e.dataTransfer.getData('track'); if (id) { e.preventDefault(); if (!l.ids.includes(id)) l.ids.push(id); saveLists(); } }; return b; }),
    btn('+ New playlist', (e) => naming(e.currentTarget)), studyBox);
}
function naming(anchor, list, then) {
  const input = h('input', { className: 'text', value: list?.name || '', placeholder: 'Playlist name', maxLength: 40 });
  const done = () => { const name = input.value.trim(); if (!name) return; if (list) list.name = name; else { list = { id: 'pl' + Date.now(), name, ids: [] }; lists.push(list); } then?.(list); saveLists(); closePopup(); };
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') done(); };
  popup(anchor, list ? 'Rename playlist' : 'New playlist', () => [input, btn('Save', done, { className: 'primary' })], { width: 230, live: false }); input.focus();
}
async function removeTrack(t) {
  if (engine.decks.some((d) => d.track === t)) return toast('That track is on a deck. Load something else first.');
  const r = await ask({ title: `Remove “${t.title}”?`, text: 'It will leave your library, along with its cues and loops. Your original file is not touched.', buttons: [{ label: 'Cancel' }, { label: 'Remove', value: 1, main: true }] });
  if (r?.value) { auto.queue = auto.queue.filter((id) => id !== t.id); for (const l of lists) l.ids = l.ids.filter((id) => id !== t.id); saveLists(); await lib.remove(t); renderQueue(); }
}
/** Songs Auto DJ leaves out. Kept in a file, so that a list given to Claude counts here too, at once. */
const never = async (body) => { try { const r = await fetch('/api/never', { method: body ? 'POST' : 'GET', headers: { 'x-autodj': '1' }, body: body && JSON.stringify(body) }), ids = Object.keys(await r.json()), old = [...auto.never]; if (!r.ok || (ids.length === old.length && ids.every((x) => auto.never.has(x)))) return; auto.never = new Set(ids); if (auto.next?.track && auto.out(auto.next.track) && !auto.chosenByUser) auto.skip(); dirtyLib = true; } catch { /* the server is away: as it was */ } };
const leaveOut = async (t, on) => { await never({ id: t.id, title: on ? t.title : '' }); toast(on ? `Auto DJ won’t play “${t.title}” any more.` : `“${t.title}” is back in.`); };
const trackMenu = (at, t) => { const pl = lists.find((l) => l.id === folder); menu(at, [
  { label: auto.never.has(t.id) ? 'Let Auto DJ play this again' : 'Never play this', act: () => leaveOut(t, !auto.never.has(t.id)) },
  { label: 'Load on deck A', disabled: !!t.error, act: () => userLoad(0, t) }, { label: 'Load on deck B', disabled: !!t.error, act: () => userLoad(1, t) }, { label: 'Load on deck C', disabled: !!t.error, act: () => userLoad(2, t) }, { label: 'Vocals only, on deck D', disabled: !!t.error, act: () => userLoad(3, t) }, '-', { label: 'Play next', disabled: !t.a, act: () => enqueue(t, 0) }, { label: 'Add to end of queue', disabled: !t.a, act: () => enqueue(t) }, '-',
  ...lists.filter((l) => l !== pl).slice(0, 8).map((l) => ({ label: `Add to ${l.name}`, act: () => { if (!l.ids.includes(t.id)) l.ids.push(t.id); saveLists(); } })), { label: 'Add to new playlist…', act: () => naming(at, null, (l) => l.ids.push(t.id)) }, '-',
  ...(pl ? [{ label: `Take out of ${pl.name}`, act: () => { pl.ids = pl.ids.filter((id) => id !== t.id); saveLists(); } }] : []), { label: 'Remove from library', act: () => removeTrack(t) }]); };

// The list keeps every matching track in `view` but only builds the rows you can see.
const ROW = 28, scroller = $('.scroll'), tbody = $('tbody');
let view = [], shown = '', chosen = null, infoTimer;
/** Highlight a track and show its details on the right. */
function choosing(t) {
  if (t === chosen) return;
  const old = chosen; chosen = t; clearTimeout(infoTimer); infoTimer = setTimeout(renderInfo, 120); matchesLater();
  for (const tr of tbody.children) if (tr.track === old || tr.track === t) tr.classList.toggle('sel', tr.track === t);
}
const autoLoad = (t) => { const [A, B] = engine.decks; if (!t.error) userLoad(!A.track ? 0 : !B.track ? 1 : A.playing ? 1 : 0, t); };
scroller.onkeydown = (e) => {
  if (e.target !== scroller) return;
  const d = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[e.key];
  if (e.key === 'Enter' && chosen) { e.preventDefault(); autoLoad(chosen); }
  if (!d || !view.length) return;
  e.preventDefault();
  const i = clamp(view.indexOf(chosen) + d, 0, view.length - 1), y = i * ROW, head = 20; choosing(view[i]);
  if (y < scroller.scrollTop) scroller.scrollTop = y; else if (y + ROW + head > scroller.scrollTop + scroller.clientHeight) scroller.scrollTop = y + ROW + head - scroller.clientHeight;
};
async function renderInfo() {
  const t = chosen, box = $('#info');
  if (!t || !lib.get(t.id)) { chosen = null; box.replaceChildren(h('p', { className: 'empty', textContent: 'Choose a track to see its details.' })); return; }
  const a = t.a, wave = h('canvas'), pic = h('div', { className: 'cover', innerHTML: ICON.note }), row = (k, v) => v && h('div', {}, h('dt', { textContent: k + ':' }), h('dd', { textContent: v }));
  const stars = h('div', { className: 'stars', role: 'group', ariaLabel: 'Rating' }, [1, 2, 3, 4, 5].map((n) => btn('★', () => { t.stars = t.stars === n ? 0 : n; lib.save(t); renderInfo(); }, { className: n <= (t.stars || 0) ? 'on' : '', ariaLabel: `${n} star${n > 1 ? 's' : ''}` })));
  box.replaceChildren(wave, h('div', { className: 'top' }, pic, h('div', {}, ...(a ? [h('div', { textContent: fmtTime(a.duration) }), h('div', { className: 'bpmline' + (unsure(t) ? ' unsure' : ''), title: unsure(t) ? 'Not sure about this tempo, so Auto DJ leaves the song out. Type the right BPM.' : '' }, tempoBox(t), h('span', { textContent: unsure(t) ? 'BPM?' : a.bpm >= 160 ? `BPM (${+(a.bpm / 2).toFixed(1)})` : 'BPM' })), h('div', { textContent: `${camelotName(a.key)} ${keyName(a.key)}` })] : []))), stars, h('h3', { textContent: t.title }), h('p', { textContent: t.artist }),
    h('dl', {}, row('Energy', a && String(a.energy)), row('Intro', a && introText(t)), row('Cues', a && String(t.cues.filter((c) => c != null).length)), row('Added', new Date(t.added).toLocaleDateString()), row('Problem', t.error), row('File', t.path || t.file)));
  const secs = a && sectionsOf(t);
  if (secs) box.append(h('h4', { textContent: 'How it is built' }), h('div', { className: 'secs' }, secs.map((s) => h('button', { title: `${s.bars} bars${s.vocal != null ? `, singing from ${fmtTime(s.vocal)}` : ''}. Click to jump here when the song is on a deck.`, onclick: () => engine.decks.find((d) => d.track === t)?.jumpTo(s.at) }, h('i', { style: `background:${COLOR[s.name]}` }), h('span', { textContent: s.name }), h('span', { textContent: `${s.bars} bars` }), h('output', { textContent: fmtTime(s.at) })))));
  const [url, peaks] = await Promise.all([lib.cover(t), a ? lib.peaks(t).catch(() => null) : null]);
  if (chosen !== t) return;
  if (url && pic.isConnected) pic.replaceWith(art(url)); if (peaks) drawPeaks(wave, peaks, '#58a9d0');
}
function renderLibrary() {
  heard = new Set(auto.played);
  renderFolders();
  $$('thead th').forEach((th, i) => COLS[i]?.[0] === sort.k ? th.setAttribute('aria-sort', sort.d > 0 ? 'ascending' : 'descending') : th.removeAttribute('aria-sort'));
  const pl = lists.find((l) => l.id === folder), source = pl ? pl.ids.map((id) => lib.get(id)).filter(Boolean) : lib.tracks.filter(FOLDERS[folder]?.[1] || FOLDERS.all[1]);
  view = filter ? source.filter((t) => (t.title + ' ' + t.artist).toLowerCase().includes(filter)) : source;
  if (sort.k !== 'added') view = view.map((t) => [sortVal(t), t]).sort(([a], [b]) => (typeof a === 'string' ? COLLATE.compare(a, b) : a - b) * sort.d).map(([, t]) => t);
  const left = lib.jobs.size + lib.running;
  text($('#count'), `${view.length.toLocaleString()} file${view.length === 1 ? '' : 's'}${left ? `. Analysing, ${left.toLocaleString()} to go` : ''}`);
  $('#unlock').hidden = !lib.locked.size;
  $('#empty').hidden = view.length > 0;
  const say = !lib.tracks.length ? ['Drop music here', 'WAV, MP3, AIFF, FLAC, M4A or OGG. Tempo and key are worked out for you.'] : filter ? ['No matches', 'Try another title or artist.'] : pl ? ['This playlist is empty', 'Drag tracks onto its name on the left.'] : ['Nothing here yet', folder === 'fits' ? 'Load a track and matching ones will show up here.' : 'Tracks appear here as you play.'];
  $('#empty').replaceChildren(h('b', { textContent: say[0] }), say[1]);
  shown = ''; drawRows();
}
const COLLATE = new Intl.Collator();
function drawRows() {
  const from = Math.max(0, Math.floor(scroller.scrollTop / ROW) - 6), to = Math.min(view.length, from + Math.ceil(scroller.clientHeight / ROW) + 12), key = from + ':' + to;
  if (key === shown) return;
  shown = key;
  const gap = (n) => h('tr', { className: 'gap', 'aria-hidden': 'true' }, h('td', { colSpan: 7, style: `height:${n * ROW}px` }));
  tbody.replaceChildren(...(from ? [gap(from)] : []), ...view.slice(from, to).map((t, i) => rowFor(t, from + i)), ...(to < view.length ? [gap(view.length - to)] : []));
  lib.prioritise(view.slice(from, to));
}
scroller.addEventListener('scroll', () => requestAnimationFrame(drawRows), { passive: true });
new ResizeObserver(() => drawRows()).observe(scroller);
function rowFor(t, i) {
  const a = t.a, tr = h('tr', { draggable: !t.error, className: (heard.has(t.id) ? 'played' : '') + (i % 2 ? ' odd' : '') + (t === chosen ? ' sel' : '') });
  tr.onmousedown = () => choosing(t);
  tr.track = t; engine.decks.forEach((d) => d.track === t && tr.classList.add('on' + d.id));
  tr.ondragstart = (e) => { e.dataTransfer.setData('track', t.id); e.dataTransfer.effectAllowed = 'copyMove'; };
  tr.oncontextmenu = (e) => { e.preventDefault(); trackMenu({ x: e.clientX, y: e.clientY }, t); };
  tr.ondblclick = (e) => { if (!e.target.closest('button')) autoLoad(t); };
  const twin = t.copyOf ? lib.get(t.copyOf) : null, tag = twin ? h('small', { className: 'twin', textContent: 'repeat', title: `The same track as “${twin.title}”` }) : t.copies ? h('small', { className: 'twin best', textContent: `${t.copies + 1} copies`, title: 'You have this track more than once. This is the copy Auto DJ plays.' }) : null;
  tr.append(h('td', { className: 't', title: t.path || t.file }, ...(tag ? [tag] : []), t.title), h('td', { className: 'ar', textContent: t.artist }));
  if (a) tr.append(h('td', { className: 'n', textContent: fmtTime(a.duration) }), h('td', { className: 'n', textContent: a.bpm.toFixed(1) }), h('td', { textContent: `${camelotName(a.key)} ${keyName(a.key)}`, className: fits(t) ? 'fit' : '', title: fits(t) ? 'Mixes well with what is on the deck' : '' }), h('td', { className: 'n', textContent: a.energy }));
  else tr.append(h('td', { className: 'ar', colSpan: 4, textContent: t.error || t.status || 'Waiting' }));
  tr.append(h('td', { className: 'act' }, btn('A', () => userLoad(0, t), { disabled: !!t.error, ariaLabel: `Load ${t.title} on deck A` }), btn('B', () => userLoad(1, t), { disabled: !!t.error, ariaLabel: `Load ${t.title} on deck B` }), btn('C', () => userLoad(2, t), { className: 'extra', disabled: !!t.error, ariaLabel: `Load ${t.title} on deck C` }), btn('D', () => userLoad(3, t), { className: 'extra', disabled: !!t.error, title: 'Only its vocals', ariaLabel: `Load the vocals of ${t.title} on deck D` }), btn('⋯', (e) => trackMenu(e.currentTarget, t), { ariaLabel: `More for ${t.title}` })));
  return tr;
}
let searchTimer;
$('#search').oninput = (e) => { filter = e.target.value.toLowerCase(); clearTimeout(searchTimer); searchTimer = setTimeout(() => { scroller.scrollTop = 0; renderLibrary(); }, 90); };

function enqueue(t, at = auto.queue.length) { auto.queue = auto.queue.filter((id) => id !== t.id); auto.queue.splice(at, 0, t.id); queueChanged(); }
function queueChanged() { auto.replan(true); renderQueue(); }
// Which songs go together
const finder = new PairFinder(), frame = () => new Promise((r) => (document.hidden ? sleep(50).then(r) : requestAnimationFrame(r)));
let matchMode = 'song', matchFor = null, matchRun = 0;
/** The song the list is about: the one you picked, else the one playing or loaded. */
const subject = () => (chosen?.a && chosen.a.duration >= SAMPLE ? chosen : null) || engine.decks.find((d) => d.playing)?.track || engine.decks.find((d) => d.track)?.track || null;
async function hear(p) {
  if (engine.decks.some((d) => d.playing)) { const r = await ask({ title: 'Stop what is playing?', text: `To hear “${p.voice.title}” over “${p.bed.title}”, decks A and B are needed. The music that is playing will stop.`, buttons: [{ label: 'Cancel' }, { label: 'Play the mashup', value: 1, main: true }] }); if (!r?.value) return; }
  const j = p.part ? p : judge(p.bed, p.voice); if (!j?.part) return;
  const why = await auto.hear(p.bed, p.voice, planOf(p.bed, p.voice, j)); if (why) toast(why);
}
function matchRow(p, about) {
  const other = about && p.track, tone = p.score >= GREAT ? 'great' : p.score >= GOOD ? 'good' : p.score >= 60 ? 'ok' : 'bad';
  const li = h('li', { className: 'match ' + tone, draggable: !!other, title: p.why.join('\n') }, h('b', { textContent: p.score, ariaLabel: `${p.verdict}, ${p.score} out of 100` }),
    h('div', {}, ...(other ? [h('span', { className: 'ti', textContent: other.title }), h('span', { className: 'ar', textContent: other.artist || '' }), h('span', { className: 'how', textContent: p.voice === other ? 'Its voice over this song' : 'This voice over its music' })] : [h('span', { className: 'ti', textContent: p.voice.title }), h('span', { className: 'ar', textContent: `sung over ${p.bed.title}` })]), h('span', { className: 'why', textContent: p.why.join('. ') + '.' })),
    p.part ? btn('Hear it', () => hear(p), { title: 'Plays the moment the voice comes in' }) : h('i'));
  if (other) { li.ondragstart = (e) => e.dataTransfer.setData('track', other.id); li.oncontextmenu = (e) => { e.preventDefault(); trackMenu({ x: e.clientX, y: e.clientY }, other); }; }
  return li;
}
/** Songs that look right on paper but have not been listened to yet. */
function maybe(t) {
  const list = guesses(t, lib.tracks); if (!list.length) return [];
  return [h('h4', { className: 'plain', textContent: 'Might fit, not analysed yet' }), h('ol', {}, list.map(({ track: o, off }) => { const li = h('li', { className: 'match', draggable: true }, h('b', { textContent: '?', ariaLabel: 'Not judged yet' }), h('div', {}, h('span', { className: 'ti', textContent: o.title, title: o.title }), h('span', { className: 'ar', textContent: o.artist || '' }), h('span', { className: 'why', textContent: `Matching key. ${off < 0.005 ? 'Same tempo' : `Tempo ${(off * 100).toFixed(1)}% apart`}.` })), o.map?.tv ? h('i') : btn(analysing === o ? 'Checking…' : 'Check', () => analyseNow(o), { disabled: !!analysing, title: 'Listens to the song and judges the match. About a minute.' })); li.ondragstart = (e) => e.dataTransfer.setData('track', o.id); li.oncontextmenu = (e) => { e.preventDefault(); trackMenu({ x: e.clientX, y: e.clientY }, o); }; return li; }))];
}
async function renderMatches() {
  if (side !== 'matches') return;
  const run = ++matchRun, box = $('#matches'), t = subject(), n = study.counts(), note = (x) => h('p', { className: 'hint', textContent: x }), head = h('div', { className: 'modes' }, toggle('This song', matchMode === 'song', () => { matchMode = 'song'; renderMatches(); }), toggle('Best pairs', matchMode === 'pairs', () => { matchMode = 'pairs'; renderMatches(); }));
  const grows = n.done < n.all ? [note(`${n.done} of ${n.all} songs are analysed so far. This list grows as more are done.`)] : [], show = (...x) => { if (run !== matchRun) return false; const y = box.scrollTop; box.replaceChildren(head, ...x, ...grows); box.scrollTop = y; return true; };
  if (matchMode === 'pairs') {
    const draw = (busy) => { const top = finder.top(40, lib.tracks); return show(...(busy ? [note('Comparing songs…')] : []), h('ol', {}, top.map((p) => matchRow({ ...p, ...judge(p.bed, p.voice) }))), ...(top.length || busy ? [] : [note('No strong pairs yet.')])); };
    let last = -1e9; for (;;) { const more = finder.step(lib.tracks); if (run !== matchRun) return; if (!more) break; if (performance.now() - last > 1500) { if (!draw(true)) return; last = performance.now(); } await frame(); }
    draw(false); return;
  }
  matchFor = t;
  if (!t) return show(note('Choose a song, or load one, to see what mashes well with it.'));
  const title = h('h3', { textContent: t.title });
  if (!t.map?.tv) return show(title, note(t.a ? 'This song has not been analysed yet, so I can only guess from its key and tempo.' : 'This song is still being read.'), ...(t.a ? [btn(analysing === t ? 'Analysing… about a minute' : 'Analyse it now', () => analyseNow(t), { disabled: !!analysing, className: 'primary' })] : []), ...(t.a ? maybe(t) : []));
  const r = await partners(t, lib.tracks, frame); if (run !== matchRun) return;
  const [A, B] = engine.decks.map((d) => d.track), now = A && B && A !== B && (A === t || B === t) && pair(A, B);
  show(...(now ? [h('h4', { className: 'plain', textContent: 'On the decks now' }), h('ol', {}, matchRow({ ...now, track: A === t ? B : A }, t))] : []), title, ...(r.well.length ? [h('ol', {}, r.well.slice(0, 25).map((p) => matchRow(p, t)))] : [note('Nothing analysed so far mashes well with this song.')]), ...(r.not.length ? [h('h4', { textContent: 'Looks right, but clashes' }), h('ol', {}, r.not.slice(0, 5).map((p) => matchRow(p, t)))] : []), ...maybe(t));
}
/** Refresh the list when the song it is about changes, or more songs have been analysed. */
let matchTimer; const matchesLater = () => { if (side === 'matches') matchTimer ??= setTimeout(() => { matchTimer = null; renderMatches(); }, 250); };
let side = 'queue';
const item = (t, last, props = {}) => h('li', props, h('span', { textContent: t.title }), h('span', { textContent: t.artist }), h('small', { textContent: t.a ? fmtTime(t.a.duration) : '' }), last || h('i'));
function showSide(k) { side = k; $$('.sidetabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.side === k))); $('#samples').hidden = k !== 'samples'; $('#matches').hidden = k !== 'matches'; $('#queue').hidden = k === 'samples' || k === 'matches'; renderQueue(); renderMatches(); }
function renderQueue() {
  const list = auto.queue.map((id) => lib.get(id)), total = list.reduce((n, t) => n + (t?.a?.duration || 0), 0), count = list.filter(Boolean).length, songs = (n) => `${n} song${n === 1 ? '' : 's'}`;
  text($('#sidehead'), { queue: 'Automix', matches: 'Mashes well', samples: 'Sampler', played: 'Played' }[side]); $('#clearqueue').hidden = side !== 'queue' || !count;
  text($('#sidesub'), side === 'queue' && count ? `Total time: ${fmtTime(total)} (${songs(count)})` : side === 'played' ? songs(auto.played.length) : '');
  if (side === 'played') return $('#queue').replaceChildren(...auto.played.map((id) => lib.get(id)).filter(Boolean).reverse().map((t) => item(t)), ...(auto.played.length ? [] : [h('li', { className: 'hint', textContent: 'Tracks Auto DJ has played appear here.' })]));
  const items = list.map((t, i) => {
    if (!t) return null;
    const li = item(t, btn('×', () => { auto.queue.splice(i, 1); queueChanged(); }, { ariaLabel: 'Remove from queue: ' + t.title }), { className: 'q', draggable: true });
    li.ondragstart = (e) => e.dataTransfer.setData('track', t.id); li.ondragover = (e) => { e.preventDefault(); li.classList.add('over'); }; li.ondragleave = () => li.classList.remove('over');
    li.ondrop = (e) => { e.preventDefault(); e.stopPropagation(); const d = lib.get(e.dataTransfer.getData('track')); if (d?.a) enqueue(d, i); };
    return li;
  }).filter(Boolean);
  const lead = auto.enabled && auto.next?.track && auto.phase === 'play' ? [item(auto.next.track, auto.trial ? h('b', { textContent: LETTER[auto.next.id] }) : btn('Skip', skipNext, { title: `Ready on deck ${LETTER[auto.next.id]}. Click to pick another song instead.`, ariaLabel: 'Skip ' + auto.next.track.title }), { className: 'lead' })] : [];
  $('#queue').replaceChildren(...lead, ...items, h('li', { className: 'hint', textContent: items.length ? 'Then Auto DJ picks from your library.' : 'Drag tracks here to choose what Auto DJ plays next.' }));
}
$('#samples').append(...sampler.names.map((n, i) => quick(btn(n, () => sampler.hit(i)))));
$$('.sidetabs button').forEach((b) => (b.onclick = () => showSide(b.dataset.side)));
const showPane = (id, on) => { $('#' + id).hidden = !on; press($(`[data-pane=${id}]`), on); store.set('pane.' + id, on); };
$$('.handle').forEach((b) => { const id = b.dataset.pane; b.title = `Show or hide ${b.textContent}`; b.onclick = () => showPane(id, $('#' + id).hidden); showPane(id, store.get('pane.' + id, true)); });
$('aside').ondragover = (e) => e.dataTransfer.types.includes('track') && e.preventDefault();
$('aside').ondrop = (e) => { const t = lib.get(e.dataTransfer.getData('track')); if (t?.a) { e.preventDefault(); enqueue(t); } };
$('#clearqueue').onclick = () => { auto.queue = []; queueChanged(); };

/** items: [{ file, root?, path? }] from scan(), or plain files. */
async function addFiles(items) {
  const all = items.map((x) => (x instanceof File ? { file: x } : x)), good = all.filter((x) => isAudio(x.file.name)), copy = good.filter((x) => !x.root && !x.link && !lib.byFile.has(x.file.name + '|' + x.file.size)).reduce((n, x) => n + x.file.size, 0);
  if (!good.length) { toast('No audio files found there.'); return []; }
  try {
    if (copy > 5e8) {
      const { quota = 0, usage = 0 } = (await navigator.storage?.estimate?.()) || {}, gb = (n) => (n / 1e9).toFixed(1) + ' GB';
      if (copy > quota - usage) { await ask({ title: 'Not enough space', text: `These files need ${gb(copy)} of storage and only ${gb(quota - usage)} is available. Add fewer files at a time.`, buttons: [{ label: 'OK', main: true }] }); return []; }
      const r = await ask({ title: `Copy ${gb(copy)} of music?`, text: `This browser can't link to files where they are, so ${good.length.toLocaleString()} files would be copied into its storage. To use them where they are instead, cancel and press Add music, then Choose a folder.`, buttons: [{ label: 'Cancel' }, { label: 'Copy them', value: 1, main: true }] });
      if (!r?.value) return [];
    }
    const tracks = await lib.add(good, (n, of) => of > 200 && toast(`Adding ${n.toLocaleString()} of ${of.toLocaleString()}…`)), pl = lists.find((l) => l.id === folder);
    if (pl) { pl.ids = [...new Set([...pl.ids, ...tracks.map((t) => t.id)])]; saveLists(); }
    return tracks;
  } catch (e) { toast(e.name === 'QuotaExceededError' ? 'Not enough disk space to store these files.' : `Couldn't add files: ${e.message}`); return []; }
}
for (const id of ['#files', '#folder']) $(id).onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
/** Link files or a folder in place: through the local server, else the browser, else the plain chooser (which copies). */
async function choose(kind) {
  toast('Pick your music in the window that opens…');
  try {
    const r = await fetch('/api/choose?kind=' + kind, { method: 'POST', headers: { 'x-autodj': '1' } });
    if (r.ok) { const groups = await r.json(), items = groups.flatMap((g) => g.files.map((f) => ({ file: { name: f.path.split('/').pop(), size: f.size }, link: 'srv:' + g.id, path: f.path }))); $('#toast').hidden = true; if (groups.length) { const had = lib.tracks.length; await addFiles(items); const n = lib.tracks.length - had; toast(n ? `Added ${n.toLocaleString()} tracks. They play from where they are; nothing was copied.` : 'Those tracks are already in your library. Any copies are now links.'); } return; }
  } catch { /* no server: use the browser */ }
  const picker = window[kind === 'folder' ? 'showDirectoryPicker' : 'showOpenFilePicker'], plain = () => $(kind === 'folder' ? '#folder' : '#files').click();
  if (!picker) return plain();
  let picked;
  try { picked = await picker.call(window, kind === 'folder' ? { id: 'music', mode: 'read' } : { id: 'music', multiple: true }); } catch (e) { if (e.name !== 'AbortError') plain(); return; }
  toast('Looking for music…');
  const items = []; for (const x of [picked].flat()) items.push(...(await scan(x)));
  addFiles(items);
}
$('#unlock').onclick = async () => { if (!(await lib.unlock().catch(() => false))) toast('Some folders still need permission. Press the button again.'); };
async function addDemos() {
  toast('Making four demo tracks…');
  for (const d of DEMOS) { await new Promise((r) => setTimeout(r, 30)); const { L, R, sr } = renderDemo(d); await addFiles([new File([encodeWav([L, R], sr)], `${d.artist} - ${d.title}.wav`, { type: 'audio/wav' })]); }
}
$('#addmenu').onclick = (e) => menu(e.currentTarget, [{ label: 'Choose files…', act: () => choose('files') }, { label: 'Choose a folder…', act: () => choose('folder') }, '-', { label: 'Add demo tracks', act: addDemos }]);
async function walk(entry, out) {
  if (entry.isFile) out.push(await new Promise((ok, no) => entry.file(ok, no)));
  else { const r = entry.createReader(); for (let batch; (batch = await new Promise((ok, no) => r.readEntries(ok, no))).length;) for (const e of batch) await walk(e, out); }
}
function isFiles(e) { return !!e.dataTransfer?.types.includes('Files'); }
async function dropped(e) {
  const list = [...e.dataTransfer.items].filter((i) => i.kind === 'file'), entries = list.map((i) => i.webkitGetAsEntry?.()), handles = list.map((i) => i.getAsFileSystemHandle?.()); // both must be read before the first await
  toast('Looking for music…');
  try { const got = await Promise.all(handles); if (got.length && got.every(Boolean)) { const out = []; for (const x of got) out.push(...(await scan(x))); return out; } } catch { /* linking is not allowed here: copy instead */ }
  const files = []; for (const en of entries.filter(Boolean)) await walk(en, files); return files;
}
addEventListener('dragover', (e) => { if (isFiles(e)) { e.preventDefault(); $('#drop').hidden = false; } });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('#drop').hidden = true; });
addEventListener('drop', async (e) => { $('#drop').hidden = true; if (isFiles(e) && !e.defaultPrevented) { e.preventDefault(); addFiles(await dropped(e)); } });

// ---------------------------------------------------------------- keyboard and drawing
addEventListener('keydown', (e) => {
  if (e.target.matches('input:not([type=range]), select, .scroll') || $('dialog') || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  const k = e.key.toLowerCase(), [A, B] = engine.decks, pp = (d) => d.track && (d.playing ? d.pause() : d.play());
  if (e.code === 'Space' && !e.target.matches('button')) { pp(auto.enabled && auto.cur ? auto.cur : engine.cross <= 0 ? A : B); e.preventDefault(); } else if (k === 'z') pp(A); else if (k === 'm') pp(B);
});
let pps = 110;
const zoom = $('#zoom'), setZoom = (v) => { zoom.value = v; pps = Math.exp(v); store.set('zoom', v); };
zoom.oninput = () => setZoom(+zoom.value); zoom.ondblclick = () => setZoom(4.7); setZoom(store.get('zoom', 4.7));

var dirty = true, dirtyLib = true; const dirtyDecks = new Set(); let refreshed = 0, turned = 0, listed = 0, drawn = 0;
engine.addEventListener('param', ({ detail: d }) => { if (d.name === 'sync') dirty = true; else dirtyDecks.add(d.deck || null); });
for (const ev of ['transport', 'load']) engine.addEventListener(ev, () => (dirty = dirtyLib = true));
engine.addEventListener('auto', () => { dirty = dirtyLib = true; renderQueue(); });
lib.addEventListener('change', () => { dirtyLib = true; renderStudy(); });

let frames = 0, beatNo = 0;
function draw() {
  requestAnimationFrame(draw);
  const now = performance.now(), busy = engine.decks.some((d) => d.playing); if (now - drawn < 13) return; drawn = now; // 60 pictures a second, also on faster screens
  // The knobs Auto DJ turns are shown 20 times a second, its faders 8 times, and only on the decks they are on. The list waits a moment while music plays.
  if (dirty) { dirty = false; dirtyDecks.clear(); refreshed = now; refresh(); } else if (dirtyDecks.size) {
    if (now - turned > 48) { turned = now; for (const d of dirtyDecks) if (d) showKnobs(d); }
    if (now - refreshed > 125) { const some = new Set(dirtyDecks); dirtyDecks.clear(); refreshed = now; refresh(some); } // the faders and numbers are ordinary page parts, which cost far more to change
  }
  if (dirtyLib && (!busy || now - listed > 1000)) { dirtyLib = false; listed = now; renderLibrary(); }
  const lag = engine.ctx.outputLatency || 0;
  for (const v of views) {
    if (!four && v.deck.id >= EXTRA) continue;
    const d = v.deck, c = COLORS[d.id], t = Math.max(0, d.time() - (d.state.playing && !d.state.free ? lag * d.p.tempo : 0));
    const mark = auto.enabled && auto.plan && auto.phase === 'play' && auto.cur === d ? auto.plan.start : null;
    drawWave(v.wave, d, t, pps, c, mark);
    if (!d.playing || (beatNo + d.id) % 2 === 0) { drawOverview(v.over, d, t, c, mark); drawJog(v.jog, d, t, c); v.tick(t); } // the waveform moves 60 times a second, the rest 30, the decks by turns
  }
  if (beatNo++ % 2 === 0) {
  const [a, b, x, y] = engine.decks, m = engine.level(); drawMeter($('#mastermeter'), m); drawMeters(meters, four ? [x.level(), a.level(), m, b.level(), y.level()] : [a.level(), m, b.level()]); }
  if (frames++ % 12 === 0) { refreshAuto(); text($('#clock'), new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })); }
}
try { await lib.open(); } catch (e) { toast(`Couldn't open the library: ${e.message}`); }
lib.settleAll((t) => engine.decks.some((d) => d.track === t), (t) => t.autoCues && learned(t), () => sleep(0)).then(async (n) => { if (n) auto.replan(); let t0 = performance.now(); const rest = async () => { if (performance.now() - t0 > 6) { await sleep(engine.decks.some((d) => d.playing) ? 60 : 4); t0 = performance.now(); } }; await lib.recheck((t) => engine.decks.some((d) => d.track === t), (t) => learned(t), rest); return lib.lookOver((t) => !partial(t) && setCues(t), rest).then(() => lib.markRepeats(rest)); }).catch((e) => console.warn(e)); // then tell songs from acapellas and set cues, then find the songs that are here twice
setLayout(four); showSide('queue'); renderInfo(); draw(); renderStudy();
if (store.get('study', false) && !standby) runStudy();
// A link can open straight on a mashup or a mix: #over=<song>,<voice> or #mix=<song>,<next song>
async function openLink() {
  if (location.hash === '#start') { history.replaceState(null, '', location.pathname); await engine.ctx.resume(); if (!auto.enabled) auto.setEnabled(true); if (inApp) return; await sleep(8000); location.hash = '#export'; }
  if (location.hash === '#export') { history.replaceState(null, '', location.pathname); toast('Copying your library for the PA5510N app…'); try { const r = await saveLibrary(lib); toast(`Copied ${r.songs} songs. The PA5510N app has them now.`); } catch (e) { toast(`Couldn't copy the library: ${e.message}`); } return; }
  const m = /^#(over|mix)=([\w-]+),([\w-]+)$/.exec(location.hash), over = m?.[1] === 'over', [one, two] = m ? [lib.get(m[2]), lib.get(m[3])] : []; if (!one?.a || !two?.a) return; history.replaceState(null, '', location.pathname);
  if (engine.decks.some((d) => d.playing)) return; if (over && !four) setLayout(true);
  try {
    for (const t of [one, two]) if (!isDone(t)) { toast(`Analysing “${t.title}”…`); await analyseNow(t); }
    toast('Getting it ready…'); let go, text;
    if (over) { go = await auto.readyOver(one, two); text = `The vocals of “${two.title}” over “${one.title}”. It starts eight bars before the singing.`; }
    else { const r = await auto.readyMix(one, two); go = r.go; text = `“${one.title}” into “${two.title}”. It starts eight bars before ${{ drop: 'the second drop, where the new song comes in', late: 'the new song comes in, 32 bars after the second drop' }[r.plan.spot] || 'the new song comes in'}.`; }
    $('#toast').hidden = true;
    const r = await ask({ title: over ? 'Mashup ready' : 'Mix ready', text, buttons: [{ label: 'Not now' }, { label: 'Play', value: 1, main: true }] });
    if (r?.value) { await engine.ctx.resume(); go(); } else if (over) engine.decks[3].eject();
  } catch (e) { toast(`Couldn't play that: ${e.message}`); }
}
openLink();
// New code while you use it: see session.js
const badge = $('#update'), updates = session({ engine, lib, auto, loadDeck, toast, setLayout, isFour: () => four, isBusy: () => !!engine.rec || !!document.querySelector('dialog[open]'), badge: (t) => { text(badge, t); badge.hidden = !t; },
  onSwitch: () => { $('#master').value = engine.volume; fillBar($('#master')); press($('#quantize'), engine.quantize); dirty = dirtyLib = true; renderQueue(); setTimeout(() => store.get('study', false) && runStudy(), 2500); } });
badge.onclick = () => updates.update(); window.dj.update = updates.update; window.dj.live = updates;
never(); setInterval(() => never(), 5000); fetch('/always.json').then((r) => (r.ok ? r.json() : {})).then((x) => { auto.always = new Set(Object.keys(x)); }).catch(() => {});
health(() => ({ decks: engine.decks.map((d) => (d.track ? (d.playing ? 'P' : 'L') + d.parts.state[0] : '-')).join(' '), sound: engine.ctx.state, clock: Math.round(engine.ctx.currentTime), auto: auto.phase, voice: auto.feature.active ? auto.feature.phase : '', looks: auto.looks ? [auto.looks.n, auto.looks.sung, auto.feature.missed ? 'late' : ''].join('/') : '' }));
if (moved) toast(`Your library is here: ${moved} files, with everything already learned about them.`);
if (standby) updates.up();
