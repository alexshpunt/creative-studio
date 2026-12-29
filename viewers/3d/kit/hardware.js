// Small metal things: knobs, slots for air.
import { around, box, cut, cylinder, metal, part, sphere } from 'llm-3d';

/** A round knob with a knurled side, such as a filler cap. */
export function knob({ radius = 0.012, height = 0.01, teeth = 28, material = metal({ color: '#c39a4e' }), ...where } = {}) {
  const groove = cylinder(radius * 0.09, height * 2, { segments: 8 }).translate(radius, -height / 2, 0);
  return part(cut(cylinder(radius, height, { bevel: height * 0.18 }), around(teeth, (angle) => groove.rotate(0, angle, 0))), material, { name: 'knob', ...where });
}

/** Tools for `cut`: a ring of upright slots with round ends through a wall of `radius` at the height `y`. */
export function slots({ count, radius, y, width, height, depth = radius * 0.6 }) {
  const end = sphere(width / 2, { segments: 16 }).scale([1, 1, depth / width]);
  const slot = box([width, height - width, depth]).add(end).add(end.translate(0, height - width, 0));
  return around(count, (angle) => slot.translate(0, y + width / 2, radius).rotate(0, angle, 0));
}
