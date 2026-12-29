// Paints a layer again with a brush, from large strokes to small ones, as a painter does (after Hertzmann, 1998).
// Small strokes go only where the large ones lost a detail. Strokes follow the edges of the picture, or a direction that the scene gives.
// Chance places the strokes here; the graphics card traces all of them at once.
import { pressureOf, STROKE_NUMBERS, STROKE_TYPES } from './brush.js';
import { jitter } from './random.js';
import { LIBRARY } from './wgsl.js';

const FIELD_CELL = 8;     // units between two places where the functions of the scene are asked
const GROUP = 64;         // strokes per workgroup
const SEED_NUMBERS = 8;   // 4 bytes each, see `Seed`
const PRESSURES = 16;     // samples of the pressure along a stroke
const FEWEST_POINTS = 5;  // fewer do not show the pressure

const BLUR = /* wgsl */ `
@group(0) @binding(0) var<uniform> plan: vec4f; // the way of one texel, sigma in texels
@group(0) @binding(2) var map: texture_2d<f32>;
@fragment fn main(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(map)); let sigma = plan.z;
  var sum = textureSampleLevel(map, smoothly, at.xy / size, 0.0); var total = 1.0;
  for (var x = 1.5; x < sigma * 3.0; x += 2.0) { // every sample reads two texels
    let w = 2.0 * exp(-0.5 * x * x / (sigma * sigma)); let off = plan.xy * x;
    sum += w * (textureSampleLevel(map, smoothly, (at.xy + off) / size, 0.0) + textureSampleLevel(map, smoothly, (at.xy - off) / size, 0.0));
    total += 2.0 * w;
  }
  return sum / total;
}`;

// The structure tensor of the lightness. Blurred, it knows the direction along the edges.
const TENSOR = /* wgsl */ `
@group(0) @binding(2) var map: texture_2d<f32>;
fn light(at: vec2i) -> f32 { return dot(textureLoad(map, clamp(at, vec2i(0), vec2i(textureDimensions(map)) - 1), 0).rgb, vec3f(0.2126, 0.7152, 0.0722)); }
@fragment fn main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let at = vec2i(position.xy); let x = light(at + vec2i(1, 0)) - light(at - vec2i(1, 0)); let y = light(at + vec2i(0, 1)) - light(at - vec2i(0, 1));
  return vec4f(x * x, y * y, x * y, 1.0);
}`;

const TRACE = /* wgsl */ `
var<private> pixel: f32 = 1.0;
${LIBRARY}${STROKE_TYPES}
struct Seed { at: vec2f, width: f32, reach: f32, light: f32, vivid: f32, chance: f32, spare: f32 }
struct Plan {
  brush: f32, half_: f32, stride: f32, threshold: f32, // threshold < 0: every stroke is painted
  edges: f32, alpha: f32, dry: f32, texture: f32,      // edges: 1 to follow the edges
  pressure: array<vec4f, ${PRESSURES / 4}>,
}
@group(0) @binding(0) var<uniform> plan: Plan;
@group(0) @binding(2) var source: texture_2d<f32>;
@group(0) @binding(3) var view: texture_2d<f32>;
@group(0) @binding(4) var coarser: texture_2d<f32>;
@group(0) @binding(5) var tensor: texture_2d<f32>;
@group(0) @binding(6) var field: texture_2d<f32>;
@group(0) @binding(7) var<storage, read_write> seeds: array<Seed>;
@group(0) @binding(8) var<storage, read_write> points: array<Point>;
@group(0) @binding(9) var<storage, read_write> strokes: array<Stroke>;

const FAINT_EDGE = 2e-5;    // under this the direction of an edge is chance
const STROKE_ENDS_AT = 0.2; // a stroke stops where the picture differs this much from its colour (sum of r, g, b)
const STIFFNESS = 0.55;     // 0..1: how slowly a stroke turns; without it long strokes zigzag

fn texel(p: vec2f) -> vec2i { return clamp(vec2i(floor(p)), vec2i(0), vec2i(textureDimensions(source)) - 1); }
fn total(c: vec3f) -> f32 { return dot(abs(c), vec3f(1)); }
fn colorAt(p: vec2f) -> vec3f { let c = textureLoad(view, texel(p), 0); return c.rgb / max(c.a, 1e-4); }
fn wish(p: vec2f) -> vec4f { return textureSampleLevel(field, smoothly, p / (vec2f(textureDimensions(field)) * ${FIELD_CELL}.0), 0.0); }
fn solid(p: vec2f) -> bool { return textureLoad(source, texel(p), 0).a > 0.5 && wish(p).z > 0.5; }
fn direction(p: vec2f) -> f32 {
  let t = textureLoad(tensor, texel(p), 0);
  if (plan.edges > 0.0 && length(vec2f(t.x - t.y, 2.0 * t.z)) >= FAINT_EDGE) { return 0.5 * atan2(2.0 * t.z, t.x - t.y) + PI / 2.0; }
  let given = wish(p).xy * 2.0 - 1.0;
  return 0.5 * atan2(given.y, given.x);
}

// Traces half of a stroke, "way" is 1 or -1, and gives the number of its points.
fn trace(middle: i32, start: vec2f, way: i32, color: vec3f, reach: f32) -> i32 {
  var p = start; var heading = direction(p) + select(0.0, PI, way < 0); let steps = min(i32(ceil(reach / plan.stride)), i32(plan.half_));
  for (var n = 1; n <= steps; n++) {
    var bend = direction(p) - heading;
    bend -= PI * round(bend / PI); // an edge has no front and no back
    heading += bend * (1.0 - STIFFNESS);
    p += vec2f(cos(heading), sin(heading)) * plan.stride;
    if (total(colorAt(p) - color) > STROKE_ENDS_AT || !solid(p)) { return n - 1; }
    points[middle + n * way].at = p;
  }
  return steps;
}

@compute @workgroup_size(${GROUP}) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&seeds)) { return; }
  let seed = seeds[id.x]; let room = i32(plan.half_) * 2 + 1; let base = i32(id.x) * room; let middle = base + i32(plan.half_);
  let lost = textureLoad(view, texel(seed.at), 0) - textureLoad(coarser, texel(seed.at), 0);
  if (total(lost.rgb) < plan.threshold) { strokes[id.x].first = u32(base); strokes[id.x].last = u32(base); return; }

  let color = colorAt(seed.at);
  points[middle].at = seed.at;
  var first = middle - trace(middle, seed.at, -1, color, seed.reach); var last = middle + trace(middle, seed.at, 1, color, seed.reach);
  var stride = plan.stride;
  if (last - first + 1 < ${FEWEST_POINTS}) {
    let from_ = points[first].at; let a = direction(seed.at); let to = select(points[last].at, from_ + vec2f(cos(a), sin(a)) * plan.brush * 0.6, first == last);
    first = base; last = base + ${FEWEST_POINTS - 1};
    for (var i = 0; i < ${FEWEST_POINTS}; i++) { points[base + i].at = mix(from_, to, f32(i) / ${FEWEST_POINTS - 1}.0); }
    stride = distance(from_, to) / ${FEWEST_POINTS - 1}.0;
  }
  for (var i = first; i <= last; i++) {
    let u = f32(i - first) / f32(last - first); let at = u * ${PRESSURES - 1}.0; let k = min(u32(at), ${PRESSURES - 2}u);
    points[i].u = u;
    points[i].press = mix(plan.pressure[k / 4][k % 4], plan.pressure[(k + 1) / 4][(k + 1) % 4], at - f32(k));
  }
  let paint = vec4f(shiftColor(color, seed.light, seed.vivid), plan.alpha);
  strokes[id.x] = Stroke(paint, paint, stride * f32(last - first), seed.width, seed.chance, plan.dry, plan.texture, u32(first), u32(last), 0.0);
}`;

/** The part of the picture that has paint: [left, top, width, height]. */
function boxOfPaint({ data, width, height }) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!data[(y * width + x) * 4 + 3]) continue;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    bottom = y;
  }
  return right < 0 ? null : [left, top, right - left + 1, bottom - top + 1];
}

/** What the functions of the scene say about direction and place, as a small texture: the double angle, because a stroke has no front, and `inside`. */
function fieldOf(gpu, [width, height], angle, inside) {
  const columns = Math.ceil(width / FIELD_CELL), rows = Math.ceil(height / FIELD_CELL), data = new Uint8Array(columns * rows * 4);
  for (let j = 0; j < rows; j++) for (let i = 0; i < columns; i++) {
    const x = (i + 0.5) * FIELD_CELL, y = (j + 0.5) * FIELD_CELL, twice = (angle(x, y) * Math.PI) / 90;
    data.set([(Math.cos(twice) + 1) * 127.5, (Math.sin(twice) + 1) * 127.5, inside(x, y) ? 255 : 0, 255], (j * columns + i) * 4);
  }
  const field = gpu.target(columns, rows, 'rgba8unorm');
  gpu.device.queue.writeTexture({ texture: field }, data, { bytesPerRow: columns * 4 }, [columns, rows]);
  return field;
}

/**
 * The strokes for `image` ({ data, width, height, texture }, one pixel per unit) as draws for the code of `brush.js`, with [points per stroke] as numbers.
 * The options are those of `art.repaint()`. The caller destroys the buffers.
 */
export async function repaint(gpu, image, rng, { sizes, length, angle, calm, detail, unrest, inside, alpha, dry, texture, pressure }) {
  const box = boxOfPaint(image);
  if (!box) return [];
  const { data, width, height } = image, [left, top, w, h] = box, spare = [];
  const keep = (texture) => { spare.push(texture); return texture; };
  const pass = async (code, map, numbers) => {
    const target = keep(gpu.target(width, height));
    await gpu.draw({ code, target, draws: [{ textures: [map], numbers }] });
    return target;
  };
  const smooth = async (map, radius) => {
    const r = Math.max(1, radius / 2), sigma = Math.sqrt((2 * r * (r + 1)) / 3);
    return pass(BLUR, await pass(BLUR, map, [1, 0, sigma]), [0, 1, sigma]);
  };
  const solid = (x, y) => {
    const column = Math.min(width - 1, Math.max(0, Math.floor(x))), row = Math.min(height - 1, Math.max(0, Math.floor(y)));
    return data[(row * width + column) * 4 + 3] > 127 && inside(x, y);
  };

  const edges = angle === undefined, wanted = edges ? calm : angle;
  const field = keep(fieldOf(gpu, [width, height], typeof wanted === 'function' ? wanted : () => wanted, inside));
  const tensor = edges ? await smooth(await pass(TENSOR, image.texture), sizes.at(-1) * 1.5) : image.texture;
  const press = Array.from({ length: PRESSURES }, (_, i) => pressureOf(pressure)(i / (PRESSURES - 1)));

  const draws = [];
  let coarser = null;
  for (const size of sizes) {
    const view = await smooth(image.texture, size * 0.5), stride = Math.max(2, size * 0.4);
    // Strokes also start a little outside, so that they run on over the edge of the picture.
    const spots = rng.shuffle(jitter(rng, [left - size, top - size, w + 2 * size, h + 2 * size], size * 0.6)).filter(([x, y]) => solid(x, y));
    if (spots.length) {
      const seeds = new Float32Array(spots.length * SEED_NUMBERS);
      spots.forEach(([x, y], i) => seeds.set([x, y, size * rng.range(0.75, 1.2), (length * size * rng.range(0.6, 1.2)) / 2, rng.spread(unrest), 1 + rng.spread(unrest * 4), rng() * 1000], i * SEED_NUMBERS));
      const half = Math.max(2, Math.ceil((length * size * 0.6) / stride)), room = half * 2 + 1;
      const seeded = gpu.buffer(seeds), points = gpu.buffer(spots.length * room * 16), strokes = gpu.buffer(spots.length * STROKE_NUMBERS * 4);
      await gpu.compute({
        code: TRACE, textures: [image.texture, view, coarser ?? view, tensor, field], buffers: [seeded, points, strokes], groups: Math.ceil(spots.length / GROUP),
        numbers: [size, half, stride, coarser ? 0.16 * (1 - detail) + 0.012 : -1, edges ? 1 : 0, alpha, dry, texture, ...press],
      });
      seeded.destroy();
      draws.push({ buffers: [points, strokes], numbers: [room], count: [4, spots.length * (room - 1)] });
    }
    coarser = view;
  }
  spare.forEach((texture) => texture.destroy());
  return draws;
}
