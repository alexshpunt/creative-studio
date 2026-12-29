// The eyes of the agent: a picture of a piece as the user sees it, and the numbers of tools/render.mjs.
//   node tools/look.mjs steps [--from 4] [--to 6] [--size 1400x900]
// The picture goes to .local/NAME.png.
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { withViewer } from './browser.mjs';
import { nameOf, pathOf } from './pieces.mjs';
import { engine, project } from './project.mjs';

const { values: o, positionals: [wanted] } = parseArgs({
  allowPositionals: true,
  options: { from: { type: 'string', default: '0' }, to: { type: 'string' }, size: { type: 'string', default: '1400x900' } },
});
if (!wanted) throw new Error('Which piece? node tools/look.mjs NAME');
const name = nameOf(await pathOf(wanted)), [width, height] = o.size.split('x').map(Number);
execFileSync('node', [join(engine, 'tools/render.mjs'), name], { stdio: 'inherit' });

await withViewer({ width, height }, async (page, address) => {
  page.on('pageerror', (error) => console.error(error.message));
  page.on('console', (message) => ['error', 'warning'].includes(message.type()) && console.error(message.text()));
  await page.goto(`${address}#${name}`);
  await page.waitForFunction((n) => window.ready === n, name, { timeout: 120000 });
  if (o.from !== '0' || o.to) await page.evaluate(([from, to]) => window.look(from, to ?? Infinity), [Number(o.from), o.to && Number(o.to)]);
  const card = await page.evaluate(() => window.card);
  if (!card) throw new Error('There is no picture: this browser has no WebGPU. Name another browser in CHROME. The numbers above are right.');
  await page.screenshot({ path: join(project, '.local', `${name}.png`) });
  console.log(`.local/${name}.png, drawn by ${card}`);
});
