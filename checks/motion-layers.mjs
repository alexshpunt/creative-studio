import assert from 'node:assert/strict';

export async function check(page) {
  const row = id => page.locator('.cs-row[data-id="' + id + '"]');
  const shown = id => page.locator('#stage #' + id).isVisible();
  await row('plane').waitFor();
  await page.locator('#time').press('Home');
  await page.locator('#stage #near').click();
  assert.match(await page.locator('.cs-path').innerText(), /Clouds.*Near/);
  await page.keyboard.press('f');
  assert.notEqual(await page.locator('.cs-mag').innerText(), '100%');
  await page.keyboard.press('0');
  await row('near').locator('.cs-eye').click();
  assert.equal(await shown('near'), false);
  assert.equal(await shown('far'), true);
  await row('plane').locator('.cs-solo').click();
  await page.locator('#time').press('End');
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
  await page.setViewportSize({ width: 340, height: 480 });
  await row('clouds').locator('.cs-label').click();
  await page.keyboard.press('s');
  assert.equal(await shown('near'), true);
  await page.keyboard.press('Escape');
  assert.equal(await shown('near'), false);
}
