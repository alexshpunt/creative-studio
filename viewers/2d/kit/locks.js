// Hair as an illustrator paints it: broad locks, each one a soft volume with fine grooves and a band of light, one over another.
import { subdivide } from 'llm-2d';
import { LIGHT, LIT } from './materials.js';
import { bounds } from './sculpt.js';

const STEPS = 48; // pieces along a lock

/**
 * art, name, and the locks from the back to the front, all in one layer. A lock is { first, last } with
 *   first, last   its two edges as lines from the root to the tip, both in the same direction. They meet where the lock ends in a point
 *   shine         places of the light bands along the lock, [[u, width, strength], …] with u 0..1 from the root to the tip
 *   tint          [colour, strength]: colours this lock, for one in the shade or with reflected light
 *   fade          [from, to]: strength of the shade at the root and at the tip, 0..1
 * The options:
 *   material      from `materials`; `clay` with a little `shining` is good hair
 *   round         how strongly a lock swells, 0 flat .. 1 a tube
 *   grooves       depth of the grooves, 0..1; `hairs` is how wide one is, in units
 *   overlap       how dark the shadow is that a lock drops on the ones under it, and `reach` how far it falls, in units
 */
export function locks(art, name, list, material, { round = 0.75, grooves = 0.5, hairs = 9, overlap = 0.5, reach = 14, from = LIGHT, ...options } = {}) {
  const edges = [], numbers = [];
  for (const { first, last, shine = [[0.4, 0.18, 0.6]], tint = ['#000000', 0], fade = [0, 0] } of list) {
    const pairs = [first, last].map((line) => along(line, STEPS));
    pairs[0].forEach((point, i) => edges.push(point, pairs[1][i]));
    const bands = [...shine, [0, 1, 0], [0, 1, 0]].slice(0, 2).flat(), [r, g, b] = [1, 3, 5].map((i) => parseInt(tint[0].slice(i, i + 2), 16) / 255);
    numbers.push(...bounds([...first, ...last], reach * 2), ...bands, r, g, b, tint[1], ...fade);
  }
  art.shader(name, {
    ...options, values: { ...material, lamp: from, edges, numbers, round, grooves, hairs, overlap, reach },
    code: /* wgsl */ `${LIT}
const PIECES = ${STEPS}; const EACH = 16;
fn cross_(a: vec2f, b: vec2f) -> f32 { return a.x * b.y - a.y * b.x; }
// Where p is in a piece of a lock: across 0..1 and along 0..1.
fn place(p: vec2f, a: vec2f, b: vec2f, c: vec2f, d: vec2f) -> vec2f { // a-b is the near end, d-c the far one
  let e = b - a; let f = d - a; let g = a - b + c - d; let h = p - a;
  let k2 = cross_(g, f); let k1 = cross_(e, f) + cross_(h, g); let k0 = cross_(h, e); var v = -1.0;
  if (abs(k2) < 1e-3 * abs(k1)) { v = -k0 / k1; }
  else {
    let s = sqrt(max(k1 * k1 - 4.0 * k0 * k2, 0.0)); v = (-k1 - s) / (2.0 * k2); if (v < -1e-3 || v > 1.001) { v = (-k1 + s) / (2.0 * k2); }
  }
  let m = e + g * v; let q = h - f * v; let u = dot(q, m) / max(dot(m, m), 1e-6);
  return clamp(vec2f(u, v), vec2f(0), vec2f(1));
}
fn crosses(p: vec2f, a: vec2f, b: vec2f) -> bool { return (a.y > p.y) != (b.y > p.y) && p.x < a.x + (b.x - a.x) * (p.y - a.y) / (b.y - a.y); }
fn paint(p: vec2f) -> vec4f {
  var c = vec3f(0); var a = 0.0;
  for (var i = 0; i < numbersCount / EACH; i++) {
    let o = i * EACH; if (any(p < vec2f(numbers[o], numbers[o + 1])) || any(p > vec2f(numbers[o + 2], numbers[o + 3]))) { continue; }
    let start = i * (PIECES + 1) * 2; var hit = vec2f(-1); var along = 0.0; var across = vec2f(0); var near = 1e9;
    for (var k = 0; k < PIECES; k++) {
      let j = start + k * 2; let p0 = edges[j]; let p1 = edges[j + 1]; let p2 = edges[j + 3]; let p3 = edges[j + 2];
      near = min(near, min(segment(p, p0, p3), segment(p, p1, p2)));
      if (hit.x < 0.0 && ((crosses(p, p0, p1) != crosses(p, p1, p2)) != (crosses(p, p2, p3) != crosses(p, p3, p0)))) { hit = place(p, p0, p1, p2, p3); along = (f32(k) + hit.y) / f32(PIECES); across = mix(p1 - p0, p2 - p3, hit.y); }
    }
    let ends = start + PIECES * 2; near = min(near, min(segment(p, edges[start], edges[start + 1]), segment(p, edges[ends], edges[ends + 1])));
    let inside = hit.x >= 0.0; let d = select(near, -near, inside);
    // Under and around the lock it gets darker, only on hair that is already there
    c = mixColor(c, c * shade, overlap * a * (1.0 - smoothstep(0.0, reach, max(d, 0.0))));
    if (!inside) { continue; }

    let wide = max(length(across), 1.0); let id = f32(i) * 17.3; let v = hit.x;
    let strand = v * clamp(wide / hairs, 2.0, 40.0); // the grooves run together where the lock gets thin
    let bend = 0.5 * noise(vec2f(along * 2.5, id));
    let broad = noise(vec2f(strand * 0.42 + bend + id, along * 1.1 + id)); let fine = noise(vec2f(strand * 1.7 + bend + id, along * 2.2 - id));
    let groove = smoothstep(0.1, 0.75, broad) + 0.35 * fine;
    let lean = clamp((v * 2.0 - 1.0) * round + 0.35 * grooves * (broad + 0.7 * fine), -0.97, 0.97);
    let n = vec3f(across / wide * lean, sqrt(1.0 - lean * lean));
    let dark = mix(numbers[o + 14], numbers[o + 15], along);
    var hair = lit(n, 1.0 - 0.9 * clamp(dark, 0.0, 1.0));
    hair = mixColor(hair, shade, grooves * clamp(groove, 0.0, 1.0) * 0.7);
    for (var s = 0; s < 2; s++) {
      let at = numbers[o + 4 + s * 3] + 0.05 * fine + 0.06 * broad; let far = (along - at) / numbers[o + 5 + s * 3];
      let glint = numbers[o + 6 + s * 3] * exp(-2.0 * far * far) * (0.65 + 0.5 * noise(vec2f(strand * 2.6 + id, along * 1.5))) * smoothstep(-0.5, 0.7, dot(n.xy, normalize(lamp.xy)) + 0.55);
      hair = mixColor(hair, shine, clamp(glint, 0.0, 1.0) * (1.0 - dark));
    }
    hair = mixColor(hair, vec3f(numbers[o + 10], numbers[o + 11], numbers[o + 12]), numbers[o + 13]);
    let on = cover(d + 0.5 * pixel); let both = on + a * (1.0 - on); c = mix(c, hair, on / max(both, 1e-6)); a = both;
  }
  return vec4f(c, a);
}`,
  });
}

/** `steps` pieces of the same length along an open line. */
function along(line, steps) {
  const fine = subdivide(line, 1), far = [0];
  for (let i = 1; i < fine.length; i++) far.push(far[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  return Array.from({ length: steps + 1 }, (_, i) => fine[Math.max(0, far.findIndex((at) => at >= (far.at(-1) * i) / steps - 1e-6))]);
}
