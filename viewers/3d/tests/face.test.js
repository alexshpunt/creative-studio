// What the way from a picture to a face promises: the cage, the pictures of numbers, the paint.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engraved, graded, picture, projected, Quads } from 'llm-3d';
import { MARKS, MEAN, MIRROR, eyeball, face } from 'llm-3d/kit';
import { inside, Relief } from '../tools/relief.mjs';

const frame = { size: 0.064, left: -0.032, top: 0.064 };
const relief = (value, side = 64) => new Relief(side, frame).map((_, a, y) => value(a, y));
const spread = (made, truth) => Math.sqrt(made.data.reduce((sum, n, i) => sum + (n - truth.data[i]) ** 2, 0) / made.data.length);

test('a face is made of quads, keeps the landmarks as its first points and is open only at its oval', () => {
  const made = face();
  assert.ok(made.faces.every((quad) => new Set(quad).size === 4));
  assert.deepEqual(made.points.slice(0, 468), MEAN);
  assert.deepEqual(made.rims().map((rim) => rim.length), [MARKS.oval.length]);
  assert.deepEqual([...new Set(made.tags)].sort(), ['mouth', 'skin', 'socket']);
});

test('the mirror of a landmark is on the other side, and its mirror is the landmark', () => {
  MIRROR.forEach((other, i) => {
    assert.equal(MIRROR[other], i);
    assert.ok(Math.abs(MEAN[i][0] + MEAN[other][0]) < 0.002 && Math.abs(MEAN[i][1] - MEAN[other][1]) < 0.002, `${i} and ${other}`);
  });
});

test('an eyeball is closed and has its three tags', () => {
  const made = eyeball({ radius: 0.012 });
  assert.equal(made.rims().length, 0);
  assert.deepEqual([...new Set(made.tags)].sort(), ['iris', 'pupil', 'white']);
});

test('measured makes quads of the whole numbers in a file', () => {
  const made = Quads.measured({ points: [0, 0, 0, 100000, 0, 0, 100000, 50000, 0, 0, 50000, 0], faces: [0, 1, 2, 3], names: ['skin'], tags: [0] });
  assert.deepEqual(made.points[2], [1, 0.5, 0]);
  assert.deepEqual([made.faces, made.tags], [[[0, 1, 2, 3]], ['skin']]);
});

test('a relief is read between its pixels, also when its axis is turned', () => {
  assert.ok(Math.abs(relief((a, y) => a + 2 * y).at(0.0101, 0.0303) - 0.0707) < 1e-5);
  assert.ok(Math.abs(new Relief(64, { ...frame, left: 0.032, turn: -1 }).map((_, a) => a).at(0.0101, 0.03) - 0.0101) < 1e-5);
  assert.ok(Number.isNaN(relief(() => 1).at(1, 1)));
});

test('fill closes a hole smoothly and leaves what is known', () => {
  const holed = relief((a, y) => (Math.hypot(a, y - 0.032) < 0.01 ? NaN : a)), filled = holed.fill();
  holed.data.forEach((n, i) => { if (!Number.isNaN(n)) assert.equal(filled.data[i], n); });
  assert.ok(Math.abs(filled.at(0.004, 0.032) - 0.004) < 0.001);
});

test('detail takes small waves from the slopes and the large form from the numbers', () => {
  const wave = (2 * Math.PI) / 0.008, large = relief((a) => 0.3 * a), truth = relief((a) => 0.3 * a + 0.001 * Math.sin(a * wave));
  const made = large.detail((i) => [0.3 + 0.001 * wave * Math.cos(truth.place(i % 64, 0)[0] * wave), 0]);
  assert.ok(spread(made, truth) < 0.4 * spread(large, truth), `${spread(made, truth)} of ${spread(large, truth)}`);
});

test('inside knows a hollow of a polygon', () => {
  const hook = [[0, 0], [3, 0], [3, 3], [2, 3], [2, 1], [0, 1]];
  assert.deepEqual([[1, 0.5], [2.5, 2], [1, 2]].map(([x, y]) => inside(hook, x, y)), [true, true, false]);
});

test('paint from pictures is built without a browser, and names a wrong view', async () => {
  const front = await picture('nothing.webp'), box = { size: [1, 1, 1] };
  assert.ok(graded(projected({ front }, box), { bright: 1.2 }).isNode);
  assert.ok(engraved({ front }, box).isNode);
  assert.throws(() => projected({ face: front }, box), /no view "face"/);
});
