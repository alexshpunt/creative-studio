// A glossy iris with its pupil: the light goes in at the glint and gathers on the opposite side.

/**
 * art, name, and:
 *   at, r       the middle and the radius
 *   color       of the iris; `light` where the light gathers, `dark` at the border and under the lid
 *   pupil       its radius as a part of `r`, `gaze` how far it sits from the middle, [dx, dy] as parts of `r`
 *   haze        how soft the edge of the pupil is, as a part of `r`
 *   glint       the middle of the reflection of the window, `shine` its radius as a part of `r`
 *   fibres      how much the threads of the iris show, 0..1
 *   lid         how much the upper lid shades it, 0..1
 * Give `clip` the layer with the white of the eye.
 */
export function iris(art, name, { at, r, color, light, dark, pupil = 0.45, gaze = [0, 0], haze = 0.12, glint, shine = 0.27, fibres = 0.3, lid = 0.7, ...options }) {
  art.shader(name, {
    ...options, values: { at, r, color, light, dark, pupil, gaze, haze, glint, shine, fibres, lid },
    code: /* wgsl */ `
fn paint(p: vec2f) -> vec4f {
  let q = (p - at) / r; let d = length(q); let a = cover((d - 1.0) * r);
  if (a <= 0.0) { return vec4f(0); }
  let away = -normalize(glint - at); let angle = atan2(q.y, q.x);
  let gathered = smoothstep(-0.1, 1.0, dot(q, away)) * smoothstep(0.25, 0.62, d) * smoothstep(1.0, 0.72, d);
  let thread = noise(vec2f(cos(angle), sin(angle)) * 9.0 + 3.0) * smoothstep(0.3, 0.6, d) * smoothstep(1.0, 0.8, d);
  var c = mixColor(color, light, gathered); c = shiftColor(c, 0.12 * fibres * thread, 1.0);
  c = mixColor(c, dark, 0.8 * smoothstep(0.7, 1.0, d));                 // the border
  c = mixColor(c, dark, lid * smoothstep(0.4, -0.6, q.y));            // under the lid
  c = mixColor(c, dark * 0.35, smoothstep(pupil + haze, pupil - haze, length(q - gaze)));
  let window = length((p - glint) / r) / shine;
  c = 1.0 - (1.0 - c) * (1.0 - color * 0.7 * exp(-1.2 * window * window)); // it glows around the reflection
  c = mix(c, vec3f(1), smoothstep(1.12, 0.88, window));
  return vec4f(c, a);
}`,
  });
}
