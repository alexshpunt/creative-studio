// Uses the viewer as the user does, with a browser and a server of its own: npm run check-viewer
// It writes a piece into the sounds/ of the project for the time of the check.
import { rm, writeFile } from 'node:fs/promises';
import { withViewer } from '../tools/browser.mjs';

await withViewer({ width: 1400, height: 900 }, async (page, address) => {
  const problems = [], states = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  await page.route('**/state', (route) => { states.push(route.request().postDataJSON()); return route.fulfill({ status: 204 }); });
  const check = (what, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', what, more); if (!ok) process.exitCode = 1; };
  const text = (s) => page.locator(s).innerText();
  const time = async () => parseFloat(await text('#clock'));
  const ready = (n) => page.waitForFunction((x) => window.ready === x, n, { timeout: 60000 });
  const file = 'sounds/effects/ui-test.js';
  const beep = (hz) => `import { osc, gain, decay } from 'llm-sound';\nexport default { length: 1, loop: true, tracks: { beep: { play: (n) => gain(osc('sine', ${hz}, 0.5), decay(0.1)), notes: [{ at: 0 }] }, low: { play: (n) => osc('sine', 100, 0.3), notes: [{ at: 0.5 }] } } };\n`;

  try {
    await page.goto(`${address}#bell`);
    await ready('bell');
    await page.keyboard.press('Space');
    await page.waitForTimeout(700);
    const t = await time();
    check('plays', t > 0.4 && t < 1, t);
    await page.waitForTimeout(3000);
    check('stops at the end', await time() === 3 && (await page.getAttribute('#play', 'title')).startsWith('Play'), await text('#clock'));

    await writeFile(file, beep(440));
    await ready('ui-test');
    check('a new file opens by itself', await text('#name') === 'ui-test', await text('#numbers'));
    await page.keyboard.press('Space');
    await page.waitForTimeout(1500);
    const looped = await time();
    check('loops', looped < 1 && looped > 0.2, looped);

    const box = await page.locator('.mix .draw').boundingBox();
    await page.mouse.move(box.x + box.width * 0.2, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.4, box.y + 20, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(500);
    const inside = await time();
    check('a selected part loops', inside >= 0.2 && inside <= 0.4, `${inside} ${await text('#hint')}`);

    await page.locator('.cs-row[data-id="beep"] .cs-eye').click();
    check('mute', await page.locator('.track[data-silent]').count() === 1);
    await page.waitForTimeout(300);
    check('state', states.at(-1).muted[0] === 'beep' && states.at(-1).selected.from > 0.19 && states.at(-1).path === 'effects/ui-test.js', JSON.stringify(states.at(-1)));

    await page.keyboard.down('Control');
    await page.mouse.move(box.x + box.width / 2, box.y + 20);
    await page.mouse.wheel(0, -500);
    await page.keyboard.up('Control');
    await page.waitForTimeout(300);
    const { view } = states.at(-1);
    check('zoom', view.to - view.from < 0.5 && Math.abs(view.from + view.to - 1) < 0.02, JSON.stringify(view));

    await writeFile(file, beep('nothing'));
    await page.waitForSelector('#error:not([hidden])');
    const shown = Date.now();
    while (!states.at(-1).error && Date.now() - shown < 8000) await page.waitForTimeout(50);
    check('a broken script says so, the sound goes on', states.at(-1).playing && states.at(-1).error, `${Date.now() - shown} ms ${JSON.stringify(states.at(-1)).slice(0, 200)}`);
    await page.screenshot({ path: '.local/ui-error.png' });
    await writeFile(file, beep(880));
    await page.waitForSelector('#error', { state: 'hidden' });
    await page.waitForTimeout(400);
    check('recovers, keeps the view, the part and the mute', states.at(-1).muted[0] === 'beep' && states.at(-1).selected && states.at(-1).view.from === view.from && states.at(-1).playing);

    await page.locator('.cs-row[data-id="beep"] .cs-eye').click();
    await page.locator('.cs-row[data-id="low"] .cs-solo').click();
    await writeFile(file, beep(660));
    await page.waitForResponse((answer) => answer.url().endsWith('/tracks/1.wav'));
    await page.waitForTimeout(400);
    check('a change keeps the solo and the selected track', states.at(-1).solo === 'low' && states.at(-1).track === 'low' && await page.locator('.track[data-silent]').getAttribute('data-track') === 'beep');

    await page.keyboard.press('Escape');
    await page.keyboard.press('Digit0');
    await page.waitForTimeout(300);
    const whole = states.at(-1);
    check('Esc clears the part and keeps the solo, 0 shows all', !whole.selected && whole.solo === 'low' && whole.view.from === 0 && whole.view.to === 1, JSON.stringify(whole));
    await page.keyboard.press('Space');

    await page.locator('nav button', { hasText: 'steps' }).click();
    await ready('steps');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.waitForTimeout(300);
    await page.screenshot({ path: '.local/ui-dark.png' });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.waitForTimeout(300);
    await page.screenshot({ path: '.local/ui-narrow.png' });
    check('no sideways scroll at 320 px', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  } finally {
    await rm(file, { force: true });
  }
  const unexpected = problems.filter((p) => !p.includes('500')); // the broken script
  check('no errors', !unexpected.length, unexpected.join('\n'));
});
