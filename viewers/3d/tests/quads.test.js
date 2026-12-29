// What quads promise to scripts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { part, plastic, ring, skin, solidOf, track } from 'llm-3d';

const near = (actual, expected, off = 0.02) => assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * off, `${actual} is not near ${expected}`);
const tube = (axis = 'y', square = 2, count = 16) => {
  const k = 'xyz'.indexOf(axis);
  return skin([0, 1, 2].map((n) => ring({ axis, square, count, size: [1, 1, 1], at: [0, 0, 0].with(k, n) })), { caps: 'both' });
};
const allQuads = (quads) => assert.ok(quads.faces.every((face) => new Set(face).size === 4));

test('a skin around each axis is closed, of quads, and faces outwards', () => {
  for (const axis of ['x', 'y', 'z']) for (const count of [8, 12, 20]) {
    const body = tube(axis, 2, count);
    allQuads(body);
    assert.equal(body.rims().length, 0);
    assert.ok(solidOf(body).volume() > 1.3);
  }
});

test('smooth keeps quads, stays closed, and a crease keeps the edge', () => {
  const box = tube('y', 40, 4 * 4), soft = box.smooth(2), hard = box.crease((a, b) => a[1] === b[1] && (a[1] === 0 || a[1] === 2), 99).smooth(2);
  for (const body of [soft, hard]) { allQuads(body); assert.equal(body.rims().length, 0); }
  assert.equal(soft.faces.length, box.faces.length * 16);
  assert.ok(solidOf(hard).volume() > solidOf(soft).volume());
  assert.equal(hard.main.size, box.edges().size * 4);
});

test('push pulls out a closed piece with its own tag', () => {
  const body = tube().push(({ normal }) => normal[1] > 0.9, [{ scale: 0.5 }, { out: 1 }], { tag: 'neck' });
  allQuads(body);
  near(solidOf(body).boundingBox().max[1], 3);
  assert.ok(body.tags.includes('neck'));
});

test('pull goes along a bent path with round rings of the wanted size', () => {
  const body = tube().pull(({ normal }) => normal[1] > 0.9, [{ at: [0, 3, 0], wide: 0.4, deep: 0.4 }, { at: [0.5, 4, 0], wide: 0.4, deep: 0.4 }, { at: [1.5, 4.5, 0], wide: 0.4, deep: 0.4 }], { up: [0, 0, 1], tag: 'finger' });
  allQuads(body);
  assert.equal(body.rims().length, 0);
  assert.ok(solidOf(body).volume() > solidOf(tube()).volume() + 0.15);
  const end = body.points.filter((p) => Math.hypot(p[0] - 1.5, p[1] - 4.5, p[2]) < 0.21);
  assert.ok(end.length > 8 && Math.max(...end.map((p) => p[2])) > 0.19);
});

test('a hole takes a bridge to another tube', () => {
  const wall = skin([0, 1, 2, 3, 4].map((y) => ring({ at: [0, y, 0], size: [2, 0, 2], count: 16 })), { caps: 'both', tag: (row, column) => (row > 0 && row < 3 && [2, 3, 4, 5].includes(column) ? 'hole' : 'wall') }).drop('hole');
  assert.deepEqual(wall.rims().map((rim) => rim.length), [12]);
  const arm = skin([2, 3].map((x) => ring({ axis: 'x', at: [x, 2, 0], size: [0, 1, 1], count: 12 })), { caps: 'end' });
  const body = wall.join(arm).bridge([1, 2, 0], [2, 2, 0], { rings: 1 });
  allQuads(body);
  assert.ok(solidOf(body).volume() > 12);
});

test('a fork gives two rims, and mirrored halves are closed', () => {
  const hips = skin([ring({ at: [0, 1, 0], size: [1, 0, 0.6], count: 24 }), ring({ at: [0, 2, 0], size: [1, 0, 0.6], count: 24 })], { caps: 'end' });
  const legs = hips.fork([0, 1, 0], [0, 1, 0.3], [0, 1, -0.3], ([x, , z], k) => [x, 0, z]);
  assert.deepEqual(legs.rims().map((rim) => rim.length), [16, 16]);
  assert.ok(solidOf(legs.fill()).volume() > 0);
  assert.ok(solidOf(tube().reflect()).volume() > 0);
});

test('a track goes through its rows and does not swing', () => {
  const at = track([[0, 1], [1, 2], [2, 2], [3, 0]]);
  near(at(1)[0], 2);
  near(at(1.5)[0], 2, 0.001);
  assert.ok(at(9)[0] === 0);
});

test('a part has a run of indices for each tag', () => {
  const body = tube().tag(({ normal }) => normal[1] > 0.9, 'lid'), made = part(body, { skin: plastic(), lid: plastic() }, { name: 'can' });
  assert.equal(made.geometry.groups.length, 2);
  assert.throws(() => part(body, { skin: plastic() }, { name: 'can' }), /lid/);
});
