// The layers of the picture viewer. `page` is open at the sample project of viewers/2d.
import assert from 'node:assert/strict';

const SIZE = [800, 500], HUT = [320, 210, 160, 140], NEAR = 3; // units of the sample; px that a rounded edge can be off
/** Places of the sample where only one layer has its colour. */
const MOON = [620, 110], WALL = [360, 310], SKY = [100, 60], HILL = [100, 470];

export async function check(page) {
  await page.setViewportSize({ width: 1000, height: 640 });
  await ready(page);
  await selects(page);
  await hidesAndSolos(page);
  await moves(page);
  await keepsHelpersOut(page);
  await fitsNarrow(page);
  await comments(page);
}

const row = (page, id) => page.locator(`.cs-row[data-id="${id}"]`);
const ready = async (page) => { await row(page, 'moon').waitFor({ timeout: 60000 }); await chosen(page, null); };
const chosen = (page, id) => page.waitForFunction((id) => (document.querySelector('.cs-chosen')?.dataset.id ?? null) === id, id);
const near = (a, b, words) => assert.ok(a.every((v, i) => Math.abs(v - b[i]) <= NEAR), `${words}: ${a.map(Math.round)} and not ${b.map(Math.round)}`);

/** Selects a layer in the tree and gives its frame on the page. */
async function frameOf(page, id) {
  await row(page, id).locator('.cs-label').click();
  await chosen(page, id);
  let last = '';
  for (const end = Date.now() + 30000; Date.now() < end;) { // the frame comes a moment after the row
    const { x = 0, y = 0, width = 0, height = 0 } = await page.locator('#box').boundingBox() ?? {}, now = [x, y, width, height];
    if (width && String(now) === last) return now;
    last = String(now);
    await page.waitForTimeout(150);
  }
  throw new Error(`No stable frame for ${id}`);
}
/** Where points of the picture are on the page. The sky fills the picture, so its frame is the picture. */
async function mapOf(page) {
  const [left, top, width] = await frameOf(page, 'sky'), zoom = width / SIZE[0];
  return { zoom, at: ([x, y]) => [left + x * zoom, top + y * zoom] };
}
async function colour(page, place) {
  await page.waitForTimeout(250);
  const [x, y] = place.map(Math.round), data = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64');
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob()), c = new OffscreenCanvas(1, 1).getContext('2d');
    c.drawImage(image, 0, 0);
    return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, data);
}
const differ = (a, b) => a.some((v, i) => Math.abs(v - b[i]) > 12);

async function selects(page) {
  assert.deepEqual(await page.locator('.cs-row').evaluateAll((rows) => rows.map((each) => each.dataset.id)), ['moon', 'hut', 'hill', 'sky'], 'the front layer is on top');
  assert.equal(await page.locator('.cs-lane').count(), 0, 'a picture has no timeline');
  const { at, zoom } = await mapOf(page);
  for (const [id, place] of Object.entries({ moon: MOON, hut: WALL, sky: SKY, hill: HILL })) {
    await page.mouse.click(...at(place));
    await chosen(page, id);
  }
  near(await frameOf(page, 'hut'), [...at(HUT), HUT[2] * zoom, HUT[3] * zoom], 'the frame of the hut');
  await page.keyboard.press('Escape');
  await chosen(page, null);
  assert.equal(await page.locator('#box').isVisible(), false);
}

async function hidesAndSolos(page) {
  const { at } = await mapOf(page), place = at(WALL), whole = await colour(page, place);
  await row(page, 'hut').locator('.cs-eye').click();
  const without = await colour(page, place);
  assert.ok(differ(whole, without), 'the hidden hut is gone');
  await page.mouse.click(...place);
  await page.waitForFunction(() => ['hill', 'sky'].includes(document.querySelector('.cs-chosen')?.dataset.id)); // a hidden layer is not under the pointer
  await row(page, 'moon').locator('.cs-solo').click();
  const alone = await colour(page, place);
  assert.ok(differ(alone, without) && differ(alone, whole), 'only the moon shows');
  await page.keyboard.press('Escape');
  assert.ok(!differ(await colour(page, place), without), 'the hut is still hidden after the solo');
  await page.locator('.cs-reset').click();
  await page.mouse.click(...at(SKY)); // takes the pin from the hut
  assert.ok(!differ(await colour(page, place), whole), 'Show all brings the hut back');
}

async function moves(page) {
  const before = await mapOf(page), place = before.at(WALL);
  await page.mouse.move(...place);
  await page.mouse.wheel(0, -400);
  const closer = await mapOf(page);
  assert.ok(closer.zoom > before.zoom * 1.5, 'the wheel zooms');
  near(closer.at(WALL), place, 'the place under the pointer after the zoom');
  await page.mouse.move(...place);
  await page.mouse.down();
  await page.mouse.move(place[0] + 60, place[1] + 40, { steps: 4 });
  await page.mouse.up();
  const moved = await mapOf(page);
  near(moved.at(WALL), [place[0] + 60, place[1] + 40], 'the dragged place');
  await page.mouse.click(...moved.at(WALL));
  await chosen(page, 'hut');
  await page.keyboard.press('f');
  await page.waitForTimeout(300);
  const [x, y, width, height] = await frameOf(page, 'hut'), room = await page.locator('#room').boundingBox();
  near([x + width / 2, y + height / 2], [room.width / 2, room.height / 2], 'the middle of the framed hut');
  await page.keyboard.press('0');
  await page.waitForTimeout(300);
  near((await mapOf(page)).at(WALL), place, 'the place after the fit');
  await page.locator('#size').click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator('.cs-mag').textContent(), '100%');
  await page.locator('#size').click();
}

/** A helper starts off, "Show all" leaves it off, and a saved file keeps the solo and the eyes. */
async function keepsHelpersOut(page) {
  const file = /\/scenes\/hut\/hut\.js$/;
  await page.route(file, async (route) => {
    const text = await (await route.fetch()).text();
    await route.fulfill({ contentType: 'text/javascript', body: text.replace('export default (art) => art.draw(', `export default (art) => { art.draw('study', (c) => { c.fillStyle = '#ff00ff'; c.fillRect(300, 200, 200, 200); }, { visible: false }); art.draw(`).replace(/\}\);\s*$/, '}); };') });
  });
  await page.reload();
  await row(page, 'study').waitFor({ timeout: 60000 });
  const isOn = (id) => row(page, id).locator('.cs-eye').getAttribute('aria-pressed'), pink = [255, 0, 255], place = (await mapOf(page)).at([350, 380]);
  assert.equal(await isOn('study'), 'false');
  assert.equal(await page.locator('.cs-reset').isVisible(), false);
  assert.ok(differ(await colour(page, place), pink), 'the picture has no helper');
  await row(page, 'moon').locator('.cs-eye').click();
  await row(page, 'study').locator('.cs-solo').click();
  assert.ok(!differ(await colour(page, place), pink), 'the solo shows the helper');
  const answer = page.waitForResponse((each) => file.test(new URL(each.url()).pathname));
  await page.evaluate(() => new BroadcastChannel('events').postMessage({ type: 'message', data: JSON.stringify({ dir: 'scenes', file: 'hut/hut.js' }) }));
  await answer;
  await page.waitForTimeout(1500);
  assert.equal(await row(page, 'study').locator('.cs-solo').getAttribute('aria-pressed'), 'true', 'a saved file keeps the solo');
  assert.ok(!differ(await colour(page, place), pink));
  await page.keyboard.press('Escape');
  assert.deepEqual([await isOn('moon'), await isOn('study')], ['false', 'false'], 'a saved file keeps the eyes');
  await page.locator('.cs-reset').click();
  assert.deepEqual([await isOn('moon'), await isOn('study')], ['true', 'false']);
  await page.unroute(file);
}

async function fitsNarrow(page) {
  await page.setViewportSize({ width: 340, height: 600 });
  await page.waitForTimeout(300);
  const [room, panel, bar] = await Promise.all(['#room', '#panel', '#bar'].map((id) => page.locator(id).boundingBox()));
  assert.ok(room.height > 200 && bar.y >= room.y + room.height - 1 && panel.y >= bar.y + bar.height - 1, 'the picture, the toolbar and the tree are below each other');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 340);
  await page.setViewportSize({ width: 1000, height: 640 });
}

/** The page in a frame of an app, with a stand-in for the comments of the app. */
async function comments(page) {
  const { origin } = new URL(page.url());
  await page.route('**/studio/frame-page.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `export default (parts) => {
    Object.assign(window, { parts, places: [] });
    return { click: (x, y) => places.push(parts.under(x, y)), turned() {}, drawn() {}, ready() {} };
  };` }));
  await page.route('**/host', (route) => route.fulfill({ contentType: 'text/html', body: '<body style="margin:0"><iframe src="/?studio=ink&parts=here#hut" style="border:0;width:900px;height:600px"></iframe>' }));
  await page.goto(`${origin}/host`);
  const inside = page.frameLocator('iframe'), frame = await (await page.locator('iframe').elementHandle()).contentFrame();
  await inside.locator('.cs-row[data-id="moon"]').waitFor({ timeout: 60000 });
  await frame.waitForFunction(() => window.parts);
  await inside.locator('.cs-row[data-id="sky"] .cs-label').click();
  await inside.locator('#box').waitFor();
  const { x, y, width } = await inside.locator('#box').boundingBox(), at = (place) => [x + place[0] * width / SIZE[0], y + place[1] * width / SIZE[0]];
  assert.ok(at(MOON)[0] < (await inside.locator('#panel').boundingBox()).x, 'the moon is in the new frame');
  await page.mouse.click(...at(MOON));
  await frame.waitForFunction(() => document.querySelector('.cs-chosen')?.dataset.id === 'moon');
  assert.equal(await frame.evaluate(() => places.length), 0, 'a selection opens no comment');
  await inside.locator('.cs-comment').click();
  await page.mouse.click(...at(WALL));
  const [place] = await frame.evaluate(() => places);
  near(place.at, WALL, 'the place of the comment');
  assert.equal(await frame.evaluate(() => document.querySelector('.cs-chosen').dataset.id), 'moon', 'a comment keeps the selection');
  const photo = await frame.evaluate(async (place) => { const { picture, spot } = await parts.photo(place); return [picture.width, spot.x, spot.y]; }, place);
  near(photo, [1200, WALL[0] / SIZE[0], WALL[1] / SIZE[1]], 'the photo for the agent');
  await frame.evaluate((place) => parts.look({ ...place, only: 'hut' }), place);
  await frame.waitForFunction(() => document.querySelector('.cs-row[data-id="hut"] .cs-solo').getAttribute('aria-pressed') === 'true');
}
