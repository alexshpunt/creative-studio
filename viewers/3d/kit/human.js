// Parts of people as quads, in metres, facing +z. Bodies differ by numbers, so every size is an option.
import { bar, ring, skin, spin } from 'llm-3d';

/** An eyeball at the origin that looks to +z, with the tags `white`, `iris` and `pupil`. */
export function eyeball({ radius = 0.0125, iris = 27, pupil = 11 } = {}) {
  const angles = [165, 130, 100, 70, 45, iris + 1, iris, pupil + 1, pupil], at = (angle) => (angle * Math.PI) / 180;
  const rings = angles.map((angle) => ring({ axis: 'z', at: [0, 0, radius * Math.cos(at(angle))], size: [2 * radius * Math.sin(at(angle)), 2 * radius * Math.sin(at(angle)), 0], count: 24 }));
  return skin(rings, { caps: 'both', tag: (row) => (angles[row + 1] < pupil + 1 ? 'pupil' : angles[row + 1] < iris + 1 ? 'iris' : 'white') }).move((p) => p.map((n) => (n * radius) / Math.hypot(...p))); // the pupil is round too
}

/** A flat left hand along +x, palm down, thumb to the front. `wrist`, `knuckles` and the tips are places on x; a finger is [z at its root, x and z of its
 * tip], from the little one on; `thumb` is the [x, z] of its tip. */
export function hand({ y, wrist, knuckles, back, front, thick = 0.03, fingers, thumb }) {
  const along = (t) => wrist + (knuckles - wrist) * t, palm = (t, tall, z, lift = 0) => bar({ x: along(t), y: [y + lift - tall / 2, y + lift + tall / 2], z });
  const [low, high] = [back, front], narrow = (high - low) * 0.18, wide = (high - low) / 8;
  let shape = skin([
    palm(-0.45, 0.044, [low + narrow, high - narrow]), palm(0, 0.043, [low + narrow, high - narrow]), palm(0.2, 0.043, [low + narrow * 0.6, high - narrow * 0.2]), palm(0.42, 0.042, [low, high + 0.004], -0.001),
    palm(0.66, 0.036, [low, high + 0.002], 0.001), palm(0.85, thick, [low, high], 0.001), palm(1, thick * 0.8, [low, high], 0.001),
  ], { tag: 'skin', caps: 'both' });

  for (const [k, [tip, z]] of fingers.entries()) {
    const start = low + wide * (2 * k + 1), long = tip - knuckles, step = (part, scale, drop = 0) => ({ by: [long * part, -drop, (z - start) * part], scale });
    shape = shape.push(({ center, normal }) => normal[0] > 0.8 && center[0] > along(0.95) && Math.abs(center[2] - start) < wide, [
      step(0.06, [1, 0.98, 0.86]), step(0.34, [1, 0.88, 0.98]), step(0.06, [1, 1.05, 1.04]), step(0.24, [1, 0.9, 0.94]), step(0.05, [1, 1.03, 1.02]), step(0.17, [1, 0.86, 0.94], 0.001), step(0.08, [1, 0.6, 0.68]),
    ]);
  }

  const root = [along(0.2), along(0.66)], [tipX, tipZ] = thumb, from = [(root[0] + root[1]) / 2, high], way = [tipX - from[0], tipZ - from[1]];
  shape = shape.push(({ center, normal }) => normal[2] > 0.6 && center[0] > root[0] && center[0] < root[1], [
    { by: [way[0] * 0.2, -0.003, way[1] * 0.55 + 0.006], scale: [0.85, 0.8, 1], turn: spin('y', 32) }, { by: [way[0] * 0.3, -0.002, way[1] * 0.35 + 0.002], scale: [0.85, 0.85, 0.85], turn: spin('y', 30) },
    { by: [way[0] * 0.3, 0, way[1] * 0.05], scale: 0.95, turn: spin('y', 14) }, { by: [way[0] * 0.17, 0, -0.003], scale: 0.85 }, { by: [way[0] * 0.05, 0, -0.001], scale: 0.6 },
  ]);
  return shape.smooth(2);
}
