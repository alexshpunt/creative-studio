// What the library promises to scripts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Vector3 } from 'three/webgpu';
import { bend, box, circle, cut, cylinder, extrude, group, lathe, loft, paint, part, pbr, polygon, random, rect, sdf, sphere, torus, tube, union } from 'llm-3d';

const near = (actual, expected, off = 0.02) => assert.ok(Math.abs(actual - expected) <= Math.abs(expected) * off, `${actual} is not near ${expected}`);
const size = (solid) => { const { min, max } = solid.boundingBox(); return max.map((n, i) => n - min[i]); };

test('solids with a base stand on the floor', () => {
  for (const solid of [box([1, 2, 3]), box([1, 2, 3], { bevel: 0.1 }), cylinder(1, 2), cylinder(1, 2, { bevel: 0.1, top: 0.5 }), lathe([[1, 0], [1, 2]])]) {
    const { min, max } = solid.boundingBox();
    near(max[1], 2);
    assert.ok(Math.abs(min[1]) < 1e-6);
  }
});

test('a bevel keeps the outer size', () => {
  size(box([1, 2, 3], { bevel: 0.1 })).forEach((n, i) => near(n, i + 1, 0.001));
  size(extrude(rect(2, 1, { round: 0.2 }), 0.5, { bevel: 0.05 })).forEach((n, i) => near(n, [2, 1, 0.5][i], 0.005));
  assert.throws(() => box([1, 0.1, 1], { bevel: 0.1 }), /too large/);
});

test('volumes are right, so shapes are closed and not inside out', () => {
  near(extrude(rect(2, 1).subtract(circle(0.2)), 0.5, { bevel: 0.01 }).volume(), (2 - Math.PI * 0.04) * 0.5);
  near(tube([[0, 0, 0], [0, 1, 0], [0, 2, 0]], 0.1).volume(), Math.PI * 0.01 * 2, 0.05);
  near(tube(bend([[0, 0, 0], [0, 1, 0], [1, 1, 0]], 0.2), 0.05).volume(), Math.PI * 0.0025 * 1.9, 0.06);
  near(torus(1, 0.1).volume(), 2 * Math.PI * Math.PI * 0.01, 0.03);
  near(lathe([[1, 0], [1, 1]], { wall: 0.1 }).volume(), Math.PI * (1 - 0.81));
  near(sdf(([x, y, z]) => 1 - Math.hypot(x, y, z), { min: [-1.1, -1.1, -1.1], max: [1.1, 1.1, 1.1], detail: 0.1 }).volume(), (4 / 3) * Math.PI);
});

test('a loft works in both directions and as a ring', () => {
  const square = (y, s) => [[-s, y, -s], [s, y, -s], [s, y, s], [-s, y, s]];
  near(loft([square(0, 1), square(1, 1)]).volume(), 4);
  near(loft([square(1, 1), square(0, 1)]).volume(), 4);
  const ring = Array.from({ length: 24 }, (_, i) => { const a = (i / 24) * 2 * Math.PI; return [Math.cos(a), 0, Math.sin(a)]; });
  near(tube(ring, 0.1, { closed: true }).volume(), 2 * Math.PI * Math.PI * 0.01, 0.05);
});

test('cuts take volume away, unions join', () => {
  near(cut(box([1, 1, 1]), cylinder(0.2, 3).translate(0, -1, 0)).volume(), 1 - Math.PI * 0.04);
  near(union(box([1, 1, 1]), box([1, 1, 1]).translate(0.5, 0, 0)).volume(), 1.5);
});

test('a flat face next to a bevel keeps its normal, whatever a cut does to its triangles', () => {
  const { geometry } = part(cut(box([1, 1, 1], { bevel: 0.05 }), cylinder(0.1, 3).translate(0.2, -1, 0.1)), pbr({}));
  const { position, normal } = geometry.attributes, [p, n] = [new Vector3(), new Vector3()];
  let count = 0;
  for (let i = 0; i < position.count; i += 3) {
    const corners = [0, 1, 2].map((k) => p.fromBufferAttribute(position, i + k).y);
    if (corners.some((y) => y < 1 - 1e-5)) continue;
    for (let k = 0; k < 3; k++) assert.ok(n.fromBufferAttribute(normal, i + k).y > 0.99);
    count++;
  }
  assert.ok(count > 2);
});

test('paint goes through a cut', () => {
  const [red, raw] = [pbr({ color: '#f00' }), pbr({ color: '#ca8' })];
  const made = part(cut(paint(box([1, 1, 1]), red), paint(sphere(0.6).translate(0, 1, 0), raw)), red);
  assert.deepEqual(new Set(made.material), new Set([red, raw]));
  assert.equal(made.geometry.groups.length, 2);
});

test('random repeats, names and options are checked', () => {
  const [a, b] = [random(7), random(7)];
  assert.deepEqual([a(), a(2, 3)], [b(), b(2, 3)]);
  assert.throws(() => pbr({ shine: 1 }), /no option "shine"/);
  assert.throws(() => part(polygon([[0, 0], [1, 0], [1, 1]]).extrude(1).intersect(box([1, 1, 1]).translate(5, 0, 0)), pbr({}), { name: 'nothing' }), /nothing is empty/);
  assert.equal(group({ name: 'g', turn: [90, 0, 0] }).rotation.x, Math.PI / 2);
});
