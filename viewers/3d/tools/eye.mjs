// Keeps a browser with the viewer open, so that a picture takes about a second and not six: node tools/eye.mjs
// It ends by itself after half an hour without a picture. It shows one project: end it before you draw in another one.
import { existsSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { serve } from './serve.mjs';

export const EYE = Number(process.env.EYE_PORT ?? 41796);
const IDLE = 30 * 60 * 1000, LOOK = 60 * 1000; // ms

// The graphics card of the machine, in WSL through Mesa. Without one Chrome falls back to the processor: the same picture, but slow.
const inWsl = existsSync('/dev/dxg');
const launch = (args = []) => chromium.launch({
  executablePath: process.env.CHROME, args: [...inWsl ? ['--use-angle=gl-egl'] : [], '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...args],
  env: { ...inWsl && { GALLIUM_DRIVER: 'd3d12' }, ...process.env },
});
const answers = (url) => fetch(url, { signal: AbortSignal.timeout(1000) }).then(({ ok }) => ok, () => false);

/** A page with the viewer: of the open eye, or of a new browser. `stamp` is the age of the code: other code loads the page again. */
export async function openPage(stamp) {
  const warm = await answers(`http://127.0.0.1:${EYE}/json/version`), browser = warm ? await chromium.connectOverCDP(`http://127.0.0.1:${EYE}`) : await launch();
  const page = (warm && browser.contexts()[0]?.pages()[0]) || await (browser.contexts()[0] ?? await browser.newContext()).newPage(), seen = new Set();
  const complain = (message) => { if (!seen.has(message)) console.error(message); seen.add(message); };
  page.on('pageerror', (error) => complain(error.message));
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) complain(message.text().slice(0, 1500)); });
  if (await page.evaluate(() => window.stamp).catch(() => null) !== stamp) {
    await (page.url().startsWith('http') ? page.reload() : page.goto(`${await serve()}/?webgl`));
    await page.waitForFunction('window.ready');
  }
  await page.evaluate((now) => Object.assign(window, { stamp: now, used: Date.now() }), stamp);
  return { page, close: () => browser.close() }; // the eye itself stays open
}

if (process.argv[1] === import.meta.filename) {
  const browser = await launch([`--remote-debugging-port=${EYE}`]), start = Date.now();
  // The page must be in the first context of the browser: the connection from outside sees only that one.
  const outside = await chromium.connectOverCDP(`http://127.0.0.1:${EYE}`), page = await outside.contexts()[0].newPage();
  await page.goto(`${await serve()}/?webgl`);
  console.log(`The eye is open on port ${EYE}`);
  const end = async () => { await browser.close(); process.exit(); };
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, end);
  setInterval(async () => { if (Date.now() - (await page.evaluate(() => window.used).catch(() => null) ?? start) > IDLE) end(); }, LOOK);
}
