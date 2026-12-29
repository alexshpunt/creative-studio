// The brush. A stroke is a ribbon along a line; a shader gives it bristles, worn ends and dry spots. All strokes of a layer are one draw call,
// so tens of thousands of them are cheap, and they stay sharp at every scale.
import { rgb } from './color.js';
import { subdivide } from './path.js';

const SHORT_LINE = 5;
export const STROKE_NUMBERS = 16; // 4 bytes each, see `Stroke` below

const lengthOf = (line) => line.reduce((sum, [x, y], i) => (i ? sum + Math.hypot(x - line[i - 1][0], y - line[i - 1][1]) : 0), 0);

/** Pressure along the stroke, `u` from 0 to 1. */
export const PRESSURE = {
  even: () => 1,
  taper: (u) => Math.min(1, u * 6 + 0.35) * Math.min(1, (1 - u) * 2.2 + 0.15), // set down, pulled, lifted
  blade: (u) => Math.min(1, u * 5 + 0.2) * (1 - u * 0.96), // grass, hair
  leaf: (u) => Math.sin(Math.PI * Math.min(1, u * 0.94 + 0.03)) ** 0.7,
};
export const pressureOf = (pressure) => (typeof pressure === 'function' ? pressure : PRESSURE[pressure]);

/** Collects the strokes of one layer. A scene gets it as `brush` in `art.strokes()`. */
export function createBrush(rng) {
  const allPoints = [], strokes = [], places = [], segments = [];

  /**
   * One stroke through `points`.
   *   width     units
   *   color     a colour; `end` is the colour at the end of the stroke, if it differs
   *   alpha     0..1
   *   pressure  a name from PRESSURE or a function of 0..1
   *   dry       0 is wet paint, 1 is a brush that is nearly empty
   *   texture   how much lighter and darker the bristles are, 0 is flat paint
   */
  function brush(line, { width, color, end = color, alpha = 1, pressure = 'taper', dry = 0.25, texture = 0.1 }) {
    const points = line.length < SHORT_LINE ? subdivide(line, lengthOf(line) / SHORT_LINE) : line; // the pressure shows only at points
    const lengths = points.map(() => 0);
    for (let i = 1; i < points.length; i++) lengths[i] = lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    const length = lengths.at(-1);
    if (!length) return; // a dot has no direction

    const press = pressureOf(pressure), first = allPoints.length / 4, stroke = places.length / 2;
    points.forEach(([x, y], i) => {
      allPoints.push(x, y, lengths[i] / length, press(lengths[i] / length));
      if (i) segments.push(first + i - 1, stroke);
    });
    strokes.push(...rgb(color), alpha, ...rgb(end), alpha, length, width, rng() * 1000, dry, texture, 0, 0, 0);
    places.push(first, first + points.length - 1);
  }

  /** The strokes for the graphics card: `Point`, `Stroke` and [point, stroke] of every segment. */
  brush.data = () => {
    const numbers = new Float32Array(strokes), whole = new Uint32Array(numbers.buffer);
    for (let i = 0; i < places.length / 2; i++) whole.set([places[i * 2], places[i * 2 + 1]], i * STROKE_NUMBERS + 13);
    return { points: new Float32Array(allPoints), strokes: numbers, segments: new Uint32Array(segments), count: segments.length / 2 };
  };
  return brush;
}

export const STROKE_TYPES = /* wgsl */ `
struct Point { at: vec2f, u: f32, press: f32 }
struct Stroke { start: vec4f, end: vec4f, length: f32, width: f32, seed: f32, dry: f32, texture: f32, first: u32, last: u32, spare: f32 }
`;

/** Needs `LIBRARY`, `size` and a function `piece(i)` that gives [point, stroke] of the segment i. */
export const STROKES = /* wgsl */ `${STROKE_TYPES}
@group(0) @binding(2) var<storage, read> points: array<Point>;
@group(0) @binding(3) var<storage, read> strokes: array<Stroke>;
// along: u, the distance from the middle line and half the width. Their quotient stays straight where the stroke gets thinner;
// a coordinate of -1..1 would break at every triangle, and the bristles would zigzag.
struct Ribbon { @builtin(position) position: vec4f, @location(0) along: vec3f, @location(1) @interpolate(flat) stroke: u32 }
const MARGIN = 1.15; // the ribbon is wider than the stroke, so that its worn edge fits inside

@vertex fn ribbon(@builtin(vertex_index) corner: u32, @builtin(instance_index) instance: u32) -> Ribbon {
  let place = piece(instance); let s = strokes[place.y]; let i = clamp(place.x + corner / 2, s.first, s.last);
  let p = points[i]; let way = points[min(i + 1, s.last)].at - points[max(i, s.first + 1) - 1].at;
  let side = f32(corner % 2) * 2.0 - 1.0; let reach = 0.5 * s.width * p.press * MARGIN / max(length(way), 1e-6);
  let at = (p.at + vec2f(-way.y, way.x) * reach * side) / size;
  return Ribbon(vec4f(at.x * 2.0 - 1.0, 1.0 - at.y * 2.0, 0.0, 1.0), vec3f(p.u, side * MARGIN * p.press, p.press), place.y);
}

@fragment fn main(in: Ribbon) -> @location(0) vec4f {
  let u = in.along.x; let side = in.along.y / max(in.along.z, 1e-4); let sharp = max(fwidth(side) * 1.2, 0.02);
  let s = strokes[in.stroke]; let paint = mix(s.start, s.end, u);
  let bristles = clamp(s.width * 0.6, 2.0, 26.0);
  let hair = noise(vec2f(side * bristles * 0.5 + s.seed, u * s.length / max(s.width * 3.0, 24.0) + s.seed * 1.7)); // long along the stroke, thin across it
  let fine = noise(vec2f(side * bristles * 1.3 - s.seed, u * s.length / max(s.width, 8.0)));

  // Every bristle starts and ends at its own place, and the edge is not a ruler.
  let rag = min(s.width * 0.45, s.length * 0.25) / s.length; let start = rag * (0.5 + 0.5 * hair); let stop = 1.0 - rag * (0.6 + 0.6 * fine);
  var ends = smoothstep(start - rag * 0.2, start + rag * 0.2, u) * (1.0 - smoothstep(stop - rag * 0.25, stop + rag * 0.25, u));
  let body = smoothstep(-sharp * 0.5, sharp, 1.0 - abs(side) + 0.1 * fine - 0.02);
  if (s.width < 6.0) { ends = 1.0; } // a thin line is one bristle

  // The brush runs out of paint towards the end, first between the bristles.
  let empty = s.dry * (0.35 + 0.9 * u * u); let gaps = smoothstep(empty - 0.18, empty + 0.18, 0.55 + 0.5 * hair + 0.25 * fine);
  let alpha = paint.a * ends * body * select(1.0, gaps, s.dry > 0.0);
  let color = clamp(paint.rgb * (1.0 + s.texture * (hair + 0.6 * fine - 0.35 * side)), vec3f(0), vec3f(1)); // side: paint piles up on one edge
  return vec4f(color * alpha, alpha);
}`;
