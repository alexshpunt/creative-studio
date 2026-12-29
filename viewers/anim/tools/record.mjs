// Records a camera of a clip into videos/CLIP-CAMERA.mp4, like the Record button of the viewer.
//   node tools/record.mjs hop [--camera side,default,follow] [--lens '24 mm'] [--environment] [--from 0] [--to 2] [--speed 1] [--fps 60] [--size 1920x1080]
// Without a graphics card a long clip takes minutes: the button is much faster.
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

const { values: o, positionals: [clip] } = parseArgs({
  allowPositionals: true,
  options: {
    camera: { type: 'string', default: 'side,default,follow' }, lens: { type: 'string', default: 'fisheye' }, environment: { type: 'boolean', default: false }, from: { type: 'string', default: '0' }, to: { type: 'string' },
    speed: { type: 'string', default: '1' }, fps: { type: 'string', default: '60' }, size: { type: 'string', default: '1920x1080' },
  },
});
const [width, height] = o.size.split('x').map(Number);
// WSL lends the graphics card of Windows through /dev/dxg.
const browser = await chromium.launch({ executablePath: process.env.CHROME, ...existsSync('/dev/dxg')
  ? { args: ['--use-angle=gl-egl', '--ignore-gpu-blocklist', '--enable-gpu'], env: { ...process.env, GALLIUM_DRIVER: 'd3d12', LD_LIBRARY_PATH: '/usr/lib/wsl/lib' } }
  : { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.goto(await serve());
await page.waitForFunction('window.ready');
for (const camera of o.camera.split(',')) {
  const file = await page.evaluate((q) => window.record(q), {
    clip, camera, lens: o.lens, environment: o.environment, width, height, detail: 1, speed: Number(o.speed), fps: Number(o.fps), from: Number(o.from), to: o.to === undefined ? undefined : Number(o.to),
  });
  console.log(`videos/${file}`);
}
await browser.close();
process.exit();
