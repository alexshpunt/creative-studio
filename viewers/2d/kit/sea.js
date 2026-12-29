/**
 * A sea under a horizon that mirrors the layer `sky` in its waves, with the path of light under the sun.
 *   deep     colour of the water where it does not mirror
 *   glitter  colour of the light on the crests
 *   swell    size of the waves, 1 is a calm evening
 */
export function sea(art, name, { sky, horizon, sun, deep, glitter, swell = 1, ...options }) {
  art.shader(name, {
    ...options,
    uses: [sky],
    values: { horizon, sun, deep, glitter, swell },
    code: /* wgsl */ `
fn paint(p: vec2f) -> vec4f {
  let y = p.y - horizon;
  if (y < 0.0) { return vec4f(0); }
  let near = y / (size.y - horizon);                                              // 0 at the horizon, 1 at the viewer
  let plane = vec2f((p.x - size.x * 0.5) / (y + 26.0), 60.0 / (y + 26.0)) * 7.0;  // the surface seen from above
  let wave = fbm(vec2f(plane.x * 0.55, plane.y * 5.0), 4) + 0.5 * noise(vec2f(plane.x * 1.7, plane.y * 13.0));
  let slope = wave * swell;

  let mirror = vec2f(p.x + slope * 60.0 * near, horizon - y * 0.9 - abs(slope) * 190.0 * (0.25 + near));
  let image = ${sky}(clamp(mirror, vec2f(2.0), size - 2.0)).rgb;
  let reflects = mix(0.85, 0.32, smoothstep(0.0, 0.9, near)) + slope * 0.35;
  var color = mixColor(deep, image * vec3f(0.9, 0.9, 0.98), reflects);
  color *= 1.0 - 0.25 * smoothstep(0.1, 0.55, -slope);                            // the back of a wave is dark

  let path = exp(-square((p.x - sun.x) / (40.0 + y * 0.55)));
  let spark = smoothstep(0.12, 0.42, slope + 0.22 * path) * path;
  color = mixColor(color, glitter, spark * mix(0.95, 0.6, near));
  return vec4f(color, cover(-y));
}`,
  });
}
