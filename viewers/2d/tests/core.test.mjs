import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createBrush, STROKE_NUMBERS } from '../core/brush.js';
import { BLENDS } from '../core/blend.js';
import { mix, mixPigment, rgb, shift } from '../core/color.js';
import { boundsOf, layerAt, strengthAt } from '../core/pick.js';
import { heightAt, subdivide } from '../core/path.js';
import { describe } from '../core/picture.js';
import { random, scatter } from '../core/random.js';

const scene = (paint, name = 'a') => ({ size: [100, 100], layers: [{ name, paint }] });
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.005);

test('the same seed gives the same chance, another seed another one', () => {
  const draw = (seed) => { const rng = random(seed); return [rng(), rng(), rng()]; };
  assert.deepEqual(draw('sky'), draw('sky'));
  assert.notDeepEqual(draw('sky'), draw('sea'));
});

test('scattered points keep their distance and fill the box', () => {
  const points = scatter(random(1), [0, 0, 200, 100], 10);
  for (const [i, a] of points.entries()) for (const b of points.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) >= 10);
  assert.ok(points.length > 120, `${points.length} points`);
});

test('mixing begins and ends at the given colours', () => {
  assert.ok(near(mix('#1f3f66', '#f4b27c', 0), rgb('#1f3f66')));
  assert.ok(near(mix('#1f3f66', '#f4b27c', 1), rgb('#f4b27c')));
  assert.ok(near(shift('#806040', {}), rgb('#806040')));
  assert.ok(near(mixPigment('#1f4fc8', '#f6d21f', 0), rgb('#1f4fc8')));
  const [r, g, b] = mixPigment('#1f4fc8', '#f6d21f', 0.6);
  assert.ok(g > r && g > b, 'blue and yellow paint give green');
});

test('the skill names every tool of the kit and every blend mode', async () => {
  const text = await readFile(new URL('../../../skills/paint-2d/SKILL.md', import.meta.url), 'utf8'), kit = await readFile(new URL('../kit/index.js', import.meta.url), 'utf8');
  const names = [...kit.matchAll(/export \{ (.+?) \}/g)].flatMap(([, list]) => list.split(', '));
  assert.ok(names.length > 10);
  for (const name of [...names, ...BLENDS]) assert.match(text, new RegExp(`\\b${name}\\b`), `"${name}" is not in the skill`);
});

test('a line gives its height, also outside of its ends', () => {
  const line = [[0, 10], [10, 20]];
  assert.deepEqual([-5, 0, 5, 10, 15].map((x) => heightAt(line, x)), [10, 10, 15, 20, 20]);
  assert.equal(subdivide([[0, 0], [10, 0]], 5).length, 3);
});

test('strokes reach the graphics card with their points, places and colours', () => {
  const brush = createBrush(random(1));
  brush([[0, 0], [10, 0], [20, 0], [30, 0], [40, 0]], { width: 4, color: '#ff0000', pressure: 'even' });
  brush([[5, 5], [5, 5]], { width: 4, color: '#ff0000' }); // a dot paints nothing
  brush([[0, 9], [10, 9]], { width: 6, color: '#0000ff', pressure: 'even' });
  const { points, strokes, segments, count } = brush.data(), whole = new Uint32Array(strokes.buffer);
  assert.deepEqual([...points.slice(4, 8)], [10, 0, 0.25, 1]);
  assert.equal(count, segments.length / 2);
  assert.deepEqual([...whole.slice(13, 15)], [0, 4]);
  assert.deepEqual([strokes[STROKE_NUMBERS + 2], strokes[STROKE_NUMBERS + 8], strokes[STROKE_NUMBERS + 9], whole[STROKE_NUMBERS + 13]], [1, 10, 6, 5]);
});

test('a point finds the layer that the user sees there', () => {
  const layer = (name, strength, uses = []) => ({ layer: { name, uses }, strength });
  assert.equal(layerAt([layer('finish', 255, ['below']), layer('haze', 60), layer('hut', 255), layer('sky', 255)]).name, 'hut');
  assert.equal(layerAt([layer('mist', 40), layer('haze', 60), layer('hut', 0)]).name, 'haze', 'without a clear layer the strongest one');
  assert.equal(layerAt([layer('finish', 255, ['below']), layer('hut', 0)]).name, 'finish');
  assert.equal(layerAt([layer('hut', 0)]), null);
});

test('a layer has no part where its colour changes nothing', () => {
  const black = [0, 0, 0, 255], white = [255, 255, 255, 255], clear = [0, 0, 0, 0];
  assert.deepEqual(['normal', 'screen', 'multiply'].map((blend) => strengthAt(blend, black)), [255, 0, 255]);
  assert.deepEqual(['normal', 'screen', 'multiply'].map((blend) => strengthAt(blend, white)), [255, 255, 0]);
  assert.deepEqual(boundsOf('normal', [clear, clear, clear, clear, white, white].flat(), 3, 2), [1, 1, 2, 1]);
  assert.deepEqual(boundsOf('screen', [black, black, white, black].flat(), 2, 2), [0, 1, 1, 1]);
  assert.equal(boundsOf('normal', clear, 1, 1), null);
});

test('a mistake in a layer is named when the script runs', () => {
  const empty = () => {};
  assert.throws(() => describe(scene((art) => { art.draw('a', empty); art.draw('a', empty); })), /Two layers have the name "a"/);
  assert.throws(() => describe(scene((art) => art.draw('a', empty, { uses: ['b'] }))), /uses "b", which is not under it/);
  assert.throws(() => describe(scene((art) => art.draw('a', empty, { opacty: 1 }))), /unknown option "opacty"/);
  assert.throws(() => describe(scene((art) => art.draw('a', empty, { blend: 'glow' }))), /blend "glow" is not one of/);
  assert.throws(() => describe(scene((art) => art.shader('a', { code: 'fn main() {}' }))), /fn paint\(p: vec2f\)/);
  assert.throws(() => describe(scene((art) => art.repaint('a', 'b'))), /uses "b", which is not under it/);
  assert.throws(() => describe(scene((art) => art.draw('a', empty), 'sky')), /sky.js makes no layer "sky"/);
  assert.throws(() => describe(scene(undefined)), /a.js has to export default/);
});
