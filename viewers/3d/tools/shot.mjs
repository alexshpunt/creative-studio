// The eyes of the agent: draws a scene from several sides into .local/NAME.png, with the light and the materials of the viewer.
//   node tools/shot.mjs stool [--views scene,front,right,top] [--size 640x640] [--mode material|clay|normals|wire]
//                           [--focus PART] [--from x,y,z --to x,y,z] [--fov 32] [--times 0,0.5,1] [--out FILE]
//                           [--reference off|behind|over] [--opacity 0.5] [--compare] [--grid] [--proportions]
//                           [--region head] works only inside a region of the reference, [--blink] draws the model and the reference side by side
// With tools/eye.mjs in the background a browser stays open, and a picture takes about a second.
// .local/eye.json moves the work to another machine: { "host": ssh name, "dir": folder there, "env": {}, "start": command that starts the eye }.
// The project goes to that folder and the engine to its folder `engine`, which needs `npm install` there once.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { EYE, openPage } from './eye.mjs';
import { engine, project, studio } from './project.mjs';

const ENGINE = ['core', 'kit', 'src', 'tools', 'server.mjs', 'package.json', 'package-lock.json'], PROJECT = ['scenes', 'assets', 'package.json'];
const text = (value) => ({ type: 'string', default: value }), flag = { type: 'boolean', default: false };
const { values: o, positionals: [named] } = parseArgs({
  args: process.argv.slice(2).reduce((all, word) => (/^-[\d.]/.test(word) ? [...all.slice(0, -1), `${all.at(-1)}=${word}`] : [...all, word]), []), // --from -1,2,3 is a value, not an option
  allowPositionals: true,
  options: {
    views: { type: 'string' }, size: { type: 'string' }, mode: text('material'), times: text('0'), reference: text('behind'), opacity: { type: 'string' },
    focus: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, fov: { type: 'string' }, out: { type: 'string' },
    compare: flag, blink: flag, region: { type: 'string' }, grid: flag, proportions: flag, options: { type: 'string' },
  },
});
const numbers = (list, separator = ',') => list?.split(separator).map(Number);
const options = o.options ? JSON.parse(o.options) : {
  scene: named, views: o.from ? ['camera'] : (o.views ?? 'scene,front,right,top').split(','), times: numbers(o.times), size: numbers(o.size ?? '640x640', 'x'), mode: o.mode, focus: o.focus,
  from: numbers(o.from), to: numbers(o.to), fov: o.fov && Number(o.fov),
  lens: { reference: o.blink ? 'over' : o.reference, opacity: Number(o.opacity ?? (o.reference === 'over' ? 0.5 : 1)), compare: o.compare, grid: o.grid, proportions: o.proportions, blink: o.blink, region: o.region ?? null },
};
if (!options.scene) throw new Error('Which scene? node tools/shot.mjs NAME');
const out = resolve(o.out ?? join(project, '.local', `${options.scene}.png`)), far = join(project, '.local/eye.json');
await mkdir(dirname(out), { recursive: true });
if (existsSync(far) && !o.options) elsewhere(JSON.parse(readFileSync(far, 'utf8')));
else await here();
console.log(out);
process.exit();

async function here() {
  const { page, close } = await openPage(stamp());
  try {
    const { url, report } = await page.evaluate((wanted) => window.shot(wanted), options);
    await writeFile(out, Buffer.from(url.split(',')[1], 'base64'));
    for (const { view, match, out: edges } of report) {
      const centimetres = edges && Object.entries(edges).map(([edge, metres]) => `${edge} ${(metres * 100).toFixed(1)}`).join(', ');
      console.log(`${view.padEnd(6)} match ${(match * 100).toFixed(1)} %${edges ? `  model outside the reference in cm: ${centimetres}` : '  no model'}`);
    }
  } finally {
    await close();
  }
}
/** The age of the code that the page has loaded. A scene is read again for each picture, the library is not. */
function stamp() {
  const folders = [...['core', 'kit', 'src'].map((dir) => join(engine, dir)), join(studio, 'shared')];
  const files = folders.flatMap((folder) => readdirSync(folder, { recursive: true }).map((file) => join(folder, file)));
  return Math.max(...files.map((file) => Math.floor(statSync(file).mtimeMs / 1000)));
}

function elsewhere({ host, dir, env = {}, start }) {
  const share = ['-o', 'ControlMaster=auto', '-o', 'ControlPersist=20m', '-o', `ControlPath=/tmp/llm-3d-${process.getuid()}-%C`];
  const ssh = (command) => execFileSync('ssh', [...share, host, command], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const copy = (...paths) => execFileSync('rsync', ['-a', '--delete', '-e', `ssh ${share.join(' ')}`, ...paths], { stdio: 'inherit' });
  const send = (from, names, to) => copy(...names.map((name) => join(from, name)).filter(existsSync), `${host}:${to}/`);
  ssh(`mkdir -p ${dir}/engine`);
  send(project, PROJECT, dir);
  send(engine, ENGINE, `${dir}/engine`);
  send(studio, ['shared'], `${dir}/engine`);
  const quote = (value) => `'${String(value).replaceAll("'", "'\\''")}'`;
  const set = Object.entries(env).map(([key, value]) => `${key}=${quote(value)}`).join(' ');
  if (start) ssh(`curl -sf -m 1 -o /dev/null localhost:${EYE}/json/version || (cd ${dir} && ${start})`);
  process.stdout.write(ssh(`cd ${dir} && ${set} node engine/tools/shot.mjs --out .local/eye.png --options ${quote(JSON.stringify(options))}`).replace(/.*eye\.png\n$/, ''));
  copy(`${host}:${dir}/.local/eye.png`, out);
}
