// Serves the viewer, renders pieces when it asks, tells it when a file changes, and keeps what the user looks at in /state.
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { promisify } from 'node:util';
import { home, listPieces, nameOf, pathOf, rendersOf } from './tools/pieces.mjs';
import { engine, project } from './tools/project.mjs';

const PORT = Number(process.env.PORT ?? 41793);
const LOOK_EVERY = 300; // ms between two looks at the files
const RENDER_LIMIT = 120000; // ms: then a script that never ends is stopped
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wav': 'audio/wav', '.json': 'application/json' };
const run = promisify(execFile);
const clients = new Set();
let state = '{}';

const send = (event) => clients.forEach((client) => client.write(`data: ${JSON.stringify(event)}\n\n`));
setInterval(() => clients.forEach((client) => client.write(': alive\n\n')), 15000);

// Renders. Each piece is rendered once and again only after a change of a script or the library. A render of an agent counts too.
let renders = new Map();
async function isNew(name) {
  const report = await readFile(join(rendersOf(name), 'report.json'), 'utf8').then(JSON.parse).catch(() => null); // not there yet
  return report?.from > Math.max(...[seen.sounds, seen.core, seen.kit].flatMap((times) => [...times.values()]));
}
function rendered(name) {
  if (!renders.has(name)) {
    renders.set(name, isNew(name).then((known) => known || run('node', [join(engine, 'tools/render.mjs'), name], { cwd: project, timeout: RENDER_LIMIT })).catch((error) => {
      throw new Error(error.killed ? `The script did not end in ${RENDER_LIMIT / 1000} s` : error.stderr.trim() || error.message);
    }));
  }
  return renders.get(name);
}

// Changes. Looking at the times of writing is slower than fs.watch, but it never loses a folder that was moved or made again.
async function timesIn(folder) {
  const files = await readdir(folder, { recursive: true, withFileTypes: true });
  const scripts = files.filter((f) => f.isFile() && TYPES[extname(f.name)]).map((f) => join(f.parentPath, f.name));
  return new Map(await Promise.all(scripts.map(async (file) => [file, (await stat(file)).mtimeMs])));
}
const lookAll = async () => ({ sounds: await timesIn(home), core: await timesIn(join(engine, 'core')), kit: await timesIn(join(engine, 'kit')), src: await timesIn(join(engine, 'src')) });
let seen = await lookAll();
async function look() {
  const now = await lookAll();
  const changed = (folder) => [...now[folder]].filter(([file, time]) => seen[folder].get(file) !== time).map(([file]) => file);
  const written = { sounds: changed('sounds'), library: [...changed('core'), ...changed('kit')], src: changed('src') };
  const gone = seen.sounds.size + written.sounds.length > now.sounds.size && [...seen.sounds.keys()].some((file) => !now.sounds.has(file));
  seen = now;
  if (written.src.length) send({ reload: true });
  if (!written.sounds.length && !written.library.length && !gone) return;
  renders = new Map(); // a piece can import another one, so all are old now
  send({ changed: written.sounds.map(nameOf) });
}
(async function lookAgain() {
  await look().catch((error) => console.error(error.message)); // a file that is gone halfway is there or not at the next look
  setTimeout(lookAgain, LOOK_EVERY);
})();

async function bodyOf(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  return body;
}

// The parts of the file that the browser asks for would only matter for long sounds: the viewer loads each file whole.
const FILES = { '/src/': engine, '/shared/': join(engine, '../..') };
async function answer(request, path) {
  if (path === '/pieces') return ['.json', JSON.stringify(await listPieces())];
  if (path === '/state') return ['.json', state];
  const [, kind, name, ...file] = path.split('/');
  if (kind === 'render') {
    const known = nameOf(await pathOf(name));
    if (request.method === 'POST') renders.delete(known); // Try again
    await rendered(known);
    return ['.json', await readFile(join(rendersOf(known), 'report.json'))];
  }
  if (kind === 'files') {
    const inside = join(rendersOf(nameOf(await pathOf(name))), ...file);
    return [extname(inside), await readFile(inside)];
  }
  const page = path === '/' ? '/src/index.html' : path;
  const home = FILES[Object.keys(FILES).find((folder) => page.startsWith(folder))];
  if (!home) throw Object.assign(new Error('Not found'), { code: 'ENOENT' });
  return [extname(page), await readFile(join(home, page))];
}

const LOCAL = ['localhost', '127.0.0.1'];
createServer(async (request, response) => {
  const reply = (code, type, body) => response.writeHead(code, { 'Content-Type': TYPES[type] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body);
  const { host, origin } = request.headers;
  if (!LOCAL.includes(host?.split(':')[0]) || (origin && !LOCAL.includes(new URL(origin).hostname))) return reply(403, '', 'Local only');
  try {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname));
    if (path === '/events') {
      response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }).write(': hello\n\n');
      clients.add(response);
      return response.on('close', () => clients.delete(response));
    }
    if (path === '/state' && request.method === 'POST') {
      state = await bodyOf(request);
      return reply(204);
    }
    reply(200, ...await answer(request, path));
  } catch (error) {
    reply(error.code === 'ENOENT' ? 404 : 500, '', error.message);
  }
}).listen(PORT, '127.0.0.1', function () { console.log(`http://localhost:${this.address().port}/`); });
