// What a surface laid flat promises to the pictures on it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { part, plastic, Quads, ring, skin, unwrap } from 'llm-3d';

const bottle = () => skin([0, 0.05, 0.1, 0.2, 0.25].map((y, k) => ring({ at: [0, y, 0], size: [[0.1, 0.12, 0.12, 0.05, 0.04][k], 0, [0.1, 0.12, 0.12, 0.05, 0.04][k]], count: 16 })), { caps: 'both' });
const area = (p) => p.reduce((sum, [x, y], k) => { const [a, b] = p[(k + 1) % p.length]; return sum + (x * b - a * y) / 2; }, 0);

test('each face has its own place in the picture, not turned over, and none lies on another', () => {
  const { uv, faces } = unwrap(bottle()), size = 400, taken = new Uint8Array(size * size);
  assert.equal(uv.length, faces.length);
  assert.ok(uv.flat(2).every((n) => n > 0 && n < 1));
  assert.ok(uv.every((face) => area(face) > 0));
  let twice = 0, once = 0;
  for (const face of uv) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const at = [(x + 0.5) / size, (y + 0.5) / size];
      if (face.every((a, k) => { const b = face[(k + 1) % 4]; return (b[0] - a[0]) * (at[1] - a[1]) - (b[1] - a[1]) * (at[0] - a[0]) > 0; })) { if (taken[y * size + x]++) twice++; else once++; }
    }
  }
  assert.ok(once > size * size * 0.4, `${once / size / size} of the picture is used`);
  assert.ok(twice < once * 0.001, `${twice} pixels are used twice`);
});

/** How often two faces share a pixel, as a share of the used ones. */
function shared(uv, size = 300) {
  const taken = new Uint8Array(size * size);
  for (const face of uv) {
    const [low, high] = [Math.min, Math.max].map((pick) => [0, 1].map((k) => Math.floor(pick(...face.map((p) => p[k])) * size)));
    for (let y = low[1]; y <= high[1]; y++) for (let x = low[0]; x <= high[0]; x++) {
      const at = [(x + 0.5) / size, (y + 0.5) / size];
      if (face.every((a, k) => { const b = face[(k + 1) % 4]; return (b[0] - a[0]) * (at[1] - a[1]) - (b[1] - a[1]) * (at[0] - a[0]) > 0; })) taken[y * size + x]++;
    }
  }
  return taken.filter((n) => n > 1).length / taken.filter((n) => n).length;
}

test('one wide chart does not lie on itself: neither a closed ball, nor a long snail, nor a sheet with a hole that wants to turn inside out', () => {
  const ball = skin([10, 45, 90, 135, 170].map((angle) => { const [r, y] = [Math.sin((angle * Math.PI) / 180), -Math.cos((angle * Math.PI) / 180)]; return ring({ at: [0, y, 0], size: [2 * r, 0, 2 * r], count: 12 }); }), { caps: 'both' });
  const turn = (k, r) => [r * Math.cos(k / 4), k * 0.02, r * Math.sin(k / 4)], count = 60, strip = Array.from({ length: count }, (_, k) => k); // a stair that winds more than twice
  const snail = new Quads(strip.flatMap((k) => [turn(k, 1), turn(k, 2)]), strip.slice(1).map((k) => [2 * k - 2, 2 * k - 1, 2 * k + 1, 2 * k]), strip.slice(1).map(() => 'skin'));
  const pit = skin([[1, 0], [0.5, 0], [0.45, -0.1], [0.7, -0.2]].map(([r, y]) => ring({ at: [0, y, 0], size: [2 * r, 0, 2 * r], count: 16 })), { tag: 'skin' }); // the hole widens under the sheet
  for (const [name, quads] of Object.entries({ ball, snail, pit })) {
    const { uv } = unwrap(quads, { cone: 180 });
    assert.ok(uv.every((face) => area(face) > 0), name);
    assert.ok(shared(uv) < 0.002, `${name}: ${shared(uv)}`);
  }
});

test('the flat places go along with smooth, reflect, join and a file', () => {
  const one = unwrap(bottle()), all = one.join(one.reflect()).smooth(1);
  assert.equal(all.uv.length, all.faces.length);
  assert.ok(Math.abs(all.uv.slice(0, 4).reduce((sum, face) => sum + area(face), 0) - area(one.uv[0])) < 1e-9);
  const saved = Quads.measured(JSON.parse(JSON.stringify(one.numbers())));
  assert.ok(saved.uv.flat(2).every((n, i) => Math.abs(n - one.uv.flat(2)[i]) < 1e-5));
});

test('a part takes the places, and a point is there twice only at the rim of a chart', () => {
  const quads = unwrap(bottle()).smooth(1), { geometry } = part(quads, plastic(), { name: 'bottle' }), count = geometry.getAttribute('uv').count;
  assert.equal(count, geometry.getAttribute('position').count);
  assert.ok(count > quads.points.length && count < quads.points.length * 1.5);
});
