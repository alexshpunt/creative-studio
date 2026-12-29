// Volume out of a contour: the shape swells like a cushion, gets its details, and is lit as a material. This is the look of soft 3D art without lines.
import { MARKS, markValues } from './airbrush.js';
import { LIGHT, LIT } from './materials.js';

const POINTS = 110; // more only cost time: the volume is smooth between them

/**
 * art, name, contour (a closed list of points), material (from `materials`) and:
 *   round    how far from the edge the surface still rises, in units: small gives a flat thing with a round edge, large a ball
 *   swell    how high it rises, as a part of `round`
 *   marks    details, see `airbrush.js`: with `height` they shape the surface, with `color` they tint it before the highlight
 *   from     the direction of the light
 *   edge     width of a soft edge, 0 is sharp
 *   grain    fine unevenness of the surface, 0..1
 */
export function sculpt(art, name, contour, material, { round = 60, swell = 0.8, marks = [], from = LIGHT, edge = 0, grain = 0, ...options } = {}) {
  art.shader(name, {
    ...options, values: { contour: evenly(contour, POINTS), ...material, ...markValues(marks), lamp: from, round, swell, edge, grain, bounds: bounds(contour, edge + 2) },
    code: /* wgsl */ `${MARKS}${LIT}
// x is the signed distance to the edge; y a distance that is smooth everywhere inside, so that a volume has no ridge in its middle.
// It sums up 1/r^3 over the whole edge: close to a side it is the distance to it, further in all sides count.
fn reach(p: vec2f) -> vec2f {
  var near = 1e9; var sum = 0.0; var within = false;
  for (var i = 0; i < contourCount; i++) {
    let a = contour[i]; let b = contour[(i + 1) % contourCount]; let d = b - a; let q = p - a; let long = length(d); let way = d / long;
    let s = dot(q, way); let off = q - way * clamp(s, 0.0, long); near = min(near, dot(off, off));
    if ((a.y > p.y) != (b.y > p.y) && p.x < a.x + d.x * (p.y - a.y) / d.y) { within = !within; }
    let h = max(square(q.x * way.y - q.y * way.x), 1e-3 * min(dot(q, q), dot(p - b, p - b)) + 1e-5);
    sum += ((long - s) / sqrt(square(long - s) + h) + s / sqrt(s * s + h)) / h;
  }
  return vec2f(select(1.0, -1.0, within) * sqrt(near), sqrt(2.0 / sum));
}
fn height(p: vec2f) -> f32 {
  let r = reach(p); let x = select(clamp(r.y / round, 0.0, 1.0), 0.0, r.x > 0.0);
  return swell * round * sqrt(max(x * (2.0 - x), 0.0)) + raised(p) + grain * noise(p / 3.0);
}
fn paint(p: vec2f) -> vec4f {
  if (any(p < bounds.xy) || any(p > bounds.zw)) { return vec4f(0); }
  let d = reach(p).x; let a = select(cover(d), soft(d, max(edge, pixel)), edge > 0.0);
  if (a <= 0.0) { return vec4f(0); }
  let e = max(pixel, 0.7);
  let slope = vec2f(height(p + vec2f(e, 0)) - height(p - vec2f(e, 0)), height(p + vec2f(0, e)) - height(p - vec2f(0, e))) / (2.0 * e);
  let n = normalize(vec3f(-slope, 1.0));
  return vec4f(tinted(lit(n, 1.0), p), a);
}`,
  });
}

/** The box around points: [left, top, right, bottom]. */
export const bounds = (points, margin = 0) => [Math.min, Math.max].flatMap((pick, i) => [0, 1].map((axis) => pick(...points.map((point) => point[axis])) + (i ? margin : -margin)));

/** `count` points of a closed line at equal distances. */
export function evenly(line, count) {
  const ends = [...line, line[0]], far = [0];
  for (let i = 1; i < ends.length; i++) far.push(far[i - 1] + Math.hypot(ends[i][0] - ends[i - 1][0], ends[i][1] - ends[i - 1][1]));
  let k = 0;
  return Array.from({ length: count }, (_, i) => {
    const want = (far.at(-1) * i) / count;
    while (far[k + 1] <= want) k++;
    const t = (want - far[k]) / (far[k + 1] - far[k]);
    return [0, 1].map((axis) => ends[k][axis] + (ends[k + 1][axis] - ends[k][axis]) * t);
  });
}
