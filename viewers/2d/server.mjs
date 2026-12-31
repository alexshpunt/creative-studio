// Serves the viewer, tells it when a file changes, and keeps what the user is looking at in /state.
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';
import { watch } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { engine, homeOf, project } from './tools/project.mjs';

const port = Number(process.env.PORT ?? 41792);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg' };
const pages = { '/': '/src/index.html', '/shot': '/src/shot.html' };
const open = { '/shared/': join(engine, '../..'), '/core/': engine, '/kit/': engine, '/src/': engine, '/node_modules/three/': homeOf('three'), '/scenes/': project };
const EDITOR_WRITES_FOR = 80; // ms: an editor writes a file in several steps
const clients = new Set(), shots = new Map();
let state = '{}';

const pending = new Map();
for (const [dir, home] of Object.entries({ core: engine, kit: engine, src: engine, scenes: project })) {
  watch(join(home, dir), { recursive: true }, (_, file) => {
    if (!types[extname(file ?? '')]) return;
    clearTimeout(pending.get(file));
    pending.set(file, setTimeout(() => clients.forEach((c) => c.write(`data: ${JSON.stringify({ dir, file })}\n\n`)), EDITOR_WRITES_FOR));
  });
}
setInterval(() => clients.forEach((c) => c.write(': alive\n\n')), 15000);

/** A scene is a folder with a scene.js: { name: [its files] }. */
async function scenes() {
  const files = await readdir(join(project, 'scenes'), { recursive: true }), found = {};
  for (const file of files.filter((each) => each.endsWith('/scene.js')).sort()) {
    const scene = dirname(file);
    found[scene] = files.filter((each) => each.startsWith(`${scene}/`) && each.endsWith('.js')).map((each) => each.slice(scene.length + 1)).sort();
  }
  return found;
}
async function bodyOf(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
}

createServer(async (req, res) => {
  const reply = (code, type, body) => res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
  if (!['localhost', '127.0.0.1'].includes(req.headers.host?.split(':')[0])) return reply(403, 'text/plain', 'Local only');

  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (path === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    res.write(': hello\n\n');
    clients.add(res);
    return res.on('close', () => clients.delete(res));
  }
  if (path === '/state') {
    if (req.method !== 'POST') return reply(200, 'application/json', state);
    state = await bodyOf(req);
    return reply(204, 'text/plain');
  }
  if (path === '/scenes') return reply(200, 'application/json', JSON.stringify(await scenes()));

  // One page paints for tools/shot.mjs: the tool waits at /shots/<id>, and the page posts its answer there.
  if (path.startsWith('/shots/')) {
    if (req.method !== 'POST') {
      shots.set(path, reply);
      return res.on('close', () => shots.delete(path));
    }
    const answer = await bodyOf(req);
    shots.get(path)?.(200, 'application/json', answer);
    return reply(204, 'text/plain');
  }

  // /v<number>/ makes a changed script a fresh URL for the browser.
  const file = pages[path] ?? path.replace(/^\/v\d+\//, '/');
  const home = open[Object.keys(open).find((folder) => file.startsWith(folder))];
  if (!home) return reply(404, 'text/plain', 'Not found');
  try {
    reply(200, types[extname(file)] ?? 'application/octet-stream', await readFile(join(home, file)));
  } catch {
    reply(404, 'text/plain', 'Not found');
  }
}).listen(port, '127.0.0.1', function () { console.log(`http://localhost:${this.address().port}/`); });
