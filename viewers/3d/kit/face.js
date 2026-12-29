// The quads of a face, with loops around the eyes, the nose and the mouth. The 468 points are those of the face landmarks of MediaPipe (canonical_face_model.obj,
// Apache License 2.0), so the places that a landmark finder reads from a picture are the points of this cage. Pairs of its triangles are joined to quads.
import { Quads } from 'llm-3d';
import mesh from './face.json' with { type: 'json' };

/** Points of the face by their number. The left side of the person is +x. */
export const MARKS = {
  rightEye: [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], leftEye: [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249],
  mouth: [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95],
  oval: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109],
  rightIris: 468, leftIris: 473, chin: 152, noseTip: 1,
};
/** The number of the same point on the other side of the face. */
export const MIRROR = mesh.mirror;
/** A mean face in metres, its middle at the origin. */
export const MEAN = mesh.points.map((p) => p.map((n) => n / 10000));

const add = (a, b, by = 1) => a.map((n, k) => n + b[k] * by), dot = (a, b) => a.reduce((sum, n, k) => sum + n * b[k], 0), unit = (a) => { const long = Math.hypot(...a) || 1; return a.map((n) => n / long); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const middle = (points) => points.reduce((sum, p) => sum.map((n, k) => n + p[k] / points.length), [0, 0, 0]);

/** A face, open at its oval. `points` are the 468 places of the landmarks in metres. Behind the rims of the eyes lie sockets (tag `socket`), around the `eyes`:
 * { left: [x, y, z], right, radius } of the eyeballs; behind the lips a flat pocket (`mouth`). */
export function face({ points = MEAN, eyes = null } = {}) {
  let shape = new Quads(points, mesh.faces, mesh.faces.map(() => 'skin'));
  for (const side of ['left', 'right']) {
    const rim = MARKS[`${side}Eye`].map((i) => points[i]), center = middle(rim), ball = eyes?.[side] ?? [center[0], center[1], center[2] - 0.012], radius = eyes?.radius ?? 0.0125;
    const front = (x, y) => ball[2] + Math.sqrt(Math.max(0, radius ** 2 - (x - ball[0]) ** 2 - (y - ball[1]) ** 2)); // of the eyeball
    const back = (deep, scale) => ([x, y, z]) => { const to = [center[0] + (x - center[0]) * scale, center[1] + (y - center[1]) * scale]; return [...to, Math.min(z, front(...to)) - deep]; };
    shape = shape.grow(center, [back(0.0008, 0.97), back(0.003, 0.92)], { tag: 'socket' });
    shape = shape.fill(middle(shape.rims().reduce((best, loop) => (loop.length === rim.length && Math.abs(shape.points[loop[0]][0] - center[0]) < 0.02 ? loop : best), []).map((i) => shape.points[i])), { tag: 'socket' });
  }
  const line = middle(MARKS.mouth.map((i) => points[i])), inwards = (deep) => ([x, y, z]) => [line[0] + (x - line[0]) * 0.97, y, z - deep];
  shape = shape.grow(line, [inwards(0.002), inwards(0.004)], { tag: 'mouth' });
  return shape.fill([line[0], line[1], line[2] - 0.006], { tag: 'mouth' });
}

/** A whole head: the face of `points` and `eyes`, and `rings` from its oval over the `skull`, a rough closed surface without a neck, to the back of the head.
 * The rings lie where rays from `center`, a place in the middle of the head, leave the skull; `back` is the way to the last one. `neck` is a list of hoops from
 * the jaw down, { x: half width, z: [back, front], y: [behind, in front] }: loops around the neck, open at the last one. */
export function head({ points, eyes, skull, center, back = [0, -0.1, -1], rings = 6, neck = null }) {
  const { index } = skull.triangles(), pole = unit(back);
  const hit = (way) => {
    let best = 0;
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => skull.points[index[t + k]]), [e, f] = [add(b, a, -1), add(c, a, -1)], h = cross(way, f), det = dot(e, h);
      if (Math.abs(det) < 1e-12) continue;
      const s = add(center, a, -1), u = dot(s, h) / det, q = cross(s, e), v = dot(way, q) / det;
      if (u >= 0 && v >= 0 && u + v <= 1) best = Math.max(best, dot(f, q) / det);
    }
    return add(center, way, best);
  };
  const steps = Array.from({ length: rings }, (_, r) => (p) => {
    const from = unit(add(p, center, -1)), angle = Math.acos(dot(from, pole)), t = 1 / (rings + 1 - r); // from the ring before
    return hit(unit(add(from.map((n) => n * Math.sin((1 - t) * angle)), pole, Math.sin(t * angle))));
  });
  const whole = face({ points, eyes }).grow(center, steps, { tag: 'skin' }).fill(null, { tag: 'skin' });
  if (!neck) return whole;
  const [{ x: wide, z: [rear, fore], y }] = neck, root = [0, (y[0] + y[1]) / 2, (rear + fore) / 2];
  const below = ({ center: [x, h, z], normal, tag }) => tag === 'skin' && h < center[1] && normal[1] < -0.45 && (x / wide) ** 2 + ((z - root[2]) / ((fore - rear) / 2)) ** 2 < 1.1;
  return whole.drop(below).grow(root, neck.map(({ x, z: [behind, front], y: [low, high] }) => (p) => {
    const angle = Math.atan2(p[0] / wide, (p[2] - root[2]) / ((fore - rear) / 2)), t = (Math.cos(angle) + 1) / 2;
    return [Math.sin(angle) * x, low + (high - low) * t, behind + (front - behind) * t];
  }), { tag: 'skin' });
}
