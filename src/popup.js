// Pop-up panels, menus and confirmation dialogs.
export const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e && k !== 'list' ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...kids.flat().filter((x) => x != null && x !== false));
  return e;
};

let open = null;
export const closePopup = () => { if (!open) return; const { el, anchor } = open; open = null; el.remove(); anchor?.setAttribute?.('aria-expanded', 'false'); if (el.contains(document.activeElement) || document.activeElement === document.body) anchor?.focus?.({ preventScroll: true }); };
/** Redraw the open pop-up (unless you are typing or dragging in it). */
export const refreshPopup = () => { if (open?.build && !open.el.matches(':active') && !open.el.querySelector('input:focus, select:focus')) { fill(); } };
function fill() { const at = [...open.el.querySelectorAll('button')].indexOf(document.activeElement); open.el.replaceChildren(...[open.build()].flat()); if (at >= 0) open.el.querySelectorAll('button')[at]?.focus(); }

/** Open `build()`'s content next to `anchor` (an element, or {x, y}). Pressing the same button again closes it. */
export function popup(anchor, title, build, { width, color, live = true } = {}) {
  if (open?.anchor === anchor) return closePopup();
  closePopup();
  const el = h('div', { className: 'popup', role: 'dialog', ariaLabel: title });
  if (color) { el.style.setProperty('--c', color); el.style.setProperty('--on', '#fff'); }
  if (width) el.style.width = width + 'px';
  const head = title ? [h('div', { className: 'pophead' }, h('h3', { textContent: title }), h('button', { className: 'x', textContent: '×', ariaLabel: 'Close', onclick: closePopup }))] : [];
  open = { el, anchor, build: () => [...head, ...[build()].flat()] };
  document.body.append(el); fill();
  if (!live) open.build = null;
  const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const w = el.offsetWidth, ht = el.offsetHeight, below = r.bottom + 6 + ht <= innerHeight;
  el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
  el.style.top = (below ? r.bottom + 6 : Math.max(8, r.top - ht - 6)) + 'px';
  anchor.setAttribute?.('aria-expanded', 'true');
}

/** items: { label, hint, on, disabled, act } or '-' for a divider. */
export function menu(anchor, items, opts = {}) {
  popup(anchor, opts.title || '', () => h('div', { className: 'menu', role: 'menu' }, items.map((it) => it === '-' ? h('hr') :
    h('button', { role: 'menuitem', disabled: !!it.disabled, className: it.on ? 'on' : '', onclick: () => { closePopup(); it.act(); } }, h('span', { textContent: it.label }), it.hint ? h('small', { textContent: it.hint }) : null))), { live: false, ...opts });
  open?.el.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
}

addEventListener('pointerdown', (e) => { if (open && !open.el.contains(e.target) && !open.anchor.contains?.(e.target)) closePopup(); }, true);
addEventListener('keydown', (e) => {
  if (!open) return;
  if (e.key === 'Escape') { closePopup(); e.stopPropagation(); }
  if (/^Arrow(Up|Down)$/.test(e.key) && open.el.querySelector('.menu')) {
    const all = [...open.el.querySelectorAll('.menu button:not(:disabled)')], i = all.indexOf(document.activeElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus(); e.preventDefault(); e.stopPropagation();
  }
}, true);

/** Ask before doing something. Resolves to the chosen button's value, or null. */
export function ask({ title, text, buttons, remember }) {
  return new Promise((done) => {
    const box = remember && h('input', { type: 'checkbox' });
    const d = h('dialog', {}, h('h3', { textContent: title }), h('p', { textContent: text }), box && h('label', { className: 'check' }, box, remember),
      h('div', { className: 'btns' }, buttons.map((b) => h('button', { textContent: b.label, className: b.main ? 'primary' : '', onclick: () => { done({ value: b.value, remember: !!box?.checked }); d.close(); } }))));
    d.onclose = () => { done(null); d.remove(); };
    document.body.append(d); d.showModal(); d.querySelector('.primary')?.focus();
  });
}
