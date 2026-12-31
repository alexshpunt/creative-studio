// Serves the viewer, tells it when a file changes, and keeps what the user is looking at in /state.
import { watch } from 'node:fs';
import { mkdir, readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { engine, homeOf, project, studio } from './tools/project.mjs';

const port = Number(process.env.PORT ?? 41795);
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.wasm': 'application/wasm',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png', '.hdr': 'application/octet-stream', '.glb': 'model/gltf-binary',
};
const OPEN = {
  '/shared/': studio,
  '/core/': engine, '/kit/': engine, '/src/': engine, '/node_modules/three/': homeOf('three'), '/node_modules/manifold-3d/': homeOf('manifold-3d'),
  '/scenes/': project, '/assets/': project,
};
const LOCAL = ['localhost', '127.0.0.1'];
const SETTLE = 60; // ms: an editor writes a file in several steps
const ALIVE = 15000;
const clients = new Set();
let state = '{}';

const send = (event) => clients.forEach((client) => client.write(`data: ${JSON.stringify(event)}\n\n`));
const pending = new Map();
await mkdir(join(project, 'assets'), { recursive: true }); // a project without pictures has none, and the watcher needs it
for (const [dir, home] of Object.entries({ shared: studio, core: engine, kit: engine, src: engine, scenes: project, assets: project })) {
  watch(join(home, dir), { recursive: true }, (_, file) => {
    if (!file || !TYPES[extname(file)]) return;
    const path = `${dir}/${file}`;
    clearTimeout(pending.get(path));
    pending.set(path, setTimeout(() => send({ dir, file }), SETTLE));
  });
}
setInterval(() => clients.forEach((client) => client.write(': alive\n\n')), ALIVE);

/** The names of all scenes: `lamp` for scenes/lamp.js, `street/lamp` for scenes/street/lamp.js. */
async function scenes() {
  const files = await readdir(join(project, 'scenes'), { recursive: true });
  return files.filter((file) => file.endsWith('.js')).map((file) => file.slice(0, -3)).sort();
}

async function bodyOf(request) {
  let body = '';
  for await (const chunk of request) body += chunk;
  return body;
}

createServer(async (request, response) => {
  const reply = (code, type, body) => response.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
  const { origin, host } = request.headers;
  if (!LOCAL.includes(host?.split(':')[0]) || (origin && !LOCAL.includes(new URL(origin).hostname))) return reply(403, 'text/plain', 'Local only');

  const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname));
  if (path === '/events') {
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' }).write(': hello\n\n');
    clients.add(response);
    return response.on('close', () => clients.delete(response));
  }
  if (path === '/state') {
    if (request.method !== 'POST') return reply(200, 'application/json', state);
    state = await bodyOf(request);
    return reply(204, 'text/plain');
  }
  if (path === '/scenes') return reply(200, 'application/json', JSON.stringify(await scenes()));

  // /v<number>/ makes every relative import of a changed script a fresh URL for the browser.
  const file = path === '/' ? '/src/index.html' : path.replace(/^\/v\d+\//, '/');
  const home = OPEN[Object.keys(OPEN).find((dir) => file.startsWith(dir))];
  if (!home) return reply(404, 'text/plain', 'Not found');
  try {
    reply(200, TYPES[extname(file)] ?? 'application/octet-stream', await readFile(join(home, file)));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    reply(404, 'text/plain', 'Not found');
  }
}).listen(port, '127.0.0.1', function () { console.log(`http://localhost:${this.address().port}/`); });
