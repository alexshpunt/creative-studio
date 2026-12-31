// One browser and one project at a time. Pass engine names to check a subset.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright-core';

const samples = { motion: 'animations/flight.js', anim: 'animations', '3d': 'scenes/stool.js',
  '2d': 'scenes/hut', sound: 'sounds/effects/bell.js' };
const root = join(import.meta.dirname, '..'), home = await mkdtemp(join(tmpdir(), 'studio-layers-'));
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: [
  '--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--enable-features=Vulkan',
  '--use-vulkan=swiftshader', '--use-angle=vulkan', '--disable-blink-features=AutomationControlled',
] });
const failures = [];
try {
  for (const kind of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(samples)) {
    const engine = join(root, 'viewers', kind), cwd = join(home, kind);
    for (const file of ['package.json', samples[kind]]) {
      await mkdir(dirname(join(cwd, file)), { recursive: true });
      await cp(join(engine, 'tests/project', file), join(cwd, file), { recursive: true });
    }
    const server = spawn(process.execPath, [join(engine, 'server.mjs')], {
      cwd, env: { ...process.env, PORT: 0 }, stdio: ['ignore', 'pipe', 'inherit'],
    });
    const page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
    page.setDefaultTimeout(60000);
    const errors = [];
    page.on('pageerror', error => { console.error(error); errors.push(error.message); });
    try {
      const [address] = await Promise.race([once(server.stdout, 'data'),
        once(server, 'exit').then(() => { throw new Error('Viewer did not start'); })]);
      const { check } = await import('./' + kind + '-layers.mjs');
      await page.goto(String(address).trim());
      await page.locator('.cs-row[data-id]').first().waitFor({ timeout: 60000 });
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, kind + '-wide.png') });
      await check(page, cwd);
      assert.deepEqual(errors, []);
      console.log('PASS', kind);
    } catch (error) {
      console.error('FAIL', kind, error);
      failures.push(kind);
    } finally {
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, kind + '.png') });
      await page.close();
      server.kill();
    }
  }
} finally {
  await browser.close();
  await rm(home, { recursive: true, force: true });
}
assert.deepEqual(failures, []);
