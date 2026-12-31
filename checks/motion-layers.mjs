import assert from 'node:assert/strict';

export async function check(page) {
  const row = id => page.locator('.cs-row[data-id="' + id + '"]');
  const shown = id => page.locator('#stage #' + id).isVisible();
  await row('plane').waitFor();
  const slider = page.locator('#time');
  await slider.press('Home');
  assert.equal(await slider.inputValue(), '0');
  const near = page.locator('#stage #near');
  const { x, y, width, height } = await near.boundingBox();
  const px = x + width / 2, py = y + height / 2;
  await page.mouse.move(px, py);
  await page.mouse.wheel(0, -180);
  await page.waitForFunction(() => parseInt(document.querySelector('.cs-mag').textContent) > 120);
  await page.mouse.down();
  await page.mouse.move(px + 35, py + 30, { steps: 4 });
  await page.mouse.up();
  await page.mouse.click(px + 35, py + 30);
  assert.match(await page.locator('.cs-path').innerText(), /Clouds.*Near/);
  await page.keyboard.press('f');
  assert.notEqual(await page.locator('.cs-mag').innerText(), '100%');
  await page.keyboard.press('0');
  await row('near').locator('.cs-eye').click();
  assert.equal(await shown('near'), false);
  assert.equal(await shown('far'), true);
  await row('plane').locator('.cs-solo').click();
  await page.locator('#time').press('End');
  assert.equal(await slider.inputValue(), '1');
  assert.equal(await shown('far'), false);
  assert.equal(await shown('plane'), true);
  await row('plane').locator('.cs-solo').click();
  assert.equal(await shown('near'), false);
  assert.equal(await shown('far'), true);
  await row('sun').locator('.cs-toggle').click();
  const lane = page.locator('.cs-row[data-owner="sun"] .cs-lane').first();
  assert.equal(await lane.locator('.cs-key').count(), 3);
  const box = await lane.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + 10);
  assert.ok(Math.abs(Number(await page.locator('#time').inputValue()) - .5) < .01);
  assert.equal(await shown('small'), true);
  await page.locator('#time').press('End');
  assert.equal(await shown('small'), false);
  // The sun moves over the whole scene, but fades only between 1 s and 3 s.
  const sun = page.locator('#stage #sun');
  const opacity = () => sun.getAttribute('opacity').then(Number);
  for (const t of [1, 3]) {
    await slider.evaluate((input, t) => { input.value = t / 4; input.dispatchEvent(new Event('input')); }, t);
    assert.equal(await opacity(), 1);
    const y = await sun.getAttribute('cy');
    await slider.press('ArrowLeft');
    assert.equal(await opacity() < 1, t === 3);
    await slider.press('ArrowRight');
    assert.equal(await sun.getAttribute('cy'), y);
    await slider.press('ArrowRight');
    assert.equal(await opacity() < 1, t === 1);
    assert.notEqual(await sun.getAttribute('cy'), y);
  }
  await page.setViewportSize({ width: 340, height: 480 });
  await row('clouds').locator('.cs-label').click();
  await page.keyboard.press('s');
  assert.equal(await shown('near'), true);
  await page.keyboard.press('Escape');
  assert.equal(await shown('near'), false);
}
