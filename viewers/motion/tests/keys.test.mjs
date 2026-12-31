import assert from 'node:assert/strict';
import test from 'node:test';
import { keyframes } from '../core/index.js';

test('keyframes hold the ends, interpolate each interval and allow a seek back', () => {
  const value = keyframes([[1, 0], [3, 10], [4, 6]]);
  assert.deepEqual([0, 2, 3, 3.5, 5, 2].map(value), [0, 5, 10, 8, 6, 5]);
  assert.equal(keyframes([[0, 4]])(2), 4);
});

test('reject ambiguous times and missing or non-numeric values', () => {
  for (const keys of [[], [[0, 2], [0, 4]], [[2, 4], [1, 3]], [[0, NaN]], [[1]]]) {
    assert.throws(() => keyframes(keys), /keyframes/);
  }
});
