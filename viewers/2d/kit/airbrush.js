// The airbrush: soft paint without a trace of a tool. It works in the shader, so that it has no steps of 8 bits however wide it fades.
import { rgb } from 'llm-2d';

const NUMBERS = 14;

/**
 * Marks for the shader. A mark is a spot, { at: [x, y], r: 20 or [30, 12], turn: degrees }, or a line, { points, width, cut }.
 *   r, width   where the paint has faded out
 *   cut        a line with one sharp side, as along a mask: 1 cuts the paint off on the left of the way from the first point to the last, -1 on the right
 *   ends       false keeps the full strength up to the ends of a line, which otherwise fade
 *   color, alpha, blend    'normal', 'multiply' for shade and blush, 'screen' for light
 *   height     for `sculpt`: how far it raises the surface in units, below 0 presses it in
 */
export function markValues(marks) {
  const numbers = [], points = [[0, 0]];
  for (const { at, r = 20, turn = 0, points: line, width = 20, cut = 0, ends = true, color, alpha = color ? 1 : 0, blend = 'normal', height = 0 } of marks) {
    const mode = ['normal', 'multiply', 'screen'].indexOf(blend), angle = (turn * Math.PI) / 180, [rx, ry] = Array.isArray(r) ? r : [r, r];
    if (mode < 0) throw new Error(`A mark blends as normal, multiply or screen, not "${blend}"`);
    if (!at && !(line?.length > 1)) throw new Error('A mark needs a place: "at", or "points" with two points or more');
    numbers.push(...(line ? [points.length, line.length, width, cut, ends ? 1 : 0, 1] : [...at, rx, ry, angle, 0]), height, ...rgb(color ?? '#000000'), alpha, mode, 0, 0);
    if (line) points.push(...line.map(([x, y]) => [x, y]));
  }
  return { marks: numbers.length ? numbers : Array(NUMBERS).fill(0), marksUsed: marks.length, markLine: points.length > 1 ? points : [[0, 0], [0, 0]] };
}

/** `mark(i, p)` is how much of the mark i is at p, `tinted(c, p)` the colour c under all of them. */
export const MARKS = /* wgsl */ `
fn mark(i: i32, p: vec2f) -> f32 {
  let o = i * ${NUMBERS};
  if (marks[o + 5] < 0.5) {
    let q = turn(p - vec2f(marks[o], marks[o + 1]), -degrees(marks[o + 4])) / vec2f(marks[o + 2], marks[o + 3]);
    let d = dot(q, q); return exp(-3.0 * d) * (1.0 - smoothstep(0.7, 1.5, d));
  }
  let first = i32(marks[o]); let last = first + i32(marks[o + 1]) - 1; var near = 1e9; var side = 1.0; var u = 0.0;
  for (var k = first; k < last; k++) {
    let a = markLine[k]; let d = markLine[k + 1] - a; let q = p - a; let t = clamp(dot(q, d) / max(dot(d, d), 1e-6), 0.0, 1.0); let away = length(q - d * t);
    if (away < near) { near = away; side = sign(d.x * q.y - d.y * q.x); u = (f32(k - first) + t) / f32(last - first); }
  }
  let v = near / marks[o + 2]; var amount = exp(-3.0 * v * v) * (1.0 - smoothstep(0.85, 1.25, v));
  if (marks[o + 3] != 0.0) { amount *= smoothstep(-0.6, 0.6, side * marks[o + 3] * near / max(pixel, 0.03 * marks[o + 2])); }
  if (marks[o + 4] > 0.5) { amount *= smoothstep(0.0, 0.3, u) * (1.0 - smoothstep(0.7, 1.0, u)); }
  return amount;
}
fn markOn(c: vec3f, i: i32) -> vec3f {
  let o = i * ${NUMBERS}; let paint = vec3f(marks[o + 7], marks[o + 8], marks[o + 9]); let mode = marks[o + 11];
  if (mode > 1.5) { return 1.0 - (1.0 - c) * (1.0 - paint); }
  return select(paint, c * paint, mode > 0.5);
}
fn tinted(under: vec3f, p: vec2f) -> vec3f {
  var c = under;
  for (var i = 0; i < i32(marksUsed); i++) { let a = marks[i * ${NUMBERS} + 10]; if (a > 0.0) { c = mix(c, markOn(c, i), a * mark(i, p)); } }
  return c;
}
fn raised(p: vec2f) -> f32 {
  var h = 0.0;
  for (var i = 0; i < i32(marksUsed); i++) { let up = marks[i * ${NUMBERS} + 6]; if (up != 0.0) { h += up * mark(i, p); } }
  return h;
}`;

/** A layer of soft marks, one over another. Give it `clip` with the thing that it colours, and `blend` for how it lies on it. */
export function airbrush(art, name, marks, { grain = 0, ...options } = {}) {
  if (marks.some(({ blend = 'normal' }) => blend !== 'normal')) throw new Error(`Layer "${name}": the marks of a layer lie on nothing. Give the blend mode to the layer`);
  art.shader(name, {
    ...options, values: { ...markValues(marks), grain },
    code: /* wgsl */ `${MARKS}
fn paint(p: vec2f) -> vec4f {
  var c = vec3f(0); var a = 0.0;
  for (var i = 0; i < i32(marksUsed); i++) {
    let o = i * ${NUMBERS}; let on = clamp(marks[o + 10] * mark(i, p) * (1.0 + grain * (hash(floor(p / pixel) + 7.0) * 2.0 - 1.0)), 0.0, 1.0);
    c = c * (1.0 - on) + vec3f(marks[o + 7], marks[o + 8], marks[o + 9]) * on; a = a * (1.0 - on) + on;
  }
  return vec4f(c / max(a, 1e-6), a);
}`,
  });
}
