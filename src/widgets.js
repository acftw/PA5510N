// Rotary knob and waveform drawing.
import { clamp, beatAt } from './music.js';
import { PEAK_RATE } from './analysis.js';
import { sectionsOf, COLOR } from './structure.js';

export const CUE_COLORS = ['#ff6b6b', '#ffc24b', '#8fd16a', '#5cc8a8', '#6aa8ff', '#b08cff', '#ff8cc6', '#d9d4c7'];

/** A dial from min to max. Drag up/down, scroll, arrow keys; double-click resets. */
export function knob(label, { min = -1, max = 1, reset = 0, step = 0.02, color = '#ddd', text = (v) => Math.round(v * 100), onInput }) {
  const el = document.createElement('div');
  el.className = 'knob'; el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  for (const [k, v] of Object.entries({ label, valuemin: min, valuemax: max })) el.setAttribute('aria-' + k, v);
  const cv = document.createElement('canvas'), name = document.createElement('span'); el.append(cv, name);
  const turn = (v) => ((deg(v) - 90) * Math.PI) / 180, paint = () => {
    const { g, w } = fit(cv); if (!w) return; g.scale(w / 40, w / 40); g.lineWidth = 6;
    const arc = (a, b, c) => { g.beginPath(); g.arc(20, 20, 17, Math.min(a, b), Math.max(a, b)); g.strokeStyle = c; g.stroke(); }, at = turn(value), from = turn(reset);
    arc(turn(min), turn(max), '#202023'); if (Math.abs(at - from) > 0.017) arc(from, at, color);
    g.beginPath(); g.moveTo(20 + 5 * Math.cos(at), 20 + 5 * Math.sin(at)); g.lineTo(20 + 18 * Math.cos(at), 20 + 18 * Math.sin(at)); g.strokeStyle = '#e4e4e6'; g.lineWidth = 2.5; g.stroke();
  };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { sizes.delete(cv); if (!Number.isNaN(value)) paint(); }).observe(cv);
  const deg = (v) => -135 + ((v - min) / (max - min)) * 270;
  let value = NaN;
  el.show = (v) => {
    if (Math.abs(v - value) < 1e-4) return;
    value = v;
    paint();
    el.setAttribute('aria-valuenow', v.toFixed(2)); el.setAttribute('aria-valuetext', text(v));
    if (drag) name.textContent = text(v);
  };
  let drag = null;
  const put = (v) => { v = clamp(v, min, max); if (Math.abs(v - reset) < 0.025) v = reset; el.show(v); onInput(v); };
  name.textContent = label;
  el.onpointerdown = (e) => { el.setPointerCapture(e.pointerId); drag = { y: e.clientY, v: value }; };
  el.onpointermove = (e) => { if (drag) put(drag.v + ((drag.y - e.clientY) / 130) * (max - min) * (e.shiftKey ? 0.25 : 1)); };
  el.onpointerup = el.onpointercancel = () => { drag = null; name.textContent = label; };
  el.ondblclick = () => put(reset);
  el.addEventListener('wheel', (e) => { e.preventDefault(); put(value - Math.sign(e.deltaY) * step); }, { passive: false });
  el.onkeydown = (e) => {
    const d = { ArrowUp: step, ArrowRight: step, ArrowDown: -step, ArrowLeft: -step }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); value += d; const v = value; value = NaN; el.show(clamp(v, min, max)); onInput(clamp(v, min, max)); }
    if (e.key === 'Home') put(reset);
  };
  el.show(reset);
  return el;
}

// Asking the page how big a canvas is makes it lay everything out again, so each one is asked only when its size changes.
const sizes = new WeakMap(), watcher = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver((list) => { for (const { target } of list) sizes.delete(target); });
function sizeOf(cv) {
  let s = sizes.get(cv);
  if (!s) { if (!cv.watched) { cv.watched = true; watcher?.observe(cv); } s = [cv.clientWidth, cv.clientHeight]; if (watcher && s[0] && cv.isConnected) sizes.set(cv, s); }
  return s;
}
export function fit(cv) {
  const r = devicePixelRatio || 1, [w, h] = sizeOf(cv);
  if (cv.width !== Math.round(w * r) || cv.height !== Math.round(h * r)) { cv.width = Math.round(w * r); cv.height = Math.round(h * r); }
  const g = cv.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  return { g, w, h };
}

// Dark, middle and light shade for the bass, middle and treble of each deck's waveform.
const SHADES = { '#58a9d0': ['#1f5674', '#3d8db4', '#8fd0ee'], '#f0686d': ['#7c2227', '#cf474d', '#ffa3a6'], '#e0a93f': ['#6e4c10', '#b9832a', '#f7d58c'], '#b48af0': ['#4a2f78', '#8a5fd0', '#dcc6ff'] };
/** On the vocal deck only the voice is drawn: how much of the sound at time `t` is singing, 0 to 1. Null on other decks, or while the song is not split. */
const voiceOf = (deck) => { const m = deck.voice && deck.track?.map; if (!m) return null; return (t) => { const i = Math.floor(t * 4), v = m.v[i] || 0; return v < 6 ? 0 : Math.min(1, (1.6 * v) / (v + (m.m[i] || 0) * 0.5 + (m.d[i] || 0) * 0.5)); }; };
const LAYERS = (c) => { const [a, b, d] = SHADES[c]; return [[0, a, 1, 1], [1, b, 1, 0.72], [2, d, 1, 0.5]]; };

/** Scrolling waveform. `pps` = pixels per second of real time, so matched decks show beats lined up. */
const seen = new WeakMap(), lastAt = new WeakMap();
/** Skip drawing when nothing visible has changed. */
function unchanged(cv, deck, ...parts) {
  if (lastAt.get(cv) !== parts[0]) { lastAt.set(cv, parts[0]); seen.delete(cv); return false; } // it is moving: no need to compare the rest
  const tr = deck.track, sig = [tr?.id, ...sizeOf(cv), devicePixelRatio, ...parts, tr && [tr.cues, tr.mixIn, tr.mixOut, tr.a.bpm, tr.a.offset, !!tr.map?.k, tr.words?.length, Object.values(tr.names || {})].join()].join('|');
  if (seen.get(cv) === sig) return true;
  seen.set(cv, sig); return false;
}

const TILE = 400, tiles = new WeakMap(), widths = new Map();
const widthOf = (g, text) => { let w = widths.get(text); if (w === undefined) { if (widths.size > 500) widths.clear(); widths.set(text, (w = g.measureText(text).width)); } return w; };
/** The waveform is painted once, in strips, and the strips are moved along: thousands of bars a frame become three pictures. */
function strips(cv, deck, s, h, color, t0, t1, put) {
  const r = devicePixelRatio || 1, sung = voiceOf(deck); let c = tiles.get(cv);
  if (!c || c.peaks !== deck.peaks || c.h !== h || c.r !== r || c.sung !== !!sung || c.map !== (sung && deck.track.map) || Math.abs(s / c.s - 1) > 0.04) tiles.set(cv, (c = { peaks: deck.peaks, h, r, s, sung: !!sung, map: sung && deck.track.map, at: new Map(), spare: c?.h === h && c.r === r ? [...c.spare, ...c.at.values()] : [] }));
  const span = TILE / c.s, i0 = Math.max(0, Math.floor(t0 / span)), i1 = Math.floor(Math.min(t1, deck.duration) / span);
  for (const [i, o] of c.at) if (i < i0 - 1 || i > i1 + 1) { c.at.delete(i); c.spare.push(o); }
  c.spare.length = Math.min(c.spare.length, 6);
  for (let i = i0; i <= i1; i++) {
    let o = c.at.get(i);
    if (!o) {
      o = c.spare.pop() || Object.assign(document.createElement('canvas'), { width: Math.ceil(TILE * r), height: Math.round(h * r) }); c.at.set(i, o);
      const q = o.getContext('2d'); q.setTransform(1, 0, 0, 1, 0, 0); q.globalAlpha = 1; q.clearRect(0, 0, o.width, o.height); q.setTransform(r, 0, 0, r, 0, 0);
      const step = Math.max(1, Math.ceil((1.5 * PEAK_RATE) / c.s)), bw = Math.max(1, (step / PEAK_RATE) * c.s - 0.4), from = Math.floor((i * span * PEAK_RATE) / step) - 1, to = Math.ceil(((i + 1) * span * PEAK_RATE) / step), mid = h / 2;
      for (const [b, col, al, scale] of LAYERS(color)) {
        if (sung && !b) continue; // no bass in a voice
        const p = deck.peaks[b]; q.fillStyle = col; q.globalAlpha = al; q.beginPath();
        for (let j = Math.max(0, from); j <= to; j++) {
          let m = 0; for (let k = j * step; k < (j + 1) * step && k < p.length; k++) if (p[k] > m) m = p[k];
          const at = (j * step) / PEAK_RATE, y = (m / 255) * (mid - 6) * scale * (sung ? sung(at) : 1);
          if (y > 0.4) q.rect((at - i * span) * c.s, mid - y, bw, y * 2);
        }
        q.fill();
      }
    }
    put(o, i * span, span);
  }
}
export function drawWave(cv, deck, t, pps, color, plan) {
  if (unchanged(cv, deck, t, pps, plan, deck.p.tempo, deck.state.loop?.a, deck.state.loop?.b, deck.inPoint)) return;
  const { g, w, h } = fit(cv), mid = h / 2, cx = Math.round(w / 2);
  if (!deck.track) return;
  const a = deck.track.a, s = pps / (deck.p.tempo || 1), x = (sec) => cx + (sec - t) * s;
  const t0 = t - cx / s, t1 = t + (w - cx) / s;
  if (deck.state.loop) {
    const sr = deck.engine.ctx.sampleRate; g.fillStyle = color; g.globalAlpha = 0.2;
    g.fillRect(x(deck.state.loop.a / sr), 0, x(deck.state.loop.b / sr) - x(deck.state.loop.a / sr), h); g.globalAlpha = 1;
  }
  strips(cv, deck, s, h, color, t0, t1, (o, at, span) => g.drawImage(o, x(at), 0, (span * s * o.width) / (TILE * (devicePixelRatio || 1)), h));
  g.globalAlpha = 1;
  const beatPx = (60 / a.bpm) * s, every = beatPx < 9 ? 4 : 1;
  const low = deck.id % 2 === 0; // both decks' beat marks meet in the middle, so you can see them line up
  for (let b = Math.ceil(beatAt(a, Math.max(0, t0)) / every) * every; b <= beatAt(a, Math.min(t1, deck.duration)); b += every) {
    const bar = b % 4 === 0, px = Math.round(x(a.offset + (b * 60) / a.bpm)), tall = bar ? 6 : 5;
    g.fillStyle = bar ? color : '#8d8d93'; g.fillRect(px - (bar ? 2 : 0), low ? h - tall : 0, bar ? 5 : 1, tall);
  }
  const flag = (sec, c, label) => { const px = Math.round(x(sec)); if (px < -40 || px > w) return; g.fillStyle = c; g.fillRect(px, 0, 2, h); const tw = widthOf(g, label) + 8; const y = low ? 0 : h - 14; g.fillRect(px, y, tw, 14); g.fillStyle = '#141414'; g.fillText(label, px + 4, y + 11); };
  g.font = '600 11px -apple-system, system-ui, sans-serif';
  for (const s of sectionsOf(deck.track) || []) if (s.end > t0 && s.at < t1) { // what part of the song this is
    const l = Math.max(0, x(s.at)), r = Math.min(w, x(s.end)), y = low ? h - 12 : 12; g.fillStyle = COLOR[s.name]; g.fillRect(l, low ? h - 9 : 6, r - l - 1, 3);
    if (r - l > 50) { const tw = widthOf(g, s.name); g.fillStyle = '#0d0d0fcc'; g.fillRect(l + 2, low ? y - 13 : y, tw + 8, 14); g.fillStyle = COLOR[s.name]; g.fillText(s.name, l + 6, low ? y - 2 : y + 11); }
  }
  deck.track.cues.forEach((c, i) => c != null && flag(c, CUE_COLORS[i], deck.track.names?.[i] || String(i + 1)));
  if (deck.inPoint != null) flag(deck.inPoint, color, 'Loop in');
  if (deck.track.mixIn != null) flag(deck.track.mixIn, '#ebe8e1', 'Mix in');
  if (deck.track.mixOut != null) flag(deck.track.mixOut, '#ebe8e1', 'Mix out');
  if (plan != null) flag(plan, '#8fd16a', 'Auto mix');
  g.fillStyle = '#e4e4e6'; g.fillRect(cx - .5, 0, 1, h); g.beginPath(); g.moveTo(cx - 5, 0); g.lineTo(cx + 5, 0); g.lineTo(cx, 6); g.fill();
}

const cache = new WeakMap();
export function drawOverview(cv, deck, t, color, plan) {
  if (unchanged(cv, deck, Math.round((t / (deck.duration || 1)) * sizeOf(cv)[0] * 2), plan)) return;
  const { g, w, h } = fit(cv);
  if (!deck.track) return;
  const a = deck.track.a, r = devicePixelRatio || 1;
  let c = cache.get(cv);
  const sung = voiceOf(deck);
  if (!c || c.a !== deck.peaks || c.w !== w || c.sung !== !!sung) {
    const o = document.createElement('canvas'); o.width = w * r; o.height = h * r;
    const q = o.getContext('2d'); q.scale(r, r);
    for (const [b, col, al, scale] of LAYERS(color)) {
      const p = deck.peaks[b]; q.fillStyle = col; q.globalAlpha = al;
      for (let x = 0; x < w; x += 2) {
        const i0 = Math.floor((x / w) * p.length), i1 = Math.max(i0 + 1, Math.floor(((x + 2) / w) * p.length));
        let m = 0; for (let k = i0; k < i1; k++) m += p[k] * p[k];
        const y = Math.min(h / 2 - 3, (Math.sqrt(m / (i1 - i0)) / 255) * h * 0.8 * scale) * (sung ? (b ? sung(((x / w) * p.length) / PEAK_RATE) : 0) : 1); q.fillRect(x, h / 2 - y, 1.5, y * 2);
      }
    }
    cache.set(cv, (c = { a: deck.peaks, w, o, sung: !!sung }));
  }
  g.drawImage(c.o, 0, 0, w, h);
  const x = (s) => (s / deck.duration) * w;
  g.fillStyle = '#0e0f10a8'; g.fillRect(0, 0, x(t), h);
  const mark = (s, col) => { if (s != null) { g.fillStyle = col; g.fillRect(x(s) - 1, 0, 3, h); } };
  deck.track.cues.forEach((s, i) => mark(s, CUE_COLORS[i]));
  mark(deck.track.mixIn, '#ebe8e1'); mark(deck.track.mixOut, '#ebe8e1'); mark(plan, '#8fd16a');
  for (const s of sectionsOf(deck.track) || []) { g.fillStyle = COLOR[s.name]; g.fillRect(x(s.at), h - 4, x(s.end) - x(s.at) - 1, 4); }
  g.fillStyle = '#fff'; g.fillRect(x(t) - 1, 0, 2, h);
}

export function drawMeter(cv, v, vertical) {
  const db = clamp((20 * Math.log10(v + 1e-6) + 42) / 42, 0, 1), [sw, sh] = sizeOf(cv), sig = `${sw} ${sh} ${Math.round(db * (vertical ? sh : sw))} ${v > 0.97}`; if (seen.get(cv) === sig) return; seen.set(cv, sig);
  const { g, w, h } = fit(cv);
  g.fillStyle = v > 0.97 ? '#ff6b6b' : '#8fd16a';
  vertical ? g.fillRect(0, h * (1 - db), w, h * db) : g.fillRect(0, 0, w * db, h);
}

/** Double columns of small lights, one for each level. */
export function drawMeters(cv, levels) {
  const [sw, sh] = sizeOf(cv), rows = Math.floor(sh / 4), lights = levels.map((v) => Math.ceil(clamp((20 * Math.log10(v + 1e-6) + 42) / 42, 0, 1) * rows)), sig = sw + ' ' + sh + ' ' + lights; if (seen.get(cv) === sig) return; seen.set(cv, sig); // no light has changed
  const { g, w, h } = fit(cv), n = rows, col = w / levels.length;
  lights.forEach((lit, i) => {
    for (let k = 0; k < n; k++) { g.fillStyle = k < lit ? (k > n * 0.93 ? '#ef5a5f' : k > n * 0.8 ? '#e0b43c' : '#74bd55') : '#19191b'; for (const o of [-6, 1]) g.fillRect(col * (i + 0.5) + o, h - (k + 1) * 4, 5, 3); }
  });
}
/** A short text that changes all the time. */
export function drawText(cv, text, color) {
  const [sw] = sizeOf(cv), sig = sw + text + color; if (seen.get(cv) === sig) return; seen.set(cv, sig);
  const { g, h } = fit(cv); g.fillStyle = color; g.font = '600 12.5px -apple-system, system-ui, sans-serif'; g.fillText(text, 0, h - 3);
}
/** Four lights and the number of the beat in the bar; `n` is -1 for none. */
export function drawLights(cv, n, color) {
  const [sw] = sizeOf(cv), sig = sw + ' ' + n; if (seen.get(cv) === sig) return; seen.set(cv, sig);
  const { g } = fit(cv); for (let i = 0; i < 4; i++) { g.fillStyle = i === n ? color : '#3a3a40'; g.beginPath(); g.rect((i % 2) * 15, 1 + (i > 1 ? 8 : 0), 12, 5); g.fill(); }
  g.fillStyle = '#a7a7ac'; g.font = '11px -apple-system, system-ui, sans-serif'; if (n >= 0) g.fillText(String(n + 1), 34, 11);
}
export function drawPeaks(cv, peaks, color) {
  const { g, w, h } = fit(cv);
  for (const [b, c, , scale] of LAYERS(color)) { const p = peaks[b]; g.fillStyle = c; for (let x = 0; x < w; x++) { let m = 0; for (let k = Math.floor((x / w) * p.length); k < ((x + 1) / w) * p.length; k++) if (p[k] > m) m = p[k]; const y = (m / 255) * (h / 2 - 1) * scale; g.fillRect(x, h / 2 - y, 1, y * 2); } }
}

export const REV = 1.8; // seconds of music per turn of the platter (33 1/3 rpm)
export function drawJog(cv, deck, t, color) {
  if (unchanged(cv, deck, t, deck.p.tempo, deck.playing)) return;
  const { g, w, h } = fit(cv), c = w / 2, R = Math.min(w, h) / 2 - 1, TAU = Math.PI * 2, top = -Math.PI / 2;
  const ring = (r, col, lw, a = 0, b = TAU) => { g.beginPath(); g.arc(c, c, r, a, b); g.strokeStyle = col; g.lineWidth = lw; g.stroke(); };
  const disc = (r, col) => { g.beginPath(); g.arc(c, c, r, 0, TAU); g.fillStyle = col; g.fill(); };
  // A flat platter in a dark well, with a coloured hand. The ring in the middle fills as the track plays.
  const on = !!deck.track, col = on ? color : '#77777d', part = on ? clamp(t / deck.duration, 0, 1) : 0;
  disc(R, '#131315'); disc(R * 0.93, '#2d2d31'); ring(R * 0.93, '#3d3d42', 1);
  if (on) { g.save(); g.translate(c, c); g.rotate((t / REV) * TAU); g.fillStyle = col; g.fillRect(-2.5, -R * 0.9, 5, R * 0.52); g.restore(); }
  disc(R * 0.38, '#131315');
  ring(R * 0.26, '#3f3f45', R * 0.09); if (part > 0) ring(R * 0.26, col, R * 0.09, top, top + part * TAU);
  disc(R * 0.08, col);
}

/** Platter: drag to scratch, drag the rim to nudge, scroll to nudge, arrow keys to step. */
export function jogInput(cv, deck) {
  let drag = null, settle;
  const at = (e) => { const r = cv.getBoundingClientRect(), x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2; return { a: Math.atan2(y, x), d: Math.hypot(x, y) / (r.width / 2) }; };
  const nudge = (turns) => {
    if (!deck.playing) return deck.seek(deck.time() + turns * 0.3);
    deck.bend = clamp(turns * 3, -0.08, 0.08); deck.pushRate(); clearTimeout(settle); settle = setTimeout(() => { deck.bend = 0; deck.pushRate(); }, 90);
  };
  cv.onpointerdown = (e) => {
    if (!deck.track) return;
    const p = at(e); if (p.d > 1.03) return;
    cv.setPointerCapture(e.pointerId); cv.classList.add('held');
    drag = { a: p.a, rim: !deck.vinyl || p.d > 0.9, t: deck.time() };
    if (!drag.rim) deck.scratch(drag.t);
  };
  cv.onpointermove = (e) => {
    if (!drag) return;
    const p = at(e); let d = p.a - drag.a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI;
    drag.a = p.a;
    if (drag.rim) nudge(d / (2 * Math.PI)); else deck.scratch((drag.t = clamp(drag.t + (d / (2 * Math.PI)) * REV, 0, deck.duration)));
  };
  cv.onpointerup = cv.onpointercancel = () => { if (drag && !drag.rim) deck.release(); drag = null; cv.classList.remove('held'); };
  cv.addEventListener('wheel', (e) => { e.preventDefault(); if (deck.track) nudge(-Math.sign(e.deltaY) * Math.min(0.02, Math.abs(e.deltaY) / 3000)); }, { passive: false });
  cv.onkeydown = (e) => { const s = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (s && deck.track) { e.preventDefault(); e.stopPropagation(); nudge(s * 0.02); } };
}
