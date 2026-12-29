import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Quads, ring, skin } from 'llm-3d';
import { calmed, counted, distance, Scan, wrapped } from '../tools/scan.mjs';

/** A ball as a dense scan: [radius] metres, looking outwards, or inwards. */
function ball(radius, inwards = false) {
  const points = [], faces = [], rows = 60, columns = 120;
  for (let r = 0; r <= rows; r++) for (let c = 0; c < columns; c++) { const [a, b] = [(Math.PI * r) / rows, (2 * Math.PI * c) / columns]; points.push(radius * Math.sin(a) * Math.sin(b), radius * Math.cos(a), radius * Math.sin(a) * Math.cos(b)); }
  for (let r = 0; r < rows; r++) for (let c = 0; c < columns; c++) {
    const [p, q, s, t] = [r * columns + c, r * columns + ((c + 1) % columns), (r + 1) * columns + ((c + 1) % columns), (r + 1) * columns + c];
    faces.push(...(inwards ? [p, q, s, p, s, t] : [p, s, q, p, t, s]));
  }
  return { points, faces };
}
const box = () => skin([-0.07, 0, 0.07].map((y) => ring({ at: [0, y, 0], size: [0.15, 0, 0.15], square: 4, count: 16 })), { caps: 'both' });

test('a cage lies on the scan and keeps its faces', () => {
  const { points, faces } = ball(0.1), scan = new Scan(points, faces), cage = box(), made = wrapped(cage, scan, { reach: [0.06, 0.03, 0.01] });
  const { median, most, missed } = distance(made.smooth(1), scan);
  assert.deepEqual(made.faces, cage.faces);
  assert.ok(median < 0.0005 && most < 0.002 && missed === 0, JSON.stringify({ median, most, missed }));
});

test('a surface that looks the other way is not taken', () => {
  const { points, faces } = ball(0.1, true);
  assert.equal(distance(box(), new Scan(points, faces), 0.1).missed, 1);
});

test('a point that is not free stays', () => {
  const { points, faces } = ball(0.1), cage = box(), made = wrapped(cage, new Scan(points, faces), { free: ([, y]) => (y > 0 ? 0 : 1) });
  cage.points.forEach((p, i) => { if (p[1] > 0) assert.deepEqual(made.points[i], p); });
});

test('a slice finds the middle and the size of a limb from a place beside it', () => {
  const { points, faces } = ball(0.1), { at, wide, deep } = new Scan(points, faces).slice([0.02, 0.01, 0.05], [0, 0, 1], { radius: 0.13, thick: 0.004 });
  assert.ok(Math.hypot(at[0], at[1]) < 0.002 && at[2] === 0.05, String(at));
  for (const size of [wide, deep]) assert.ok(Math.abs(size - 2 * Math.sqrt(0.1 ** 2 - 0.05 ** 2)) < 0.006, String(size));
});

test('calmed takes back a spike and hardly moves the other points', () => {
  const cage = box().smooth(2), spike = cage.points.findIndex((p) => p[1] === 0), points = cage.points.map((p, i) => (i === spike ? p.map((n) => n * 2) : p));
  const made = calmed(new Quads(points, cage.faces, cage.tags));
  assert.ok(Math.hypot(...made.points[spike].map((n, k) => n - cage.points[spike][k])) < 0.01);
  cage.points.forEach((p, i) => { if (i !== spike) assert.ok(Math.hypot(...made.points[i].map((n, k) => n - p[k])) < 0.0015); }); // of a ball 140 mm wide
  assert.deepEqual(calmed(new Quads(points, cage.faces, cage.tags), { loose: points.map(() => 0) }).points, points);
});

test('counted asks the rule with the place, the direction and the tag', () => {
  const cage = box(), up = counted(cage, ([, y], normal, tag) => (y > 0.06 && normal[1] > 0.3 && tag === cage.tags[0] ? 1 : 0));
  assert.equal(up.length, cage.points.length);
  cage.points.forEach((p, i) => { if (p[1] < 0.06) assert.equal(up[i], 0); });
  assert.ok(up.includes(1));
});

test('a saved surface comes back with its hard edges', () => {
  const one = box().crease(() => true, 2), other = Quads.measured(JSON.parse(JSON.stringify(one.numbers())));
  assert.deepEqual([other.faces, other.tags, [...other.sharp]], [one.faces, one.tags, [...one.sharp]]);
});
