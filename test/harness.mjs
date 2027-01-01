let failed = 0, open = 0;
const ok = (name, note) => console.log('ok  ', name, note ?? ''), bad = (name, e) => { failed++; console.log('FAIL', name, '\n    ', e.message, (e.stack.match(/test.mjs:[0-9:]+/)||[''])[0]); };
export const test = (name, fn) => { try { const r = fn(); if (r?.then) { open++; r.then((note) => ok(name, note), (e) => bad(name, e)).finally(() => open--); } else ok(name, r); } catch (e) { bad(name, e); } };
process.on('exit', () => { if (open) console.log('FAIL', open, 'test(s) never finished'); if (failed || open) process.exitCode = 1; });
export const sr = 44100;
export const sine = (f, s) => Float32Array.from({ length: s * sr }, (_, i) => 0.5 * Math.sin((2 * Math.PI * f * i) / sr));
