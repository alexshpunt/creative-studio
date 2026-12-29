// The agent's eyes. Renders a clip into a contact sheet and prints foot and reach problems.
//   node tools/sheet.mjs walk [--views side,front] [--frames 8] [--from 0] [--to 0.5] [--size 260] [--focus hero] [--trail handR,com]
// The picture goes to .local/<clip>.png.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { measure, trails } from '../core/trails.js';
import { World } from '../core/world.js';
import { check } from './check.mjs';
import { clips } from './clips.mjs';
import { project } from './project.mjs';
import { serve } from './serve.mjs';

const { values: o, positionals: [name] } = parseArgs({
  allowPositionals: true,
  options: {
    views: { type: 'string', default: 'side,front' }, frames: { type: 'string', default: '8' },
    from: { type: 'string', default: '0' }, to: { type: 'string' }, size: { type: 'string', default: '260' },
    focus: { type: 'string' }, trail: { type: 'string' },
  },
});

const { default: clip } = await clips.load(name);
check(clip);
if (o.trail) {
  const world = new World(clip);
  for (const actor of Object.keys(world.actors)) for (const [part, path] of Object.entries(trails(world, actor, o.trail.split(',')))) {
    const { length, fastest, hardest } = measure(path);
    console.log(`${actor}: ${part} goes ${length.toFixed(2)} m, fastest ${fastest.speed.toFixed(1)} m/s at ${fastest.t.toFixed(2)} s, hardest change ${hardest.g.toFixed(0)} g at ${hardest.t.toFixed(2)} s`);
  }
}

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.goto(await serve());
await page.waitForFunction('window.ready');
const url = await page.evaluate((q) => window.sheet(q), {
  clip: name, views: o.views.split(','), frames: Number(o.frames), from: Number(o.from),
  to: o.to === undefined ? undefined : Number(o.to), size: Number(o.size), focus: o.focus, trail: o.trail?.split(','),
});
await browser.close();
await mkdir(`${project}/.local`, { recursive: true });
await writeFile(`${project}/.local/${name}.png`, Buffer.from(url.split(',')[1], 'base64'));
console.log(`.local/${name}.png`);
process.exit();
