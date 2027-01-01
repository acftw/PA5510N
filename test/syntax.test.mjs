// Every file of the page can be read: the other tests only load some of them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { test } from './harness.mjs';
const src = fileURLToPath(new URL('../src/', import.meta.url));
test('every file in src/ is valid', () => { for (const f of readdirSync(src).filter((x) => x.endsWith('.js'))) assert.doesNotThrow(() => execFileSync(process.execPath, ['--check', src + f], { stdio: 'pipe' }), f); });
