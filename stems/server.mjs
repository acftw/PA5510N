// Queue and disk cache for split tracks. One song is split at a time, by a Python helper that quits when idle.
import { execFile, spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync, mkdirSync } from 'node:fs';
import { readdir, readFile, rename, rm, stat, statfs, utimes } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)), cache = join(here, 'cache'), python = join(here, 'env/bin/python');
const LIMIT = 3e9, KEEP_FREE = 4e9, MAX_BODY = 44100 * 4 * 60 * 16; // 3 GB of split songs, always leave 4 GB of disk, songs up to 16 minutes
const jobs = new Map(); // id -> { state: waiting | working | error, progress, error }
let opened = 0, queue = [], proc = null, current = null, idle, done = 0;
const RENEW = 8; // a fresh helper after this many jobs: whatever memory its libraries hold on to is given back
// Reading the words is a second kind of job, kept under the song's id with a ~ after it.
const isWords = (key) => key.endsWith('~'), wordsFile = (id) => join(cache, id + '.words.json');
const src = (id) => join(cache, id + '.in'), dst = (id) => join(cache, id + '.stems'), voiceFile = (id) => join(cache, id + '.voice.m4a');
export const canListen = () => available() && existsSync(join(here, 'model/hub/models--mlx-community--whisper-large-v3-turbo-q4'));
export const available = () => existsSync(python) && existsSync(join(here, 'model'));

function helper() {
  if (proc) return proc;
  const p = (proc = spawn(python, [join(here, 'worker.py')], { env: { ...process.env, HF_HOME: join(here, 'model') }, stdio: ['pipe', 'pipe', 'pipe'] }));
  if (process.platform === 'darwin') spawn('caffeinate', ['-i', '-w', String(p.pid)], { stdio: 'ignore' }).on('error', () => {}); // no idle sleep while there is work
  let log = '';
  p.stderr.on('data', (d) => { log = (log + d).slice(-2000); });
  p.stdin.on('error', () => {});
  createInterface({ input: p.stdout }).on('line', (line) => {
    const m = JSON.parse(line), j = jobs.get(m.id);
    if (!j) return;
    if (m.progress) j.progress = m.progress;
    if (m.done || m.error) end(m.id, m.error);
  });
  const gone = () => { if (proc !== p) return; proc = null; if (current) { console.error('Splitting stopped:', log); end(current, 'The splitter stopped unexpectedly'); } };
  p.on('error', gone); p.on('exit', gone);
  return p;
}
function end(id, error) {
  if (current === id && ++done >= RENEW) { done = 0; const p = proc; proc = null; p?.stdin.end(); }
  current = null; if (!isWords(id)) rm(src(id), { force: true });
  if (error) jobs.set(id, { state: 'error', error }); else jobs.delete(id);
  next();
}
/** The page asks after every song it still wants, about once a second. Songs that have left their deck are not asked for: drop them, or they pile up and the next song is not ready in time. */
const STALE = 12000, asked = (key) => { const j = jobs.get(key); if (j) j.asked = Date.now(); };
function next() {
  clearTimeout(idle);
  if (current) return;
  queue = queue.filter((k) => { const keep = Date.now() - (jobs.get(k)?.asked ?? 0) < STALE; if (!keep) { jobs.delete(k); if (!isWords(k)) rm(src(k), { force: true }); } return keep; });
  const i = queue.findIndex((k) => !isWords(k)); // splitting comes first: someone may be waiting to hear it
  current = queue.splice(Math.max(0, i), 1)[0] ?? null;
  if (current) {
    const id = current.replace('~', ''), job = isWords(current) ? { kind: 'words', src: dst(id), dst: wordsFile(id) } : { src: src(id), dst: dst(id) };
    jobs.get(current).state = 'working'; helper().stdin.write(JSON.stringify({ id: current, ...job }) + '\n');
  }
  else idle = setTimeout(() => proc?.stdin.end(), 60000).unref();
}
// The page can freeze the helper while you are using the app. It must keep asking: if it goes quiet, work goes on.
let thaw;
function hold(on) {
  clearTimeout(thaw); proc?.kill(on ? 'SIGSTOP' : 'SIGCONT');
  if (on) thaw = setTimeout(() => proc?.kill('SIGCONT'), 15000).unref();
}
process.on('exit', () => proc?.kill('SIGKILL'));
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit());

/** Drop the songs used longest ago until `need` more bytes fit. */
async function room(need) {
  const files = (await Promise.all((await readdir(cache)).filter((f) => f.endsWith('.stems')).map(async (f) => { const s = await stat(join(cache, f)); return { f, size: s.size, at: s.mtimeMs }; }))).sort((a, b) => a.at - b.at);
  const disk = await statfs(cache); let total = files.reduce((n, f) => n + f.size, 0), free = disk.bavail * disk.bsize;
  while (files.length && (total + need > LIMIT || free - need < KEEP_FREE)) { const f = files.shift(); await rm(join(cache, f.f), { force: true }); total -= f.size; free += f.size; }
  if (free - need < KEEP_FREE) throw new Error('Not enough disk space to split this track');
}

export async function handle(req, res, url, json) {
  const id = url.searchParams.get('id') || '';
  if (!/^[\w-]{4,64}$/.test(id)) return json(res, { error: 'Bad id' }, 400);
  if (url.pathname === '/api/stems/hold' && req.method === 'POST') { hold(url.searchParams.get('on') === '1'); return json(res, {}); }
  mkdirSync(cache, { recursive: true });
  const ready = existsSync(dst(id));
  if (req.method === 'DELETE' && url.pathname === '/api/stems') { if (![id, id + '~'].some((k) => jobs.has(k) && jobs.get(k).state !== 'error')) await rm(dst(id), { force: true }); return json(res, { state: 'none' }); }
  if (url.pathname === '/api/stems/file') {
    if (!ready) return json(res, { error: 'Not split yet' }, 404);
    const now = new Date(), s = await stat(dst(id)); utimes(dst(id), now, now).catch(() => {});
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': s.size, 'cache-control': 'no-store' });
    return createReadStream(dst(id)).on('error', () => res.destroy()).pipe(res);
  }
  if (url.pathname === '/api/stems/voices') { const f = await readdir(cache), of = (end) => f.filter((x) => x.endsWith(end)).map((x) => x.slice(0, -end.length)); return json(res, { voices: of('.voice.m4a'), split: of('.stems') }); }
  if (url.pathname === '/api/stems/voice') { // the kept voice, opened again as a WAV exactly as long as it was
    if (!existsSync(voiceFile(id))) return json(res, { error: 'No voice kept' }, 404);
    const wav = join(cache, `${id}.${++opened}.wav`);
    try {
      await new Promise((ok, no) => execFile('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEI16', voiceFile(id), wav], (e) => (e ? no(e) : ok())));
      res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': (await stat(wav)).size, 'cache-control': 'no-store' }); await pipeline(createReadStream(wav), res);
    } catch (e) { if (res.headersSent) res.destroy(); else json(res, { error: e.message }, 500); } finally { await rm(wav, { force: true }); }
    return;
  }
  if (url.pathname === '/api/stems/words') {
    const key = id + '~';
    if (existsSync(wordsFile(id))) return json(res, { state: 'ready', words: JSON.parse(await readFile(wordsFile(id), 'utf8')) });
    if (req.method === 'POST' && !['waiting', 'working'].includes(jobs.get(key)?.state)) {
      if (!canListen()) return json(res, { state: 'missing' });
      if (!ready) return json(res, { state: 'none' });
      jobs.set(key, { state: 'waiting', asked: Date.now() }); queue.unshift(key); next();
    }
    asked(key); return json(res, jobs.get(key) || { state: 'none' });
  }
  if (url.pathname !== '/api/stems') return json(res, { error: 'Not found' }, 404);
  asked(id);
  if (req.method === 'POST' && !ready && !['waiting', 'working', 'receiving'].includes(jobs.get(id)?.state)) {
    if (!available()) return json(res, { available: false });
    const size = Number(req.headers['content-length']);
    if (!size || size % 4 || size > MAX_BODY) return json(res, { state: 'error', error: 'Tracks over 16 minutes are too long to split' });
    jobs.set(id, { state: 'receiving' });
    try { await room(size * 3); await pipeline(req, createWriteStream(src(id) + '.part')); await rename(src(id) + '.part', src(id)); }
    catch (e) { jobs.set(id, { state: 'error', error: e.message }); rm(src(id) + '.part', { force: true }); if (!res.writableEnded) json(res, jobs.get(id)); return; }
    jobs.set(id, { state: 'waiting', progress: 0, asked: Date.now() });
    queue = [id, ...queue]; // the newest request is the one you are waiting for
    next();
  } else if (req.method === 'POST') req.resume();
  json(res, { available: available(), voice: existsSync(voiceFile(id)), ...(existsSync(dst(id)) ? { state: 'ready' } : jobs.get(id) || { state: 'none' }) });
}
