// Serves the viewer, tells it when a file changes, and keeps what the user is looking at in /state.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdir, readFile, readdir, rename, rm } from 'node:fs/promises';
import { watch } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { clips, nameOf } from './tools/clips.mjs';
import { engine, homeOf, project } from './tools/project.mjs';

const port = Number(process.env.PORT ?? 41790);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.png': 'image/png' };
const open = {
  '/shared/': join(engine, '../..'),
  '/core/': engine, '/src/': engine, '/node_modules/three/': homeOf('three'),
  '/animations/': project, '/takes/': project, '/simulations/': project, '/environments/': project, '/videos/': project, '/exports/': project,
};
const clients = new Set();
let state = '{}';

const send = (event) => clients.forEach((c) => c.write(`data: ${JSON.stringify(event)}\n\n`));
const pending = new Map();
await mkdir(join(project, 'environments'), { recursive: true }); // most projects have none, and the watcher needs it
for (const [dir, home] of Object.entries({ core: engine, src: engine, environments: project })) {
  watch(join(home, dir), (_, file) => {
    if (!file || !types[extname(file)]) return;
    clearTimeout(pending.get(file));
    pending.set(file, setTimeout(() => send({ dir, file }), 60));
  });
}
setInterval(() => clients.forEach((c) => c.write(': alive\n\n')), 15000);

// The clips. Every folder has its own watcher: the recursive one of Node loses folders that move. The page gets the clips with a new
// text, by their time of writing, so a file that only moved does not count. One job at a time: a scan never sees half a move.
let written = await clips.written(), watchers = [], soon = null, jobs = Promise.resolve();
const inTurn = (job) => { const done = jobs.then(job); jobs = done.catch(() => {}); return done; };
const scanSoon = () => {
  clearTimeout(soon);
  soon = setTimeout(() => inTurn(scan).catch((error) => console.error(error.message)), 60); // a folder that is gone halfway reports itself again
};
// All of them anew each time: a folder that git removed and made again has the same name and a dead watcher.
async function watchFolders() {
  const old = watchers, { folders } = await clips.tree();
  watchers = [];
  for (const folder of ['', ...folders]) watchers.push(watch(join(clips.home, folder), scanSoon).on('error', scanSoon));
  old.forEach((w) => w.close());
}
async function scan() {
  await watchFolders();
  const before = written;
  written = await clips.written();
  send({ dir: 'animations', changed: Object.keys(written).filter((name) => written[name] !== before[name]) });
}
await watchFolders();

const CHANGES = {
  async move({ from, to }) {
    await clips.move(from, to);
    written = await clips.written(); // new imports are not a new motion
    send({ dir: 'animations', changed: [], renamed: from.endsWith('.js') ? [nameOf(from), nameOf(to)] : undefined });
  },
  create: ({ path }) => clips.createFolder(path),
  remove: ({ path }) => clips.removeFolder(path),
};

// A recording: the viewer sends the frames as PNG, ffmpeg writes them to videos/NAME.mp4. It ends when no frame came for 2 minutes:
// without a graphics card the first frame of an environment is slow.
const recordings = new Map();
async function startRecording(query) {
  const name = (query.get('name') ?? '').replace(/[^\w.-]/g, ''), fps = Math.min(240, Math.max(1, Number(query.get('fps')) || 60));
  if (!name) throw new Error('A recording needs a name');
  const id = randomUUID(), dir = join(project, 'videos'), part = join(dir, `.${id}.mp4`);
  await mkdir(dir, { recursive: true });
  const ffmpeg = spawn('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'png', '-framerate', String(fps), '-i', '-',
    '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', part,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  const rec = { file: `${name}.mp4`, part, ffmpeg, log: '' };
  ffmpeg.stderr.on('data', (d) => { rec.log += d; });
  ffmpeg.stdin.on('error', () => {}); // `done` has the reason
  rec.done = new Promise((resolve) => {
    ffmpeg.on('error', (e) => resolve(e.code === 'ENOENT' ? 'ffmpeg is not installed' : e.message));
    ffmpeg.on('close', (code) => resolve(code ? rec.log || `ffmpeg stopped with ${code}` : null));
  });
  rec.alive = () => { clearTimeout(rec.timer); rec.timer = setTimeout(() => cancelRecording(id), 120000); };
  rec.alive();
  recordings.set(id, rec);
  return id;
}
async function cancelRecording(id) {
  const rec = recordings.get(id);
  if (!rec) return;
  recordings.delete(id);
  clearTimeout(rec.timer);
  rec.ffmpeg.kill('SIGKILL');
  await rec.done;
  await rm(rec.part, { force: true });
}
async function recording(req, url) {
  const [, , id, step] = url.pathname.split('/');
  if (!id) return startRecording(url.searchParams);
  const rec = recordings.get(id);
  if (!rec) throw new Error('This recording has ended');
  if (step === 'cancel') return cancelRecording(id);
  if (step === 'frame') {
    rec.alive();
    for await (const chunk of req) {
      if (!rec.ffmpeg.stdin.write(chunk)) {
        const broken = await Promise.race([once(rec.ffmpeg.stdin, 'drain').then(() => null), rec.done.then((e) => e ?? 'ffmpeg stopped')]);
        if (broken) throw new Error(broken);
      }
    }
    return;
  }
  clearTimeout(rec.timer);
  recordings.delete(id);
  rec.ffmpeg.stdin.end();
  const broken = await rec.done;
  if (broken) { await rm(rec.part, { force: true }); throw new Error(broken); }
  await rename(rec.part, join(project, 'videos', rec.file));
  return rec.file;
}

async function bodyOf(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
}
const fromHere = ({ method, headers: { origin } }) => method === 'POST' && (!origin || ['localhost', '127.0.0.1'].includes(new URL(origin).hostname));

createServer(async (req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const reply = (code, type, body) => res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
  if (!['localhost', '127.0.0.1'].includes(req.headers.host?.split(':')[0])) return reply(403, 'text/plain', 'Local only');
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
  if (path === '/record' || path.startsWith('/record/')) {
    if (!fromHere(req)) return reply(403, 'text/plain', 'Not allowed');
    try {
      return reply(200, 'text/plain', await recording(req, new URL(req.url, 'http://x')) ?? '');
    } catch (error) {
      return reply(500, 'text/plain', error.message);
    }
  }
  if (path === '/clips' || path.startsWith('/clips/')) {
    const change = CHANGES[path.slice('/clips/'.length)];
    if (change ? !fromHere(req) : path !== '/clips') return reply(403, 'text/plain', 'Not allowed');
    try {
      if (!change) return reply(200, 'application/json', JSON.stringify(await inTurn(() => clips.tree())));
      const wanted = JSON.parse(await bodyOf(req));
      await inTurn(() => change(wanted));
      return reply(204, 'text/plain');
    } catch (error) {
      return reply(409, 'text/plain', error.message);
    }
  }
  if (path === '/exports') {
    const files = await readdir(join(project, 'exports')).catch(() => []); // the folder comes with the first export
    return reply(200, 'application/json', JSON.stringify(files.filter((f) => f.endsWith('.fbx')).map((f) => f.slice(0, -4))));
  }
  // /v<number>/ makes every relative import of a changed script a fresh URL for the browser.
  const file = path === '/' ? '/src/index.html' : path === '/fbx' ? '/src/fbx.html' : path.replace(/^\/v\d+\//, '/');
  const home = open[Object.keys(open).find((folder) => file.startsWith(folder))];
  if (!home) return reply(404, 'text/plain', 'Not found');
  try {
    reply(200, types[extname(file)] ?? 'application/octet-stream', await readFile(join(home, file)));
  } catch {
    reply(404, 'text/plain', 'Not found');
  }
}).listen(port, '127.0.0.1', function () { console.log(`http://localhost:${this.address().port}/`); });
