// The WGSL that every shader layer and filter can call without an import. `size` is the picture, `pixel` the size of one pixel in units.

export const COLOR = /* wgsl */ `
// mixColor goes through OKLab like mix() in color.js.
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
fn toLinear(color: vec3f) -> vec3f { let s = max(color, vec3f(0)); return mix(s / 12.92, pow((s + 0.055) / 1.055, vec3f(2.4)), step(vec3f(0.04045), s)); }
fn toGamma(c: vec3f) -> vec3f { return mix(c * 12.92, 1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, step(vec3f(0.0031308), c)); }
fn toOklab(color: vec3f) -> vec3f {
  let q = pow(mat3x3f(0.4122214708, 0.2119034982, 0.0883024619, 0.5363325363, 0.6806995451, 0.2817188376, 0.0514459929, 0.1073969566, 0.6299787005) * toLinear(color), vec3f(1.0 / 3.0));
  return mat3x3f(0.2104542553, 1.9779984951, 0.0259040371, 0.7936177850, -2.4285922050, 0.7827717662, -0.0040720468, 0.4505937099, -0.8086757660) * q;
}
fn fromOklab(c: vec3f) -> vec3f {
  let k = mat3x3f(1.0, 1.0, 1.0, 0.3963377774, -0.1055613458, -0.0894841775, 0.2158037573, -0.0638541728, -1.2914855480) * c;
  let q = max(mat3x3f(4.0767416621, -1.2684380046, -0.0041960863, -3.3077115913, 2.6097574011, -0.7034186147, 0.2309699292, -0.3413193965, 1.7076147010) * (k * k * k), vec3f(0));
  return toGamma(q);
}
fn mixColor(a: vec3f, b: vec3f, t: f32) -> vec3f { return fromOklab(mix(toOklab(a), toOklab(b), clamp(t, 0.0, 1.0))); }
// The same colour a little lighter (light, -1..1) and more vivid (vivid, 1 is unchanged), like shift() in color.js.
fn shiftColor(c: vec3f, light: f32, vivid: f32) -> vec3f { let k = toOklab(c); return clamp(fromOklab(vec3f(clamp(k.x + light, 0.0, 1.0), k.yz * vivid)), vec3f(0), vec3f(1)); }
// Paints that are stirred together, like mixPigment() in color.js: blue and yellow give green.
fn absorbed_(c: vec3f) -> vec3f { let r = clamp(toLinear(c), vec3f(0.004), vec3f(0.996)); return (1.0 - r) * (1.0 - r) / (2.0 * r); }
fn mixPigment(a: vec3f, b: vec3f, t: f32) -> vec3f { let k = mix(absorbed_(a), absorbed_(b), t); return toGamma(1.0 + k - sqrt(k * k + 2.0 * k)); }
`;

export const LIBRARY = /* wgsl */ `${COLOR}
const PI = 3.14159265;

// Chance and noise. Noise is about -1..1 and has waves of about 1 unit: divide p by the size that you want.
fn hash(p: vec2f) -> f32 { var q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
fn hash2(p: vec2f) -> vec2f { var q = fract(p.xyx * vec3f(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
fn corner_(i: vec2f, f: vec2f, o: vec2f) -> f32 { return dot(hash2(i + o) * 2.0 - 1.0, f - o); }
fn noise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return 1.4 * mix(mix(corner_(i, f, vec2f(0, 0)), corner_(i, f, vec2f(1, 0)), u.x), mix(corner_(i, f, vec2f(0, 1)), corner_(i, f, vec2f(1, 1)), u.x), u.y);
}
fn fbm(at: vec2f, octaves: i32) -> f32 {
  var p = at; var sum = 0.0; var weight = 0.5;
  for (var i = 0; i < octaves; i++) { sum += weight * noise(p); p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p + 17.3; weight *= 0.5; }
  return sum;
}
// Sharp crests, 0..1: rock, mountains, folds.
fn ridges(at: vec2f, octaves: i32) -> f32 {
  var p = at; var sum = 0.0; var weight = 0.5; var last = 1.0;
  for (var i = 0; i < octaves; i++) { let n = square(1.0 - abs(noise(p))); sum += weight * n * last; last = n; p = mat2x2f(1.6, 1.2, -1.2, 1.6) * p + 9.1; weight *= 0.5; }
  return sum;
}
// The nearest cell: x is the distance to its point, y to its border, z a number 0..1 that is its own.
fn cells(p: vec2f) -> vec3f {
  let i = floor(p); var near = 9.0; var second = 9.0; var id = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let c = i + vec2f(f32(x), f32(y)); let d = length(c + hash2(c) - p);
    if (d < near) { second = near; near = d; id = hash(c + 7.7); } else { second = min(second, d); }
  } }
  return vec3f(near, second - near, id);
}

// Shapes as signed distances in units: negative inside. cover() turns one into a sharp edge, soft() into a faded one.
fn circle(p: vec2f, at: vec2f, r: f32) -> f32 { return length(p - at) - r; }
fn box(p: vec2f, at: vec2f, halfSize: vec2f, r: f32) -> f32 { let q = abs(p - at) - halfSize + r; return length(max(q, vec2f(0))) + min(max(q.x, q.y), 0.0) - r; }
fn segment(p: vec2f, a: vec2f, b: vec2f) -> f32 { let q = p - a; let d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }
fn join(a: f32, b: f32, k: f32) -> f32 { let h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
fn cover(d: f32) -> f32 { return clamp(0.5 - d / pixel, 0.0, 1.0); }
fn soft(d: f32, width: f32) -> f32 { return 1.0 - smoothstep(-width * 0.5, width * 0.5, d); }
fn turn(p: vec2f, degrees: f32) -> vec2f { let a = radians(degrees); return mat2x2f(cos(a), sin(a), -sin(a), cos(a)) * p; }
fn remap(v: f32, a: f32, b: f32) -> f32 { return clamp((v - a) / (b - a), 0.0, 1.0); }
fn square(v: f32) -> f32 { return v * v; } // pow() of a negative number is not a number
`;
