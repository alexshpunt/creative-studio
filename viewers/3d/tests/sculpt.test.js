// Brushes, folds and lines on a surface of quads.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hoop, skin, solidOf } from 'llm-3d';

const RADIUS = 0.1;
const drum = skin([0, 0.1, 0.2, 0.3, 0.4].map((y) => hoop({ x: RADIUS, y, z: [-RADIUS, RADIUS], count: 32 })), { caps: 'both' }).smooth(2);
const reach = ([x, , z]) => Math.hypot(x, z);
const front = (quads) => Math.max(...quads.points.filter(([x, y]) => Math.abs(x) < 0.01 && Math.abs(y - 0.2) < 0.02).map(([, , z]) => z));

test('a brush pushes along the normal and leaves the rest alone', () => {
  const made = drum.sculpt([{ at: [0, 0.2, RADIUS], radius: 0.05, push: 0.01 }]);
  assert.ok(Math.abs(front(made) - front(drum) - 0.01) < 0.001);
  assert.ok(made.points.every((p, i) => p[2] > 0 || p === drum.points[i]));
});

test('a mirrored brush does the same on both sides', () => {
  const made = drum.sculpt([{ at: [RADIUS, 0.2, 0], radius: 0.05, push: [0.01, 0, 0], mirror: true }]), across = made.points.map(([x]) => x);
  assert.ok(Math.abs(Math.max(...across) + Math.min(...across)) < 1e-9);
});

test('a line lies on the surface, also from rough points far away', () => {
  for (const p of drum.trace([[-0.2, 0.15, 0.3], [0.2, 0.25, 0.3]])) assert.ok(Math.abs(reach(p) - RADIUS) < 0.003, String(reach(p)));
});

test('a fold makes a ridge, a negative one a dent, and the surface stays closed', () => {
  const path = [[-0.08, 0.2, 0.07], [0, 0.2, 0.11], [0.08, 0.2, 0.07]];
  const ridge = drum.fold([{ path, width: 0.02, height: 0.005 }]), dent = drum.fold([{ path, width: 0.02, height: -0.005 }]);
  assert.ok(front(ridge) > front(drum) + 0.003);
  assert.ok(solidOf(dent).volume() < solidOf(ridge).volume());
});
