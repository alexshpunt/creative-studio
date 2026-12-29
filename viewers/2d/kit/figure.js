// An illustration with ink lines: characters, clothes and props that are drawn as contours. All of it works inside `art.draw`.
// Contours are lists of points, best from `outline()`.
import { css, shape } from 'llm-2d';

const FAR = 1e4;
const LIGHT = [0.6, -0.8]; // from the upper right

/** Everything that `paint` draws stays inside the contour. */
export function inside(c, points, paint) {
  c.save();
  c.clip(shape(points));
  paint();
  c.restore();
}

/** Everything that `paint` draws gets soft edges; `radius` in units. */
export function blurred(c, radius, paint) {
  c.save();
  if (radius) c.filter = `blur(${radius * c.getTransform().a}px)`;
  paint();
  c.restore();
}

/** A band along one side of a contour, as light or shade falls on it: the part that the contour leaves free when it moves by [dx, dy]. */
export function edge(c, points, [dx, dy], color, alpha, soft) {
  const path = new Path2D();
  path.rect(-FAR, -FAR, 2 * FAR, 2 * FAR);
  path.addPath(shape(points), { e: dx, f: dy });
  inside(c, points, () => blurred(c, soft, () => {
    c.fillStyle = css(color, alpha);
    c.fill(path, 'evenodd');
  }));
}

/**
 * An ink line that swells and thins out.
 *   width, color, alpha
 *   closed   around a contour. The line is thin towards the light and heavy in the shade
 *   thin     the width at the ends of an open line, or towards the light, as a part of \`width\`
 *   light    the direction of the light
 */
export function ink(c, points, { width = 3, color, alpha = 1, closed = false, thin = 0.3, light = LIGHT }) {
  const path = new Path2D(), count = points.length, at = (i) => points[closed ? (i + count) % count : Math.min(count - 1, Math.max(0, i))];
  let turn = 0;
  if (closed) points.forEach(([x, y], i) => { turn += x * at(i + 1)[1] - at(i + 1)[0] * y; });
  const side = Math.sign(turn); // which side of the line is outside
  const nibs = points.map((point, i) => {
    const [ax, ay] = at(i - 1), [bx, by] = at(i + 1), length = Math.hypot(bx - ax, by - ay) || 1, normal = [((by - ay) / length) * side, ((ax - bx) / length) * side];
    const press = closed ? 0.5 - 0.5 * (normal[0] * light[0] + normal[1] * light[1]) : Math.sin((Math.PI * i) / (count - 1)) ** 0.7;
    return (width / 2) * (thin + (1 - thin) * press);
  });
  points.forEach(([x, y], i) => {
    path.moveTo(x + nibs[i], y);
    path.arc(x, y, nibs[i], 0, 2 * Math.PI);
    if (i === count - 1 && !closed) return;
    const [ex, ey] = at(i + 1), end = nibs[(i + 1) % count], length = Math.hypot(ex - x, ey - y) || 1, nx = -(ey - y) / length, ny = (ex - x) / length;
    path.moveTo(x - nx * nibs[i], y - ny * nibs[i]);
    path.lineTo(ex - nx * end, ey - ny * end);
    path.lineTo(ex + nx * end, ey + ny * end);
    path.lineTo(x + nx * nibs[i], y + ny * nibs[i]);
    path.closePath();
  });
  c.fillStyle = css(color, alpha);
  c.fill(path);
}

/**
 * A solid thing: its colour, the shade on the side away from the light, light on the other side, a contour in ink.
 *   material   { color, shade, light, line }: the four colours
 *   depth      how far the shade reaches in, in units: small for a finger, large for a chest
 *   dark, lit  strengths 0..1
 *   rim        { color, width }: a thin light from behind, on the shaded side
 *   width      of the contour, 0 for none
 *   from       the direction of the light
 *   paint      draws patterns and shadows inside, over the shade and under the contour
 */
export function form(c, points, { color, shade, light, line }, { depth = 14, dark = 0.75, lit = 0.6, rim, width = 2.8, from = LIGHT, paint } = {}) {
  const [x, y] = from;
  c.fillStyle = css(color);
  c.fill(shape(points));
  edge(c, points, [x * depth * 1.3, y * depth * 1.3], shade, dark * 0.6, depth * 0.8);
  edge(c, points, [x * depth * 0.55, y * depth * 0.55], shade, dark * 0.7, depth * 0.12); // a second, sharper step makes it look drawn
  edge(c, points, [-x * depth * 0.45, -y * depth * 0.45], light, lit, depth * 0.3);
  if (paint) inside(c, points, paint);
  if (rim) {
    c.save();
    c.globalCompositeOperation = 'screen'; // light adds to the colour of the thing
    edge(c, points, [rim.width, 0], rim.color, rim.alpha ?? 0.7, rim.width * 0.25);
    c.restore();
  }
  if (width) ink(c, points, { width, color: line, closed: true, light: from });
}

/** Locks of hair, folds or grain between two lines: `count` tapered lines that go over from the line `first` to the line `last`. */
export function strands(c, first, last, { count, width, colors, rng, alpha = 0.6, spread = 0.02, range = [0, 1] }) {
  const STEPS = 48, along = (points, u) => {
    const place = u * (points.length - 1), i = Math.min(points.length - 2, Math.floor(place)), t = place - i;
    return [0, 1].map((axis) => points[i][axis] + (points[i + 1][axis] - points[i][axis]) * t);
  };
  for (let n = 0; n < count; n++) {
    const from = rng.range(...range), to = from + rng.spread(spread), start = rng() * rng() * 0.6, stop = 1 - rng() * rng() * 0.6;
    const points = Array.from({ length: STEPS + 1 }, (_, k) => {
      const u = start + ((stop - start) * k) / STEPS, a = along(first, u), b = along(last, u), t = from + (to - from) * (k / STEPS);
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    });
    ink(c, points, { width: width * rng.range(0.4, 1.3), color: rng.pick(colors), alpha: alpha * rng.range(0.5, 1), thin: 0.05 });
  }
}
