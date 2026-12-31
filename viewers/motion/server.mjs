import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { home, works } from './tools/project.mjs';

const engine = import.meta.dirname, clients = new Set();
const folders = { src: join(engine, 'src'), core: join(engine, 'core'), shared: join(engine, '../../shared'), animations: home };
const types = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' };
let timer;
watch(home, { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => clients.forEach((client) => client.write('data: changed\n\n')), 60);
});

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!['localhost', '127.0.0.1'].includes(req.headers.host?.split(':')[0])) return res.writeHead(403).end();
  const reply = (type, body) => res.writeHead(200, { 'Content-Type': type }).end(body);
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (path === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      res.write(': hello\n\n');
      clients.add(res);
      return res.on('close', () => clients.delete(res));
    }
    if (path === '/works') return reply('application/json', JSON.stringify(await works()));
    const file = path === '/' ? 'src/index.html' : path.slice(1);
    const [folder, ...parts] = file.split('/'), type = types[extname(file)];
    if (!Object.hasOwn(folders, folder) || !type || parts.includes('..') || file.includes('\\')) return res.writeHead(404).end();
    if (folder === 'animations' && (!file.endsWith('.js') || !(await works()).includes(parts.join('/').slice(0, -3)))) return res.writeHead(404).end();
    reply(type, await readFile(join(folders[folder], ...parts)));
  } catch {
    res.writeHead(404).end();
  }
}).listen(Number(process.env.PORT ?? 41794), '127.0.0.1', function () { console.log(`http://localhost:${this.address().port}/`); });
