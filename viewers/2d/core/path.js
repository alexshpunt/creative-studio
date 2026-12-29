// Lines and shapes as lists of points [x, y].
import { SplineCurve, Vector2 } from 'three';

/** A smooth line through a few points, as evenly spaced points `step` apart. */
export function spline(points, step = 8) {
  const curve = new SplineCurve(points.map(([x, y]) => new Vector2(x, y)));
  return curve.getSpacedPoints(Math.max(2, Math.ceil(curve.getLength() / step))).map(({ x, y }) => [x, y]);
}

/** Moves every point by noise: `amount` is how far, `size` the length of a wave. Straight lines get the unrest of a hand or of rock. */
export function wobble(points, noise, amount, size) {
  return points.map(([x, y]) => [x + noise(x / size, y / size) * amount, y + noise(x / size + 91.7, y / size - 37.3) * amount]);
}

/** Points along straight edges, so that `wobble` has something to move. */
export function subdivide(points, step, closed = false) {
  const out = [], ends = closed ? [...points, points[0]] : points;
  for (let i = 0; i < ends.length - 1; i++) {
    const [ax, ay] = ends[i], [bx, by] = ends[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  if (!closed) out.push(ends.at(-1));
  return out;
}

/**
 * A smooth line exactly through the points, for contours that are read off a drawing. A point with a third number, [x, y, 1], is a corner.
 * Neighbours that are close together do not make it swing, unlike `spline`.
 */
export function outline(points, { closed = true, step = 2 } = {}) {
  const count = points.length, at = (i) => points[closed ? (i + count) % count : Math.min(count - 1, Math.max(0, i))];
  const gap = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  const direction = (i) => { // of the line at a smooth point
    const before = at(i - 1), after = at(i + 1), length = gap(before, at(i)) + gap(at(i), after) || 1;
    return [(after[0] - before[0]) / length, (after[1] - before[1]) / length];
  };
  const out = [];
  for (let i = 0; i < (closed ? count : count - 1); i++) {
    const a = at(i), b = at(i + 1), length = gap(a, b), n = Math.max(1, Math.ceil(length / step)), third = length / 3;
    const [ax, ay] = a[2] ? [0, 0] : direction(i), [bx, by] = b[2] ? [0, 0] : direction(i + 1);
    const handles = [a, [a[0] + ax * third, a[1] + ay * third], [b[0] - bx * third, b[1] - by * third], b];
    for (let k = 0; k < n; k++) {
      const t = k / n, s = 1 - t, weights = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
      out.push([0, 1].map((axis) => handles.reduce((sum, handle, j) => sum + handle[axis] * weights[j], 0)));
    }
  }
  if (!closed) out.push(points.at(-1).slice(0, 2));
  return out;
}

/** The points as a Path2D for `c.fill()` and `c.stroke()`. */
export function shape(points, closed = true) {
  const path = new Path2D();
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  if (closed) path.closePath();
  return path;
}

/** The height of a line at x, for lines that run from left to right: the ground under a house, a tuft or a rock. */
export function heightAt(line, x) {
  const i = line.findIndex(([at]) => at >= x);
  if (i <= 0) return line.at(i)[1];
  const [ax, ay] = line[i - 1], [bx, by] = line[i];
  return ay + ((by - ay) * (x - ax)) / (bx - ax || 1);
}
