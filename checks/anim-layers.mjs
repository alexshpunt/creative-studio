// The layers of a character scene. checks/layers.mjs opens the page with the sample project, and this uses its animations/meeting.js.
import assert from 'node:assert/strict';

const PATIENCE = 60000; // a browser without a graphics card draws a frame slowly

export async function check(page) {
  page.setDefaultTimeout(PATIENCE);
  await page.waitForFunction(() => window.ready);

  const row = (id) => page.locator(`.cs-row[data-id="${id}"]`), chosen = page.locator('#chosen'), slider = page.locator('#time');
  const press = (id, part) => row(id).locator(part).click();
  const path = () => page.locator('.cs-path').innerText();
  const time = () => page.locator('#clock').innerText().then(parseFloat);
  /** Waits until the viewer drew a new state. */
  const drawn = () => page.evaluate(() => new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
  const seek = async (seconds) => {
    await slider.evaluate((input, at) => { input.value = at; input.dispatchEvent(new Event('input')); }, seconds / 4);
    await drawn();
  };
  const middle = async (locator) => {
    const { x, y, width, height } = await locator.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  const clickStage = async () => {
    await drawn();
    await page.mouse.click(...await middle(page.locator('#frame')));
    await drawn();
  };
  const picture = async () => {
    await drawn();
    return (await page.locator('#frame').screenshot()).toString('base64');
  };

  await page.locator('#project [data-path="meeting.js"]').click();
  await row('actor:guest').waitFor();
  await slider.press('ArrowRight'); // stops the animation
  await seek(2);

  // A row selects its object, and a click on the framed object selects its row.
  await press('actor:guest', '.cs-toggle');
  await press('actor:guest/limb:head', '.cs-toggle');
  await press('actor:guest/bone:head', '.cs-label');
  await drawn();
  assert.ok(await chosen.isVisible());
  await page.keyboard.press('f');
  await drawn();
  const [box, frame] = [await middle(chosen), await middle(page.locator('#frame'))];
  assert.ok(Math.hypot(box[0] - frame[0], box[1] - frame[1]) < 40, 'the head is in the middle of the frame');
  assert.notEqual(await page.locator('.cs-mag').innerText(), '100%');
  await page.keyboard.press('Escape');
  await drawn();
  assert.equal(await chosen.isVisible(), false);
  await clickStage();
  assert.equal(await path(), 'Guest / Head / Head');

  // Zoom and orbit keep the selection.
  const before = await page.locator('.cs-mag').innerText();
  await page.keyboard.press('-');
  await drawn();
  assert.ok(parseInt(await page.locator('.cs-mag').innerText()) < parseInt(before));
  const still = await picture();
  await page.mouse.move(...frame);
  await page.mouse.down();
  await page.mouse.move(frame[0] + 80, frame[1], { steps: 4 });
  await page.mouse.up();
  assert.notEqual(await picture(), still);
  assert.equal(await path(), 'Guest / Head / Head');
  await page.waitForTimeout(500); // the camera comes to rest

  // What is hidden does not catch the click. The other instance stays.
  await page.keyboard.press('f');
  await page.keyboard.press('v');
  await clickStage();
  assert.notEqual(await path(), 'Guest / Head / Head');
  assert.equal(await row('actor:host').evaluate((el) => el.classList.contains('cs-muted')), false);
  await page.keyboard.press('Escape');
  await page.keyboard.press('0');
  await drawn();
  assert.equal(await page.locator('.cs-mag').innerText(), '100%');

  // Solo shows one layer, and its end brings back what was hidden before, also after a step in time.
  assert.equal(await slider.inputValue(), '0.5');
  const hidden = await picture();
  await press('actor:host', '.cs-solo');
  await seek(3.4);
  await seek(2);
  await press('actor:host', '.cs-solo');
  await page.keyboard.press('Escape');
  assert.equal(await slider.inputValue(), '0.5');
  assert.ok(await picture() === hidden, 'leaving solo restores the frame after a seek');
  await page.locator('.cs-reset').click();
  assert.notEqual(await picture(), hidden);

  // The lamp is there from second 1 to 3.
  await press('group:set', '.cs-toggle');
  await press('prop:lamp', '.cs-label');
  for (const [at, isThere] of [[0.9, false], [1, true], [3, true], [3.1, false]]) {
    await seek(at);
    assert.equal(await chosen.isVisible(), isThere, `the lamp at ${at} s`);
  }

  // The tracks have the times of the script, and a press on a lane goes there.
  await press('group:crates', '.cs-toggle');
  await press('prop:left', '.cs-toggle');
  const lane = page.locator('.cs-row[data-owner="prop:left"] .cs-lane');
  assert.equal(await lane.locator('.cs-key').count(), 4);
  await lane.scrollIntoViewIfNeeded();
  await page.mouse.click(...await middle(lane));
  await drawn();
  assert.ok(Math.abs(await time() - 2) < 0.05);
  assert.equal(await path(), 'Set / Crates / Left crate / Slide');

  // The other cameras select too, and the player still plays.
  for (const camera of ['side', 'follow', 'default']) {
    await page.locator(`[data-camera=${camera}]`).click();
    await drawn();
    assert.ok(await chosen.isVisible(), `the selected layer in the camera ${camera}`);
  }
  const start = await time();
  await page.locator('#play').click();
  await page.waitForFunction((from) => parseFloat(document.getElementById('clock').textContent) !== from, start);
  await page.locator('#play').click();

  // In a narrow window every control stays inside.
  await page.locator('#toggle').click();
  await page.setViewportSize({ width: 360, height: 640 });
  await drawn();
  for (const part of ['#shots', '#layers', '#frame', '#play', '#time', '.cs-tools', '#scene']) {
    const { x, y, width, height } = await page.locator(part).boundingBox();
    assert.ok(x >= 0 && y >= 0 && x + width <= 360 && y + height <= 640, `${part} is outside of the window`);
  }
}
