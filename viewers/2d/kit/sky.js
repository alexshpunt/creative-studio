/**
 * A sky with cumulus clouds that a low sun lights from the side. Fills the whole picture; the sea can mirror it.
 *   horizon  height of the horizon; `sun` the point of the sun, which may lie under it
 *   colors   { top, middle, low, sun, lit, shade }: three heights of the sky, the glow, and the two sides of a cloud
 *   amount   0..1, how much of the sky has clouds; `drift` shifts them until the shapes please
 */
export function cloudySky(art, name, { horizon, sun, colors, amount = 0.5, drift = [0, 0], ...options }) {
  art.shader(name, {
    ...options,
    values: { horizon, sun, amount, drift, topColor: colors.top, middleColor: colors.middle, lowColor: colors.low, sunColor: colors.sun, litColor: colors.lit, shadeColor: colors.shade },
    code: /* wgsl */ `
fn cloud(p: vec2f) -> f32 {
  let h = p.y / horizon; // clouds get flat and small towards the horizon
  var q = (p + drift) / mix(vec2f(430.0, 250.0), vec2f(300.0, 70.0), h * h);
  q += 0.35 * vec2f(fbm(q * 1.7 + 3.1, 3), fbm(q * 1.7 + 8.4, 3));
  var puffs = 0.0; var w = 0.5; var r = q * 2.2;
  for (var i = 0; i < 4; i++) { puffs += w * (1.0 - cells(r).x); r = r * 2.1 + 5.3; w *= 0.5; }
  return fbm(q, 4) * 1.5 + puffs * 0.75 + amount - 0.95;
}
fn paint(p: vec2f) -> vec4f {
  let h = clamp(p.y / horizon, 0.0, 1.0);
  var sky = mixColor(topColor, middleColor, smoothstep(0.0, 0.62, h));
  sky = mixColor(sky, lowColor, smoothstep(0.5, 1.0, h));
  let glow = exp(-length((p - sun) / vec2f(1.7, 1.0)) / 190.0);
  sky = mixColor(sky, sunColor, glow);

  let light = normalize(sun - p) * 34.0;
  let d = cloud(p); let body = smoothstep(0.0, 0.16, d);
  let shine = remap(d - cloud(p + light) + 0.25 * (0.3 - d), -0.14, 0.2);
  var tone = mixColor(shadeColor, litColor, shine);
  tone = mixColor(tone, sunColor, glow * 0.7);
  tone = mixColor(tone, sky, 0.15 + 0.5 * h * h); // air between us and the far clouds
  return vec4f(mixColor(sky, tone, body * 0.95), 1.0);
}`,
  });
}
