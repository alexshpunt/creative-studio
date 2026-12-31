// How a layer mixes with the picture under it. `b` is the colour below, `s` the colour of the layer, `a` its alpha.
import { COLOR } from './wgsl.js';

const MIX = {
  normal: 's', multiply: 'b * s', screen: 'b + s - b * s', add: 'b + s', subtract: 'b - s', darken: 'min(b, s)', lighten: 'max(b, s)', difference: 'abs(b - s)',
  overlay: 'strong(s, b)', hard: 'strong(b, s)', soft: '(1.0 - 2.0 * s) * b * b + 2.0 * s * b',
  dodge: 'b / max(1.0 - s, vec3f(1e-3))', burn: '1.0 - (1.0 - b) / max(s, vec3f(1e-3))',
  color: 'withLight(s, light(b))', luminosity: 'withLight(b, light(s))', // one gives hue and vividness, the other only light and dark
};
export const BLENDS = [...Object.keys(MIX), 'pigment'];
/** The grey that changes nothing with a blend mode. The other modes always show their colour. */
export const NEUTRAL = { multiply: 1, darken: 1, burn: 1, screen: 0, add: 0, subtract: 0, lighten: 0, difference: 0, dodge: 0, overlay: 0.5, hard: 0.5, soft: 0.5 };

/** The shader that lays a layer on the picture. */
export const blendCode = (blend) => /* wgsl */ `${COLOR}
@group(0) @binding(0) var<uniform> plan: vec4f; // opacity, 1 if the layer is clipped
@group(0) @binding(2) var under: texture_2d<f32>;
@group(0) @binding(3) var layer: texture_2d<f32>;
@group(0) @binding(4) var stencil: texture_2d<f32>;
fn strong(b: vec3f, s: vec3f) -> vec3f { return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(vec3f(0.5), s)); }
fn light(c: vec3f) -> f32 { return dot(c, vec3f(0.3, 0.59, 0.11)); }
fn withLight(c: vec3f, wanted: f32) -> vec3f { // keeps the hue when a channel would leave 0..1
  let k = c + wanted - light(c); let low = min(k.r, min(k.g, k.b)); let high = max(k.r, max(k.g, k.b));
  var out = k;
  if (low < 0.0) { out = wanted + (out - wanted) * wanted / (wanted - low); }
  if (high > 1.0) { out = wanted + (out - wanted) * (1.0 - wanted) / (high - wanted); }
  return out;
}
@fragment fn main(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let at = vec2i(position.xy); let u = textureLoad(under, at, 0);
  let l = textureLoad(layer, at, 0) * plan.x * select(1.0, textureLoad(stencil, at, 0).a, plan.y > 0.0);
  let b = u.rgb / max(u.a, 1e-6); let s = l.rgb / max(l.a, 1e-6); let a = l.a;
  ${blend === 'pigment' ? 'let both = mixPigment(b, s, a);' : `let both = mix(b, clamp(${MIX[blend]}, vec3f(0), vec3f(1)), a);`}
  return vec4f(l.rgb * (1.0 - u.a) + u.a * both, a + u.a * (1.0 - a));
}`;
