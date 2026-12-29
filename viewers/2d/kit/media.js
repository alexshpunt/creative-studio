// Pencil, chalk, watercolour and other paint that shows what it lies on. You draw with Canvas2D as always; the medium then decides
// how much of that reaches the surface, and where the pigment gathers.
import { css, shape } from 'llm-2d';
import { inside } from './figure.js';

const SURFACES = { smooth: 0, paper: 1, canvas: 2, wood: 3, plaster: 4 };
/** `surface(kind, p)`: the height 0..1 of a ground, p in units. */
const SURFACE = /* wgsl */ `
fn surface(kind: f32, p: vec2f) -> f32 {
  if (kind < 0.5) { return 0.5; }
  if (kind < 1.5) { return clamp(0.5 + 0.55 * noise(p / 2.1) + 0.35 * noise(p / 4.7 + 9.0), 0.0, 1.0); }
  if (kind < 2.5) { let q = p / 5.0; let over = step(0.5, fract((floor(q.x) + floor(q.y)) * 0.5)); let t = abs(fract(q) - 0.5) * 2.0; return clamp(1.0 - square(mix(t.x, t.y, over)) * 0.9 + 0.2 * noise(p / 2.0), 0.0, 1.0); }
  if (kind < 3.5) { return clamp(0.5 + 0.6 * noise(vec2f(p.x / 60.0, p.y / 2.4 + 2.0 * noise(p / vec2f(170.0, 45.0)))) + 0.2 * noise(p / vec2f(14.0, 1.3)), 0.0, 1.0); }
  return clamp(0.55 + 0.8 * fbm(p / 13.0, 4), 0.0, 1.0);
}`;

/** A layer with the bare surface in one colour. `within` is a contour, without it the surface fills the picture; `relief` is how much its bumps show. */
export function ground(art, name, { surface = 'paper', color = '#f1ebdd', relief = 0.13, within, ...options } = {}) {
  if (within) art.draw(`${name}Shape`, (c) => c.fill(shape(within)), { visible: false });
  art.shader(name, {
    ...options, ...(within ? { clip: `${name}Shape` } : {}), values: { color, kind: kindOf(name, surface), relief },
    code: `${SURFACE}\nfn paint(p: vec2f) -> vec4f { return vec4f(shiftColor(color, relief * (surface(kind, p) - 0.5), 1.0), 1.0); }`,
  });
}

function kindOf(name, surface) {
  if (!(surface in SURFACES)) throw new Error(`Layer "${name}": the surface "${surface}" is not one of ${Object.keys(SURFACES).join(', ')}`);
  return SURFACES[surface];
}

/**
 * What a medium does. All numbers are 0..1, widths are in units.
 *   tooth    how much only the peaks of the surface take it         settle   how much pigment sinks into the hollows
 *   ragged   how far the edge wanders                               pool, poolWidth   how much the pigment gathers at the edge while it dries
 *   blotch   uneven strength over a large area                      spray    breaks into drops
 */
const medium = (changes) => ({ tooth: 0, settle: 0, ragged: 0, pool: 0, poolWidth: 6, blotch: 0, spray: 0, blend: 'normal', ...changes });
export const media = {
  pencil: medium({ tooth: 0.75, ragged: 0.5, blend: 'multiply' }),
  chalk: medium({ tooth: 0.95, ragged: 1.6, blotch: 0.15 }),
  charcoal: medium({ tooth: 0.6, ragged: 1.2, blotch: 0.3, blend: 'multiply' }),
  marker: medium({ settle: 0.08, ragged: 0.6, pool: 0.12, poolWidth: 3, blotch: 0.06, blend: 'multiply' }),
  watercolor: medium({ settle: 0.3, ragged: 4, pool: 1, poolWidth: 7, blotch: 0.5, blend: 'pigment' }),
  gouache: medium({ tooth: 0.12, ragged: 1, blotch: 0.12 }),
  spray: medium({ spray: 1 }),
};

/**
 * Lays a drawing down with a medium: `apply(art, 'sketch', media.pencil, (c, { rng }) => …, { surface: 'paper' })`.
 * The colours are those of the drawing, and its alpha is the pressure. Change a medium with `{ ...media.chalk, tooth: 0.6 }`.
 */
export function apply(art, name, { blend, ...numbers }, draw, { surface = 'paper', ...options } = {}) {
  art.draw(`${name}Drawing`, draw, { visible: false });
  art.shader(name, {
    blend, ...options, uses: [`${name}Drawing`], values: { ...numbers, kind: kindOf(name, surface) },
    code: /* wgsl */ `${SURFACE}
fn drawing(p: vec2f) -> vec4f { return ${name}Drawing(p); }
fn paint(at: vec2f) -> vec4f {
  let p = at + ragged * vec2f(noise(at / 7.0) + 0.5 * noise(at / 2.6), noise(at / 7.0 + 31.0) + 0.5 * noise(at / 2.6 + 13.0));
  let own = drawing(p); if (own.a <= 0.0) { return vec4f(0); }
  let h = surface(kind, at); var a = own.a; var rich = 1.0;
  if (tooth > 0.0) { let need = (1.0 - a) * tooth; a = mix(a, min(1.0, a * 1.35), tooth) * smoothstep(need - 0.16, need + 0.16, h); }
  if (spray > 0.0) { let drop = cells(at / 3.2); a = smoothstep(0.08, -0.08, drop.x - 0.75 * sqrt(a) * step(drop.z, a * 1.3)); } // more drops and larger ones where the can stays longer
  if (pool > 0.0) { // close to an edge there is less paint around
    var around = 0.0; for (var i = 0; i < 12; i++) { let w = f32(i) * PI / 6.0; around += drawing(p + poolWidth * vec2f(cos(w), sin(w))).a / 12.0; }
    rich += 2.2 * pool * clamp((own.a - around) / max(own.a, 0.05), 0.0, 1.0) - 0.35 * pool;
  }
  rich += settle * (0.9 - 1.8 * h) + blotch * 0.9 * fbm(at / 55.0, 3);
  return vec4f(own.rgb, clamp(a * rich, 0.0, 1.0));
}`,
  });
}

/** Lines of a hand that fill a contour: `gap` apart, at `angle` degrees. Two calls with two angles give a cross-hatch. */
export function hatch(c, contour, { gap = 6, angle = -45, width = 1.6, color, alpha = 0.6, rng, unrest = 1 }) {
  const turn = (angle * Math.PI) / 180, way = [Math.cos(turn), Math.sin(turn)], reach = contour.map(([x, y]) => [x * way[0] + y * way[1], y * way[0] - x * way[1]]);
  const [left, right] = [Math.min, Math.max].map((pick) => pick(...reach.map(([u]) => u))), [top, bottom] = [Math.min, Math.max].map((pick) => pick(...reach.map(([, v]) => v)));
  inside(c, contour, () => {
    c.lineWidth = width;
    c.lineCap = 'round';
    for (let v = top; v < bottom; v += gap * rng.range(0.7, 1.3)) {
      const bow = rng.spread(gap * unrest), tilt = rng.spread(gap * unrest * 0.6), points = [[left, v - tilt], [(left + right) / 2, v + bow], [right, v + tilt]];
      c.strokeStyle = css(color, alpha * rng.range(0.6, 1));
      c.stroke(shape(points.map(([a, b]) => [a * way[0] - b * way[1], a * way[1] + b * way[0]]), false));
    }
  });
}
