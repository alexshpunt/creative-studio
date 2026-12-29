// The programs of the graphics card (WGSL) for draw.js.

const CORNERS = 'const CORNERS = array(vec2f(0, 0), vec2f(1, 0), vec2f(0, 1), vec2f(0, 1), vec2f(1, 0), vec2f(1, 1));';

/** One column of pixels per instance, from the lowest to the highest sample that falls into it. */
export const WAVE = /* wgsl */ `
struct Look { color: vec4f, from_block: f32, per_column: f32, columns: f32, tall: f32, hair: f32 }
@group(0) @binding(0) var<uniform> look: Look;
@group(0) @binding(1) var<storage, read> outline: array<vec2f>;
${CORNERS}

@vertex fn place(@builtin(vertex_index) corner: u32, @builtin(instance_index) column: u32) -> @builtin(position) vec4f {
  let start = look.from_block + f32(column) * look.per_column;
  var reach = vec2f(0);
  // The first block of the next column belongs to this one too, so the line has no gaps.
  for (var block = u32(max(start, 0)); block <= u32(max(start + look.per_column, 0)) && block < arrayLength(&outline); block++) {
    reach = vec2f(min(reach.x, outline[block].x), max(reach.y, outline[block].y));
  }
  var ends = reach * look.tall;
  if (reach.y > reach.x) { ends.y = max(ends.y, ends.x + look.hair); }
  let at = CORNERS[corner];
  return vec4f((f32(column) + at.x) / look.columns * 2 - 1, mix(ends.x, ends.y, at.y), 0, 1);
}
@fragment fn paint() -> @location(0) vec4f { return look.color; }`;

/** Bars in the pixels of the page: x, y, width, height and how loud. */
export const NOTES = /* wgsl */ `
struct Page { color: vec4f, size: vec2f }
struct Bar { @builtin(position) position: vec4f, @location(0) loud: f32 }
@group(0) @binding(0) var<uniform> page: Page;
${CORNERS}

@vertex fn place(@builtin(vertex_index) corner: u32, @location(0) box: vec4f, @location(1) loud: f32) -> Bar {
  let at = (box.xy + CORNERS[corner] * box.zw) / page.size;
  return Bar(vec4f(at.x * 2 - 1, 1 - at.y * 2, 0, 1), loud);
}
@fragment fn paint(bar: Bar) -> @location(0) vec4f { return page.color * bar.loud; }`;

/**
 * The strength of each frequency in each column of the picture: a Fourier transform with a Hann window. Left and right go in as the two
 * halves of a complex number, so one transform does both. A sine at full scale has the power 1.
 * The steps go through storage buffers. With workgroup memory and barriers, the browser without a graphics card compiles for 30 seconds.
 */
export const SIZE = 4096; // a power of 4
export const TRANSFORM = /* wgsl */ `
const SIZE = ${SIZE}u;
const PI = 3.14159265;
struct Place { from_sample: f32, per_column: f32, window: f32, first: u32 }
@group(0) @binding(0) var<uniform> place: Place;
@group(0) @binding(1) var<storage, read> samples: array<vec2f>;
@group(0) @binding(2) var<storage, read> before: array<vec2f>;
@group(0) @binding(3) var<storage, read_write> after: array<vec2f>;
@group(0) @binding(4) var<storage, read_write> power: array<f32>;
@group(0) @binding(5) var<uniform> span: vec4u;

// A window shorter than SIZE has silence behind it: the picture gets sharper in time and stays as fine in pitch.
@compute @workgroup_size(64) fn load(@builtin(global_invocation_id) id: vec3u) {
  let at = i32(place.from_sample + (f32(id.y) + 0.5) * place.per_column - place.window / 2) + i32(id.x);
  var sample = vec2f(0);
  if (f32(id.x) < place.window && at >= 0 && at < i32(arrayLength(&samples))) {
    sample = samples[at] * (0.5 - 0.5 * cos(2 * PI * f32(id.x) / place.window));
  }
  after[id.y * SIZE + id.x] = sample;
}

fn turned(z: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(z.x * c - z.y * s, z.x * s + z.y * c);
}
// One step of the transform (Stockham, four values at once). The span is 1, 4, 16, …
@compute @workgroup_size(64) fn combine(@builtin(global_invocation_id) id: vec3u) {
  let row = id.y * SIZE;
  let within = id.x % span.x;
  let angle = -PI / 2 * f32(within) / f32(span.x);
  let first = before[row + id.x];
  let second = turned(before[row + id.x + SIZE / 4], angle);
  let third = turned(before[row + id.x + SIZE / 2], angle * 2);
  let fourth = turned(before[row + id.x + SIZE / 4 * 3], angle * 3);
  let even = first + third;
  let even_away = first - third;
  let odd = second + fourth;
  let odd_away = vec2f(second.y - fourth.y, fourth.x - second.x);
  let to = row + (id.x - within) * 4 + within;
  after[to] = even + odd;
  after[to + span.x] = even_away + odd_away;
  after[to + span.x * 2] = even - odd;
  after[to + span.x * 3] = even_away - odd_away;
}

@compute @workgroup_size(64) fn measure(@builtin(global_invocation_id) id: vec3u) {
  let z = before[id.y * SIZE + id.x];
  let mirror = before[id.y * SIZE + (SIZE - id.x) % SIZE];
  let now = (dot(z, z) + dot(mirror, mirror)) / 4 / pow(place.window / 4, 2);
  let at = id.y * SIZE / 2 + id.x;
  power[at] = select(max(power[at], now), now, place.first == 1);
}`;

/** Colours the powers. The height goes over pitch, the same for each octave. */
export const PICTURE = /* wgsl */ `
const FLOOR = -80.0; // dB: the colour of the plate
struct Look { quiet: vec4f, middle: vec4f, loud: vec4f, low: f32, high: f32, tall: f32, wide: f32, columns: f32, seconds: f32 }
@group(0) @binding(0) var<uniform> look: Look;
@group(0) @binding(1) var<storage, read> power: array<f32>;

@vertex fn place(@builtin(vertex_index) corner: u32) -> @builtin(position) vec4f {
  return vec4f(f32(corner & 1) * 4 - 1, f32(corner >> 1) * 4 - 1, 0, 1);
}
fn bin(row: f32) -> f32 { return look.low * pow(look.high / look.low, row / look.tall) * look.seconds; }

@fragment fn paint(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let row = look.tall - at.y;
  let from_bin = bin(row - 0.5);
  let column = u32(at.x / look.wide * look.columns) * ${SIZE / 2}u;
  let under = u32(from_bin);
  var strong = mix(power[column + under], power[column + under + 1], fract(from_bin));
  for (var b = u32(ceil(from_bin)); f32(b) < bin(row + 0.5); b++) { strong = max(strong, power[column + b]); }
  let level = clamp(1 - 10 * log2(strong + 1e-12) / log2(10.0) / FLOOR, 0, 1) * 2;
  return select(mix(look.quiet, look.middle, level), mix(look.middle, look.loud, level - 1), level > 1);
}`;
