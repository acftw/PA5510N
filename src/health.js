// How smoothly the app runs, once every 20 seconds, to library/health.log on this Mac: so that "it gets laggy after a while" can be looked up. Nothing leaves the computer.
export function health(extra) {
  let last = performance.now(), n = 0, late = 0, worst = 0, block = 0, due = last + 250, since = last;
  const frame = () => { const t = performance.now(), d = t - last; last = t; if (!document.hidden && d < 5000) { n++; if (d > 34) late++; if (d > worst) worst = d; } requestAnimationFrame(frame); }; requestAnimationFrame(frame);
  setInterval(() => { const t = performance.now(); block = Math.max(block, t - due); due = t + 250; }, 250);
  setInterval(() => {
    const s = (performance.now() - since) / 1000, line = { up: Math.round(performance.now() / 60000), fps: Math.round(n / s), late, worst: Math.round(worst), block: Math.round(block), hidden: document.hidden, nodes: document.getElementsByTagName('*').length, ...extra() };
    n = late = worst = block = 0; since = performance.now(); fetch('/api/health', { method: 'POST', headers: { 'x-autodj': '1' }, body: JSON.stringify(line) }).catch(() => {});
  }, 20000);
}
