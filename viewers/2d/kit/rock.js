/**
 * Turns the silhouette `land` (a layer) into a rock face with cracks, lit from the side, with turf on its upper edge.
 *   light    direction to the light, [x, y] with y down
 *   colors   { lit, shade, turf, turfShade }
 *   turf     thickness of the turf in units, 0 for bare rock
 *   grain    width of a block of rock
 */
export function rockFace(art, name, { land, light, colors, turf = 24, grain = 90, ...options }) {
  art.shader(name, {
    ...options,
    uses: [land],
    values: { light, turf, grain, lit: colors.lit, shade: colors.shade, turfLit: colors.turf, turfShade: colors.turfShade },
    code: /* wgsl */ `
fn relief(p: vec2f) -> f32 {
  let q = p + 22.0 * vec2f(fbm(p / 70.0, 3), fbm(p / 70.0 + 31.0, 3));
  let block = cells(q / vec2f(grain, grain * 1.9)); let chip = cells(q / vec2f(grain * 0.38, grain * 0.6));
  return 26.0 * smoothstep(0.0, 0.35, block.y) + 22.0 * block.z + 8.0 * smoothstep(0.0, 0.3, chip.y) + 7.0 * chip.z + 16.0 * fbm(p / 46.0, 4);
}
fn paint(p: vec2f) -> vec4f {
  let solid = ${land}(p).a;
  if (solid == 0.0) { return vec4f(0); }
  let h = relief(p); let e = 5.0;
  let normal = normalize(vec3f(h - relief(p + vec2f(e, 0.0)), h - relief(p + vec2f(0.0, e)), 6.0));
  let sun = max(dot(normal, normalize(vec3f(light, 0.45))), 0.0);
  let open = 1.0 - ${land}(p + normalize(light) * 60.0).a * 0.35;     // rock towards the light keeps it away
  var color = mixColor(shade, lit, smoothstep(0.15, 0.95, sun) * open);
  color *= 0.72 + 0.28 * smoothstep(-6.0, 30.0, h);

  let edge = turf * (0.7 + 0.9 * noise(p / 34.0) + 0.5 * noise(p / 9.0));
  let grass = select(0.0, 1.0 - smoothstep(0.3, 0.7, ${land}(p - vec2f(0.0, max(edge, 2.0))).a), turf > 0.0);
  let green = mixColor(turfShade, turfLit, 0.45 + 0.6 * noise(p / vec2f(60.0, 14.0)) + 0.3 * light.x * noise(p / 20.0));
  return vec4f(mixColor(color, green, grass), solid);
}`,
  });
}
