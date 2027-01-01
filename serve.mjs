// Local server for the app. Serves the page, and reads music from folders you pick in the Mac's own file dialog,
// so nothing has to be copied into the browser. Only reachable from this computer.
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { appendFile, mkdir, readFile, readdir, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join, normalize, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { handle as stems } from './stems/server.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT) || 4455;
const saved = process.env.AUTODJ_FOLDERS || join(root, '.folders.json');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };
const AUDIO = /\.(wav|wave|mp3|aiff?|aifc|flac|m4a|aac|mp4|ogg|oga|opus|webm)$/i;
const folders = existsSync(saved) ? JSON.parse(readFileSync(saved, 'utf8')) : {}; // id -> { path, only? }

const json = (res, body, code = 200) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };

function pick(kind) {
  const script = kind === 'folder' ? 'POSIX path of (choose folder with prompt "Choose a music folder")'
    : 'set out to ""\nrepeat with f in (choose file with prompt "Choose music" with multiple selections allowed)\nset out to out & POSIX path of f & linefeed\nend repeat\nout';
  return new Promise((ok, no) => execFile('osascript', ['-e', 'activate', ...script.split('\n').flatMap((l) => ['-e', l])], { maxBuffer: 1e8 }, (e, out, err) => (e ? (/-128/.test(err) ? ok([]) : no(new Error('The file dialog could not be opened'))) : ok(out.split('\n').filter(Boolean)))));
}
function remember(path, only) {
  path = path.length > 1 ? path.replace(/\/$/, '') : path;
  const same = Object.entries(folders).find(([, f]) => f.path === path && !f.only === !only);
  const id = same?.[0] || randomUUID();
  folders[id] = { path, ...(only && { only: [...new Set([...(same?.[1].only || []), ...only])] }) };
  writeFileSync(saved, JSON.stringify(folders, null, 1));
  return id;
}
async function list(id) {
  const { path, only } = folders[id], out = [];
  const walk = async (dir, prefix) => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    const files = entries.filter((e) => e.isFile() && !e.name.startsWith('.') && AUDIO.test(e.name) && (!only || only.includes(e.name)));
    out.push(...(await Promise.all(files.map(async (e) => { const s = await stat(join(dir, e.name)).catch(() => null); return s && { path: prefix + e.name, size: s.size }; }))).filter(Boolean));
    if (!only) for (const e of entries) if (e.isDirectory() && !e.name.startsWith('.')) await walk(join(dir, e.name), prefix + e.name + '/');
  };
  await walk(path, '');
  return { id, name: basename(path), files: out };
}

/** When each file the page is made of last changed. */
async function version() {
  const names = ['index.html', 'style.css', ...(await readdir(join(root, 'src'))).filter((f) => /\.(js|css)$/.test(f)).map((f) => 'src/' + f)];
  return Object.fromEntries((await Promise.all(names.map(async (n) => { const s = await stat(join(root, n)).catch(() => null); return s && [n, s.mtimeMs]; }))).filter(Boolean));
}
/** The copy of the library in library/: parts, then library.json, which makes them count. */
const shelf = process.env.AUTODJ_LIBRARY || join(root, 'library');
async function library(req, res, url) {
  const part = url.searchParams.get('part'), done = url.searchParams.get('done'), send = async (f) => { const s = await stat(f).catch(() => null); if (!s) return json(res, null); res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': s.size, 'cache-control': 'no-store' }); createReadStream(f).on('error', () => res.destroy()).pipe(res); };
  if ((part && !/^[a-z0-9]+-\d+$/.test(part)) || (done && !/^[a-z0-9]+$/.test(done))) return json(res, { error: 'Not allowed' }, 403);
  if (req.method !== 'POST') return send(join(shelf, part ? part + '.bin' : 'library.json'));
  const body = []; for await (const b of req) body.push(b); await mkdir(shelf, { recursive: true });
  const to = join(shelf, part ? part + '.bin' : 'library.json'); await writeFile(to + '.new', Buffer.concat(body)); await rename(to + '.new', to);
  if (done) for (const f of await readdir(shelf)) if (/^[a-z0-9]+-\d+\.bin$/.test(f) && !f.startsWith(done + '-')) await unlink(join(shelf, f)); // the older copy
  json(res, {});
}

async function api(req, res, url) {
  // A custom header can't be sent from other websites, so they can't use this server to read files.
  if (req.headers['x-autodj'] !== '1') return json(res, { error: 'Not allowed' }, 403);
  if (url.pathname === '/api/version') return json(res, await version());
  if (url.pathname === '/api/library') return library(req, res, url);
  if (url.pathname === '/api/never') { // the songs Auto DJ leaves out: { id: title }
    const f = join(shelf, 'never.json'), old = JSON.parse(await readFile(f, 'utf8').catch(() => '{}')); if (req.method !== 'POST') return json(res, old);
    let b = ''; for await (const x of req) if ((b += x).length > 1e5) return json(res, {}, 413); const { id: song, title } = JSON.parse(b); if (typeof song !== 'string') return json(res, old, 400); if (title) old[song] = String(title); else delete old[song];
    await mkdir(shelf, { recursive: true }); await writeFile(f + '.new', JSON.stringify(old, null, 1)); await rename(f + '.new', f); return json(res, old);
  }
  if (url.pathname === '/api/health' && req.method === 'POST') { let b = ''; for await (const x of req) if ((b += x).length > 4000) return json(res, {}, 413); await mkdir(shelf, { recursive: true }); const f = join(shelf, 'health.log'), big = (await stat(f).catch(() => null))?.size > 2e6; if (big) await rename(f, f + '.old'); await appendFile(f, `${new Date().toTimeString().slice(0, 8)} ${b.replace(/\s+/g, ' ')}\n`); return json(res, {}); }
  if (url.pathname.startsWith('/api/stems')) return stems(req, res, url, json);
  const id = url.searchParams.get('id');
  if (url.pathname === '/api/choose' && req.method === 'POST') {
    if (process.platform !== 'darwin') return json(res, { error: 'No file dialog here' }, 501);
    const kind = url.searchParams.get('kind') === 'folder' ? 'folder' : 'files', paths = await pick(kind), groups = {};
    if (kind === 'folder') return json(res, paths[0] ? [await list(remember(paths[0]))] : []);
    for (const p of paths) (groups[dirname(p)] ||= []).push(basename(p));
    return json(res, await Promise.all(Object.entries(groups).map(async ([dir, names]) => { const l = await list(remember(dir, names)); return { ...l, files: l.files.filter((f) => names.includes(f.path)) }; })));
  }
  if (!Object.hasOwn(folders, id)) return json(res, { error: 'Unknown folder' }, 404);
  if (url.pathname === '/api/list') return json(res, await list(id));
  if (url.pathname === '/api/file') {
    const { path, only } = folders[id], rel = url.searchParams.get('path') || '', base = await realpath(path), file = await realpath(join(base, rel));
    if (!file.startsWith(base + sep) || !AUDIO.test(file) || (only && !only.includes(rel))) return json(res, { error: 'Not allowed' }, 403);
    const s = await stat(file);
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': s.size, 'cache-control': 'no-store' });
    return createReadStream(file).on('error', () => res.destroy()).pipe(res);
  }
  json(res, { error: 'Not found' }, 404);
}

createServer(async (req, res) => {
  try {
    if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) return json(res, { error: 'Not allowed' }, 403);
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    let path = decodeURIComponent(url.pathname);
    if (path.endsWith('/')) path += 'index.html';
    const file = normalize(join(root, path));
    if (!file.startsWith(root) || file.startsWith(join(root, 'stems')) || file.startsWith(join(root, 'library')) || path.split('/').some((p) => p.startsWith('.'))) throw new Error('outside root');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': (types[extname(file)] || 'application/octet-stream') + '; charset=utf-8', 'cache-control': 'no-cache' });
    res.end(body);
  } catch (e) {
    if (res.headersSent) return res.destroy();
    json(res, { error: e.code === 'ENOENT' ? 'Not found' : e.message }, 404);
  }
}).listen(port, '127.0.0.1', () => console.log(`PA5510N is running at http://localhost:${port}`));
