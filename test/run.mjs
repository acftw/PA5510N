// Runs every *.test.mjs file in its own process, all at once.
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const codes = await Promise.all(readdirSync(dir).filter((f) => f.endsWith('.test.mjs')).map((f) => new Promise((done) => {
  const p = spawn(process.execPath, [dir + f]); let out = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => { console.log(`-- ${f}\n${out}`); done(code); });
})));
const bad = codes.filter(Boolean).length;
console.log(bad ? `${bad} test file(s) failed` : 'All passed');
process.exit(bad ? 1 : 0);
