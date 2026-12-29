// A flame of a candle or an oil lamp, with its own shader: it sways, and its colour goes from blue over white to orange.
import { PointLight } from 'three/webgpu';
import { color, float, mix, positionLocal, smoothstep, vec3 } from 'three/tsl';
import { clock, glow, group, lathe, noise, part, smooth } from 'llm-3d';

/** `power` is the light on the things around it, in candela. The scene needs `animated: true`. */
export function flame({ height = 0.045, power = 0.12, strength = 5, ...where } = {}) {
  const width = height * 0.2, up = positionLocal.y.div(height);
  const outline = smooth([[width * 0.35, 0], [width, height * 0.24], [width * 0.72, height * 0.55], [width * 0.22, height * 0.86], [0.0001, height]], { count: 40 });

  const sway = (seed) => noise(1, { at: vec3(float(seed), clock.mul(1.7).sub(up.mul(0.9)), 0), octaves: 2 }).mul(up.pow(2)).mul(width * 1.1);
  const heat = mix(mix(color('#2348ff').mul(0.25), color('#ffd9a0'), smoothstep(0.02, 0.3, up)), color('#ff7a1c'), smoothstep(0.5, 1, up));
  const body = part(lathe(outline, { segments: 24 }), glow({ color: heat, strength, position: positionLocal.add(vec3(sway(3), 0, sway(8))) }), { name: 'flame' });
  body.castShadow = body.receiveShadow = false;

  const light = new PointLight('#ffa95c', power);
  light.position.y = height * 0.5;
  return group({ name: 'fire', ...where }, body, light);
}
