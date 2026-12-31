// The tracks of a sound as layers. `check(page, project)` needs a page that is open at the sample "bell" of viewers/sound/tests/project.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The frequency of each track of the sample, in hertz. */
const TRACKS = { strike: 1760, tone: 880 };
const SECONDS = 3;
const CLEAR = 30; // dB between a track that plays and one that is silent

/** Runs in the page before the viewer: all that goes to the speakers also goes through one meter. */
function meter() {
  const connect = AudioNode.prototype.connect, meters = new Map();
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      if (!meters.has(to)) meters.set(to, new AnalyserNode(to.context, { fftSize: 4096, smoothingTimeConstant: 0 }));
      connect.call(this, meters.get(to));
    }
    return connect.call(this, to, ...rest);
  };
  /** The loudest level at each frequency in the next `seconds`. */
  window.heard = async (frequencies, seconds) => {
    const [analyser] = meters.values(), bins = new Float32Array(analyser.frequencyBinCount), most = frequencies.map(() => -200);
    for (const end = performance.now() + seconds * 1000; performance.now() < end; await new Promise((next) => setTimeout(next, 10))) {
      analyser.getFloatFrequencyData(bins);
      frequencies.forEach((hertz, i) => { most[i] = Math.max(most[i], bins[Math.round((hertz * analyser.fftSize) / analyser.context.sampleRate)]); });
    }
    return most;
  };
}

export async function check(page, project) {
  const row = (id) => page.locator(`.cs-row[data-id="${id}"]`), lane = (id) => page.locator(`.lane.track[data-track="${id}"]`);
  const reload = async () => { await page.reload(); await page.waitForFunction(() => window.ready === 'bell'); };
  const layers = () => page.locator('.cs-row[data-id]').evaluateAll((rows) => rows.map((r) => r.dataset.id));
  const time = async () => parseFloat(await page.locator('#clock').innerText());
  const isMarked = async (id) => (await lane(id).getAttribute('data-chosen')) !== null;
  const isSilent = async (id) => (await lane(id).getAttribute('data-silent')) !== null;
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.05, `${what}: ${a} is not ${b}`);
  const partWidth = async () => (await page.locator('#part').boundingBox()).width;

  await page.addInitScript(meter);
  await reload();
  assert.deepEqual(await layers(), Object.keys(TRACKS), 'each track is one layer, and nothing else is');

  // What the user hears. The sound loops, so each measurement takes a little longer than one round.
  const listen = async () => {
    await page.waitForTimeout(100); // the fade after a change, and the last window of the meter
    const levels = await page.evaluate(([hertz, seconds]) => window.heard(hertz, seconds), [Object.values(TRACKS), SECONDS + 0.3]);
    return Object.fromEntries(Object.keys(TRACKS).map((id, i) => [id, levels[i]]));
  };
  await page.keyboard.press('KeyL');
  await page.keyboard.press('Space');
  const all = await listen();
  const expectHeard = async (wanted, when) => {
    const now = await listen();
    for (const id of Object.keys(TRACKS)) {
      const lost = all[id] - now[id];
      assert.ok(wanted.includes(id) ? lost < 6 : lost > CLEAR, `${when}: ${id} is ${lost.toFixed(1)} dB under its level in the mix`);
      assert.equal(await isSilent(id), !wanted.includes(id), `${when}: the lane of ${id}`);
    }
  };
  await row('tone').locator('.cs-eye').click();
  await expectHeard(['strike'], 'tone is muted');
  await row('tone').locator('.cs-solo').click();
  await expectHeard(['tone'], 'tone is in solo');
  await row('tone').locator('.cs-solo').click();
  await expectHeard(['strike'], 'the end of the solo brings the mute back');
  await row('tone').locator('.cs-eye').click();
  await expectHeard(['strike', 'tone'], 'nothing is muted');
  await page.keyboard.press('Space');

  // Time: the lane of a layer has the same time as the lanes of the waves.
  const timeline = await row('strike').locator('.cs-lane').boundingBox();
  await page.mouse.click(timeline.x + timeline.width / 2, timeline.y + timeline.height / 2);
  near(await time(), SECONDS / 2, 'a press in the middle of the timeline');
  const wave = await lane('tone').locator('.draw').boundingBox();
  await page.mouse.click(wave.x + wave.width / 4, wave.y + wave.height / 2);
  near(await time(), SECONDS / 4, 'a press on a wave');

  // Selection in both directions. V acts on the layer that the panel has selected.
  assert.deepEqual([await isMarked('strike'), await isMarked('tone')], [false, true], 'a press on a wave selects its track');
  await page.keyboard.press('KeyV');
  assert.deepEqual([await isSilent('strike'), await isSilent('tone')], [false, true], 'V mutes the selected track');
  await page.keyboard.press('KeyV');
  await row('strike').locator('.cs-label').click();
  assert.deepEqual([await isMarked('strike'), await isMarked('tone')], [true, false], 'a press on a layer marks its lane');

  // The selected part, the zoom, and Esc, which takes back one thing at a time.
  const mix = await page.locator('.lane.mix .draw').boundingBox(), y = mix.y + mix.height / 2;
  await page.mouse.move(mix.x + mix.width * 0.4, y);
  await page.mouse.down();
  await page.mouse.move(mix.x + mix.width * 0.6, y, { steps: 5 });
  await page.mouse.up();
  const width = await partWidth();
  assert.ok(Math.abs(width - mix.width * 0.2) < 3, `the selected part is ${width} px wide`);
  await page.keyboard.press('+');
  assert.ok(await partWidth() > width * 1.1, '+ zooms in');
  await page.keyboard.press('0');
  assert.ok(Math.abs(await partWidth() - width) < 1, '0 shows the whole sound');
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#part').isHidden() && await isMarked('strike'), 'the first Esc clears only the part');
  await page.keyboard.press('Escape');
  assert.equal(await isMarked('strike'), false, 'the second Esc clears the track');

  // A sound with one track has one layer, and its mute leaves nothing.
  await writeFile(join(project, 'sounds/tone.js'), `
    import bell from './effects/bell.js';
    export default { length: 3, tracks: { tone: { play: bell.tracks.tone.play } } };
  `);
  await page.waitForFunction(() => window.ready === 'tone');
  assert.deepEqual(await layers(), ['tone']);
  assert.equal(await row('tone').locator('.cs-toggle').count(), 0, 'no invented notes');
  await row('tone').locator('.cs-eye').click();
  await page.keyboard.press('Space');
  const [level] = await page.evaluate((hertz) => window.heard([hertz], 1), TRACKS.tone);
  assert.ok(all.tone - level > CLEAR, `the only track is muted, but it plays at ${level.toFixed(1)} dB`);
  await page.locator('nav button', { hasText: 'bell' }).click();
  await page.waitForFunction(() => window.ready === 'bell');

  // The panel, the transport and the waves have room in a narrow window.
  const before = page.viewportSize();
  await page.setViewportSize({ width: 340, height: 640 });
  await reload();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'nothing scrolls sideways');
  for (const part of ['#lanes', '#play', '#layers']) await page.locator(part).scrollIntoViewIfNeeded();
  assert.ok((await page.locator('#lanes').boundingBox()).height > 100, 'the waves have room');
  if (before) await page.setViewportSize(before);
  await reload();
}
