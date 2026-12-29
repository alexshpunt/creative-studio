// Filters change a finished layer. A filter is a shader pass, or a list of them, with the same `fn paint(p: vec2f) -> vec4f` as a shader layer;
// `layer(p)` is the layer before the filter. A scene can write its own: `filters: [{ code, values }]`.

const BLUR = /* wgsl */ `
fn paint(p: vec2f) -> vec4f {
  var sum = vec4f(0); var total = 0.0;
  for (var i = -16; i <= 16; i++) {
    let x = f32(i) / 16.0; let w = exp(-4.5 * x * x);
    let c = layer(p + way * x * 2.0);
    sum += vec4f(c.rgb * c.a, c.a) * w; total += w;
  }
  return vec4f(sum.rgb / max(sum.a, 1e-6), sum.a / total);
}`;

/** Gaussian blur, `radius` in units. Up to about 40 it is smooth, above that it shows steps: chain two. */
export const blur = (radius) => [{ code: BLUR, values: { way: [radius, 0] } }, { code: BLUR, values: { way: [0, radius] } }];

/** Moves the paint by noise, so that clean vector edges get worn: `amount` is how far, `grain` the length of a wave. */
export const roughen = (amount, grain = 12) => ({
  values: { amount, grain },
  code: /* wgsl */ `fn paint(p: vec2f) -> vec4f { return layer(p + amount * vec2f(fbm(p / grain, 3), fbm(p / grain + 41.0, 3))); }`,
});
