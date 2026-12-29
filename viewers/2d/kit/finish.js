/**
 * The last layer of a painting: light bleeds softly out of the bright places, the corners go darker, and the weave of a canvas shows.
 *   bloom, vignette, weave   strengths, 0 turns one off
 */
export function finish(art, name, { bloom = 0.25, vignette = 0.3, weave = 0.05 } = {}) {
  art.shader(name, {
    uses: ['below'],
    values: { bloom, vignette, weave },
    code: /* wgsl */ `
fn paint(p: vec2f) -> vec4f {
  var color = below(p).rgb; var light = vec3f(0); let start = hash(p) * 6.283;
  for (var i = 0; i < 40; i++) { // a spiral of samples, a little different in every pixel
    let r = sqrt((f32(i) + 0.5) / 40.0) * 46.0; let a = f32(i) * 2.39996 + start;
    let c = below(clamp(p + r * vec2f(cos(a), sin(a)), vec2f(0), size)).rgb;
    light += c * smoothstep(0.62, 1.0, luma(c)) / 40.0;
  }
  color += light * bloom * (1.0 - color);
  let q = p / size - 0.5;
  color *= 1.0 - vignette * smoothstep(0.25, 0.8, length(q * vec2f(1.05, 1.15)));
  let thread = p / 2.6;
  let cloth = sin(thread.x * PI) * 0.5 + sin(thread.y * PI) * 0.5 + 0.8 * noise(p / 3.0);
  color *= 1.0 + weave * cloth * (0.6 - 0.3 * luma(color));
  return vec4f(color, 1.0);
}`,
  });
}
