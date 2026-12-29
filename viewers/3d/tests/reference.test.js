import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Box3, Vector3 } from 'three/webgpu';
import { SIDES, faceOf, stepOf } from '../src/reference.js';

test('every flat view is a picture that is not mirrored', () => {
  for (const [name, { from, right, up }] of Object.entries(SIDES)) assert.deepEqual(new Vector3().crossVectors(right, up).toArray().map((n) => n + 0), from.toArray(), name);
});

test('a face takes the two sizes of the box that its view sees', () => {
  const box = new Box3(new Vector3(-1, 0, -0.2), new Vector3(1, 1.8, 0.3));
  const sizes = (side) => { const { width, height, depth } = faceOf(box, side); return [width, height, depth].map((n) => Number(n.toFixed(6))); };
  assert.deepEqual(sizes('front'), [2, 1.8, 0.5]);
  assert.deepEqual(sizes('left'), [0.5, 1.8, 2]);
  assert.deepEqual(sizes('bottom'), [2, 0.5, 1.8]);
});

test('the grid has a round step, and strong lines at round numbers', () => {
  for (const [length, step, jump] of [[1.88, 0.1, 0.5], [0.47, 0.05, 0.1], [30, 2, 10]]) {
    const found = stepOf(length);
    assert.ok(Math.abs(found.step - step) < 1e-9, `${length}: ${found.step}`);
    assert.ok(Math.abs(found.step * found.strong - jump) < 1e-9);
  }
});
