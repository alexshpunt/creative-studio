// The layers of the model viewer. `page` is open at the sample project of viewers/3d.
import assert from 'node:assert/strict';

const SEAT = 'stool/seat', LEGS = 'stool/legs', LEG = 'stool/legs/leg 1', OTHER = 'stool/legs/leg 2';
const PATIENCE = 60000, SAME = 0.3; // ms; the mean difference of two pictures that show the same, of 255

export async function check(page) {
  await page.setViewportSize({ width: 1100, height: 700 });
  await ready(page);
  await picks(page);
  await movesAndFrames(page);
  await hidesAndSolos(page);
  await keepsTheLayersOnAReload(page);
  await flatViews(page);
  await fitsNarrow(page);
  await comments(page);
}

const row = (page, id) => page.locator(`.cs-row[data-id="${id}"]`);
const ready = (page) => page.waitForFunction(() => window.ready && window.stage.root && document.querySelector('.cs-row'), null, { timeout: PATIENCE });
const chosen = (page, id) => page.waitForFunction((id) => (document.querySelector('.cs-chosen')?.dataset.id ?? null) === id, id);
const zoomOf = async (page) => parseInt(await page.locator('.cs-mag').innerText(), 10);
const zoomIs = (page, wanted) => page.waitForFunction((wanted) => {
  const now = parseInt(document.querySelector('.cs-mag').textContent, 10);
  return wanted === 'more' ? now > 105 : now === wanted;
}, wanted);
const drawn = (page) => page.evaluate((ids) => ids.filter((id) => stage.layers.object(id).layers.mask), [SEAT, LEG, OTHER]);
/** Where the middle of a layer is on the page. */
const middle = (page, id) => page.evaluate((id) => {
  const corners = stage.layers.corners(id), center = corners.reduce((sum, corner) => sum.add(corner), corners[0].clone().set(0, 0, 0)).divideScalar(8);
  const { clientX, clientY } = stage.spot(center);
  return [clientX, clientY];
}, id);
/** The pixels of the model alone, without the box of the selection and the controls. */
const picture = (page) => page.evaluate(() => {
  stage.renderer._nodes.nodeFrame.update();
  stage.render();
  const paint = Object.assign(new OffscreenCanvas(160, 120)).getContext('2d');
  paint.drawImage(stage.renderer.domElement, 0, 0, 160, 120);
  return [...paint.getImageData(0, 0, 160, 120).data];
});
const difference = (a, b) => a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
async function select(page, id) {
  await page.mouse.click(...await middle(page, id));
  await chosen(page, id);
}

async function picks(page) {
  assert.equal(await page.locator('.cs-lane, .cs-scale').count(), 0, 'a model has no timeline');
  await select(page, LEG);
  assert.match(await page.locator('.cs-path').innerText(), /stool.*legs.*leg 1/);
  assert.equal(await row(page, LEG).isVisible(), true);
  await page.keyboard.press('Escape');
  await chosen(page, null);
}

async function movesAndFrames(page) {
  await zoomIs(page, 100);
  await row(page, SEAT).locator('.cs-label').click();
  await page.keyboard.press('f');
  await zoomIs(page, 'more');
  await page.keyboard.press('0');
  await zoomIs(page, 100);

  const at = await middle(page, SEAT), direction = () => page.evaluate(() => stage.camera.quaternion.toArray());
  await page.mouse.move(...at);
  await page.mouse.wheel(0, -300);
  await zoomIs(page, 'more');
  await page.waitForTimeout(300);
  const zoomed = await middle(page, SEAT);
  assert.ok(Math.hypot(zoomed[0] - at[0], zoomed[1] - at[1]) < 12, `the wheel zooms at the pointer: ${at} to ${zoomed}`);

  const before = await direction(), drag = async (button) => {
    await page.mouse.move(300, 560);
    await page.mouse.down({ button });
    await page.mouse.move(360, 530, { steps: 6 });
    await page.mouse.up({ button });
    await page.waitForTimeout(500);
  };
  await drag('right');
  assert.ok(difference(before, await direction()) < 1e-6, 'the right button does not turn the model');
  const moved = await middle(page, SEAT);
  assert.ok(Math.hypot(moved[0] - zoomed[0], moved[1] - zoomed[1]) > 20, 'the right button moves the model');
  await drag('left');
  assert.ok(difference(before, await direction()) > 1e-3, 'the left button turns the model');
  await page.keyboard.press('0');
  await zoomIs(page, 100);
  await page.locator('.cs-plus').click();
  await zoomIs(page, 125);
  await page.locator('.cs-minus').click();
  await zoomIs(page, 100);
  await select(page, OTHER);
}

async function hidesAndSolos(page) {
  const whole = await picture(page);
  const guides = () => page.locator('#guides').evaluate(async canvas => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
    return canvas.toDataURL();
  });
  await page.keyboard.press('Escape');
  const empty = await guides();
  await row(page, LEG).locator('.cs-label').click();
  assert.ok(await guides() !== empty, 'the selected leg has a box');
  await row(page, LEG).locator('.cs-eye').click();
  assert.ok(await guides() === empty, 'the hidden leg has no box');
  assert.deepEqual(await drawn(page), [SEAT, OTHER]);
  assert.ok(await page.locator('.cs-frame').isDisabled());
  const position = () => page.evaluate(() => stage.camera.position.toArray());
  const before = await position();
  await page.keyboard.press('f');
  assert.ok(difference(before, await position()) < 1e-6, 'F leaves the camera in place for a hidden layer');
  const without = await picture(page);
  assert.ok(difference(whole, without) > SAME, 'a hidden leg is not in the picture');
  await page.mouse.click(...await middle(page, LEG));
  assert.notEqual(await page.evaluate(() => document.querySelector('.cs-chosen')?.dataset.id), LEG, 'a click does not find what is hidden');

  await row(page, LEGS).locator('.cs-solo').click();
  assert.deepEqual(await drawn(page), [LEG, OTHER]);
  await row(page, SEAT).locator('.cs-solo').click();
  assert.deepEqual(await drawn(page), [SEAT]);
  await row(page, SEAT).locator('.cs-solo').click();
  assert.deepEqual(await drawn(page), [SEAT, OTHER], 'the end of solo brings the earlier layers back');
  assert.ok(difference(without, await picture(page)) < SAME);

  await page.locator('[data-mode=wire]').click();
  const wires = await picture(page);
  await row(page, LEG).locator('.cs-eye').click();
  assert.ok(difference(wires, await picture(page)) > 0.01, 'the lines of a hidden leg are hidden too');
  await page.locator('[data-mode=material]').click();
  assert.ok(difference(whole, await picture(page)) < SAME);
}

async function keepsTheLayersOnAReload(page) {
  await row(page, LEG).locator('.cs-eye').click();
  await row(page, SEAT).locator('.cs-solo').click();
  await page.evaluate(async () => {
    const root = stage.root;
    new BroadcastChannel('events').postMessage({ type: 'message', data: JSON.stringify({ dir: 'scenes', file: 'stool.js' }) });
    while (stage.root === root) await new Promise((done) => setTimeout(done, 50));
  });
  await chosen(page, SEAT);
  assert.deepEqual(await drawn(page), [SEAT]);
  await page.keyboard.press('Escape');
  assert.deepEqual(await drawn(page), [SEAT, OTHER]);
  await page.locator('.cs-reset').click();
  assert.deepEqual(await drawn(page), [SEAT, LEG, OTHER]);
}

async function flatViews(page) {
  await page.locator('[data-view=front]').click();
  await zoomIs(page, 100);
  await page.mouse.click(260, 560);
  await page.waitForFunction(() => /^front view · x .* m$/.test(document.getElementById('picked').textContent));
  await select(page, SEAT);
  await page.keyboard.press('f');
  await zoomIs(page, 'more');
  assert.equal(await page.evaluate(() => stage.view), 'front', 'a frame keeps the flat view');
  await page.locator('[data-view=free]').click();
  await zoomIs(page, 100);
}

async function fitsNarrow(page) {
  await page.setViewportSize({ width: 340, height: 560 });
  await page.keyboard.press('0');
  await page.waitForFunction(() => Math.abs(stage.camera.aspect - document.getElementById('view').clientWidth / document.getElementById('view').clientHeight) < 0.01);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 340);
  for (const name of ['.cs-fit', '.cs-frame', '.cs-plus', '#stats']) {
    const { x, width } = await page.locator(name).boundingBox();
    assert.ok(x >= 0 && x + width <= 340, `${name} is in the window`);
  }
  await row(page, 'stool').locator('.cs-label').click();
  await chosen(page, 'stool');
  await page.setViewportSize({ width: 1100, height: 700 });
}

/** A page around the viewer that hears it as an app does. */
async function comments(page) {
  const { origin, searchParams } = new URL(page.url()), webgl = searchParams.has('webgl') ? '&webgl' : '', host = `${origin}/host`;
  await page.route(host, (route) => route.fulfill({ contentType: 'text/html', body: `<body style="margin:0"><script>
    window.heard = []; addEventListener('message', ({ data }) => heard.push(data));
    </script><iframe src="/?studio=light&parts=here${webgl}#stool" style="border:0;width:100vw;height:100vh"></iframe>` }));
  await page.goto(host);
  const heard = (type) => page.evaluate((type) => heard.filter((message) => message.type === type).at(-1), type);
  await page.waitForFunction(() => heard.some(({ type }) => type === 'ready'), null, { timeout: PATIENCE });
  const frame = page.frames().find((each) => each.url().includes('studio=light')), say = (message) => page.evaluate((message) => frames[0].postMessage({ annotations: 1, ...message }, '*'), message);
  const hear = (type) => page.waitForFunction((type) => heard.some((message) => message.type === type), type, { timeout: PATIENCE });
  const forget = () => page.evaluate(() => { heard.length = 0; });
  const isChosen = (id) => frame.waitForFunction((id) => (document.querySelector('.cs-chosen')?.dataset.id ?? null) === id, id);

  await forget();
  await page.mouse.click(...await middle(frame, LEG));
  await isChosen(LEG);
  await hear('click');
  assert.equal((await heard('click')).place, null, 'a selection opens no comment');

  await frame.locator('.cs-comment').click();
  const at = await middle(frame, SEAT);
  await forget();
  await page.mouse.click(...at);
  await hear('click');
  const { place } = await heard('click');
  assert.deepEqual([place.part, place.layer], [SEAT, SEAT]);
  await isChosen(LEG); // a comment leaves the selection
  await forget();
  await say({ type: 'follow', marks: [{ id: 'one', place }] });
  await hear('moved');
  const spot = (await heard('moved')).spots.one;
  assert.ok(Math.hypot(spot.x - at[0], spot.y - at[1]) < 1.5 && spot.front, 'the pin is where the click was');
  await say({ type: 'photo', place, call: 'photo' });
  await hear('answer');
  assert.ok((await heard('answer')).value.spot.front);

  await forget();
  await page.mouse.move(300, 500);
  await page.mouse.wheel(0, -300);
  await hear('moved');
  await say({ type: 'look', place });
  await page.waitForFunction(([x, y]) => { const spot = heard.findLast(({ type }) => type === 'moved')?.spots.one; return spot && Math.hypot(spot.x - x, spot.y - y) < 1.5; }, at);
  await page.unroute(host);
}
