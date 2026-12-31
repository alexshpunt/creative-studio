// Run with CHROME=<browser> node checks/motion.mjs. Give a project as the first argument to smoke test its first work.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const engine = join(import.meta.dirname, '../viewers/motion');
const sample = !process.argv[2], project = process.argv[2] ?? await mkdtemp(join(tmpdir(), 'motion-'));
if (sample) await cp(join(engine, 'tests/project'), project, { recursive: true });
const server = spawn(process.execPath, [join(engine, 'server.mjs')], { cwd: project, env: { ...process.env, PORT: 0 }, stdio: ['ignore', 'pipe', 'inherit'] });
let browser;
try {
  const [address] = await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw new Error('No viewer'); })]);
  browser = await chromium.launch({ executablePath: process.env.CHROME });
  const page = await browser.newPage();
  page.on('pageerror', console.error);
  const url = String(address).trim();
  if (sample) {
    await page.goto(url + '#missing');
    await page.locator('#error').waitFor();
    assert.ok(await page.locator('.cs-frame').isDisabled(), 'no selection to frame before the first load');
    assert.ok(await page.locator('.cs-reset').isHidden(), 'nothing to restore before the first load');
  }
  await page.goto(url);
  await page.locator('#stage svg').first().waitFor();
  await page.keyboard.press('Space');
  const slider = page.locator('#time'), stage = page.locator('#stage');
  const frame = () => stage.innerHTML();
  await slider.press('Home');
  const first = await frame();
  await slider.press('ArrowRight');
  assert.notEqual(await frame(), first);
  await slider.press('ArrowLeft');
  assert.equal(await frame(), first);
  await page.locator('#play').click();
  await page.waitForFunction(() => document.getElementById('time').valueAsNumber > 0);
  await page.keyboard.press('Space');
  if (sample) {
    // Compare the distances the plane travels in equal time intervals at each end.
    const spacing = fractions => slider.evaluate((input, times) => {
      const points = times.map(time => {
        input.value = time;
        input.dispatchEvent(new Event('input'));
        const { e, f } = document.querySelector('#plane').transform.baseVal[0].matrix;
        return [e, f];
      });
      return points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]));
    }, fractions);
    const [a, b, c] = await spacing([0, .05, .1, .15]);
    const [d, e, f] = await spacing([.85, .9, .95, 1]);
    assert.ok(0 < a && a < b && b < c, `takeoff: ${a}, ${b}, ${c}`);
    assert.ok(d > e && e > f && f > 0, `landing: ${d}, ${e}, ${f}`);
    for (const width of [1000, 340]) {
      await page.setViewportSize({ width, height: 480 });
      const pose = async (x, y, angle, sun) => {
        const [tx, ty, turn, cy] = await page.evaluate(() => {
          const plane = document.querySelector('#plane').transform.baseVal;
          const { e, f } = plane[0].matrix;
          return [e, f, plane[1].angle, +document.querySelector('#sun').getAttribute('cy')];
        });
        assert.ok(Math.hypot(tx - x, ty - y) < 1, `at ${tx}, ${ty}`);
        assert.ok(Math.abs(turn - angle) < 2, `angle ${turn}`);
        assert.ok(Math.abs(cy - sun) < 1);
      };
      await slider.press('Home');
      await pose(52, 136, 49, 152);
      await slider.press('End');
      await pose(708, 45, -37, 128);
      const box = await slider.boundingBox();
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      assert.ok(Math.abs(Number(await slider.inputValue()) - 0.5) < 0.02);
      // The midpoint can be between two physical pixels.
      await slider.evaluate((input) => { input.value = 0.5; input.dispatchEvent(new Event('input')); });
      const middle = await frame();
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowLeft');
      assert.equal(await frame(), middle);
      const [x, y, angle] = await page.evaluate(() => {
        const path = document.querySelector('#path'), half = path.getTotalLength() / 2;
        const a = path.getPointAtLength(half - 1), b = path.getPointAtLength(half + 1);
        return [(a.x + b.x) / 2, (a.y + b.y) / 2, Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI];
      });
      await pose(x, y, angle, 112);
      if (process.env.SHOTS) await page.screenshot({path:join(process.env.SHOTS, `flight-${width}.png`)});
    }
    const file = join(project, 'animations/flight.js'), script = await readFile(file, 'utf8');
    await page.locator('.cs-row[data-id="clouds"] .cs-toggle').click();
    await page.locator('.cs-row[data-id="near"] .cs-eye').click();
    await page.locator('.cs-row[data-id="far"] .cs-label').click();
    const ids = () => page.locator('.cs-row[data-id]').evaluateAll(rows => rows.map(row => row.dataset.id));
    const before = await ids(), pose = await page.locator('#plane').getAttribute('transform');
    await writeFile(file, 'export default ;');
    await page.locator('#error').waitFor();
    await writeFile(file, script.replace('#ff9662', '#ffee00'));
    await page.locator('#sun[fill="#ffee00"]').waitFor();
    assert.equal(await page.locator('#error').isVisible(), false);
    assert.equal(await slider.inputValue(), '0.5');
    assert.deepEqual(await ids(), before);
    assert.equal(await page.locator('#plane').getAttribute('transform'), pose);
    assert.equal(await page.locator('#near').isVisible(), false);
    assert.equal(await page.locator('.cs-chosen').getAttribute('data-id'), 'far');
    await page.locator('.cs-row[data-id="plane"] .cs-toggle').click();
    await page.locator('.cs-row[data-owner="plane"] .cs-track').last().click();
    await writeFile(file, script.replace("name: 'Turn'", "name: 'Bank'"));
    await page.locator('#sun[fill="#ff9662"]').waitFor();
    const chosen = page.locator('.cs-chosen');
    assert.equal(await chosen.getAttribute('data-owner'), 'plane');
    assert.equal(await chosen.getAttribute('data-track-id'), 'turn');
    assert.ok(await chosen.isVisible());

    // A work can use the same IDs as the viewer.
    await writeFile(file, `import { animation } from 'llm-motion';
      export default animation({ width: 300, height: 100, duration: 4, svg: \`
        <rect id="time" width="40" height="40"/>
        <rect id="box" x="100" width="40" height="40"/>
        <rect id="art" x="200" width="40" height="40"/>
      \` });`);
    const rect = stage.locator('rect#box');
    await rect.waitFor();
    const bounds = await rect.boundingBox();
    await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    assert.deepEqual({
      selected: await chosen.evaluateAll(rows => rows.map(row => row.dataset.id)),
      width: await stage.locator('rect#time').evaluate(node => node.getBBox().width),
    }, { selected: ['box'], width: 40 });
    await stage.locator('svg').click({ position: { x: 5, y: 60 } });
    assert.equal(await chosen.count(), 0);
  }
  console.log('PASS', await page.title());
} finally {
  server.kill();
  await browser?.close();
  if (sample) await rm(project, { recursive: true, force: true });
}
