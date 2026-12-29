// Materials: physical ones of Three.js, with patterns that are computed from the position in metres. No UVs; pictures as paint are in
// projection.js.
// Colours, roughness and all other inputs are numbers or nodes of TSL (three/tsl), so any of them can be a shader.
import { Color, MeshPhysicalNodeMaterial } from 'three/webgpu';
import {
  Fn, clamp, dFdx, dFdy, dot, float, mix, mx_fractal_noise_float, mx_worley_noise_float, normalLocal, normalView,
  positionLocal, positionView, sin, smoothstep, transformNormalToView, uniform, vec3,
} from 'three/tsl';

/** The time of the viewer in seconds, for shaders that move. Use it instead of `time` of TSL: pictures of a moment stay repeatable. */
export const clock = uniform(0);

// A number that is written into a shader makes a shader of its own, and the graphics card compiles each of them for seconds. As inputs, they
// let all parts of one kind share a shader, and a changed colour or size shows at once. Nodes pass through.
/** A number as an input of the shader. */
export const input = (number) => (number?.isNode ? number : uniform(number));
/** A colour as an input of the shader. */
export const tint = (color) => (color?.isNode ? color : uniform(new Color(color)));

/** A physical material. Every option of MeshPhysicalMaterial, as a value or as a node: pbr({ color: '#a33', roughness: noise }). */
export function pbr(options) {
  const made = new MeshPhysicalNodeMaterial();
  for (const [key, value] of Object.entries(options)) {
    if (value?.isNode) made[`${key}Node`] = value;
    else if (made[key]?.isColor) made[key].set(value);
    else if (key in made) made[key] = value;
    else throw new Error(`MeshPhysicalMaterial has no option "${key}"`);
  }
  return made;
}

// Patterns. `size` is the size of the largest feature in metres. The place defaults to the position in the part.

const spot = (place, size, seed) => vec3(place).div(input(size)).add(input(seed).mul(17.31));
/** Soft noise from about -1 to 1. */
export const noise = (size, { at = positionLocal, octaves = 4, seed = 0 } = {}) => mx_fractal_noise_float(spot(at, size, seed), octaves, 2, 0.5, 1);
/** Distance to the nearest of scattered points, 0 to about 1: cells, pits, pebbles. */
export const cells = (size, { at = positionLocal, seed = 0 } = {}) => mx_worley_noise_float(spot(at, size, seed));
/** 0 to 1 where `value` goes from `from` to `to`. */
export const ramp = (value, from, to) => smoothstep(input(from), input(to), value);

/** How round the surface is outwards, 0 on flat faces, 1 at a radius of `radius` metres or less. It finds bevels, where paint wears off. */
export const edges = Fn(([radius]) => {
  const [px, py, nx, ny] = [dFdx(positionView), dFdy(positionView), dFdx(normalView), dFdy(normalView)];
  const bent = dot(px, nx).add(dot(py, ny)).div(dot(px, px).add(dot(py, py)).max(1e-12));
  return clamp(bent.mul(radius), 0, 1);
});

/** Relief for `normal`: `height(place)` returns metres. `step` is the distance in which it is measured, about the size of the finest detail. */
export const relief = (height, step = 0.0005) => {
  const at = positionLocal, here = height(at), far = input(step);
  const slope = vec3(height(at.add(vec3(far, 0, 0))), height(at.add(vec3(0, far, 0))), height(at.add(vec3(0, 0, far)))).sub(here).div(far);
  return transformNormalToView(normalLocal.sub(slope.sub(normalLocal.mul(dot(slope, normalLocal)))).normalize());
};

/** Fine grain for `normal`, as cloth or leather has it up close: `size` wide and `deep` high, in metres, on top of the normal `on`. It goes where a pixel is
 * wider than the grain, so that it does not flicker from far away. */
export function grain(size, { deep = size * 0.05, on = normalView, octaves = 2, seed = 0 } = {}) {
  const pixel = dFdx(positionLocal).length().max(dFdy(positionLocal).length()), near = ramp(pixel.div(input(size)), 0.25, 0.8).oneMinus();
  return on.add(relief((at) => noise(size, { at, octaves, seed }).mul(input(deep)).mul(near), size * 0.2).sub(normalView)).normalize();
}

// Ready materials. Options change the look; `seed` makes two parts of one kind differ.

/** Bare metal with uneven polish and darker, rougher tarnish. `tarnish` from 0 to 1. */
export function metal({ color = '#b8b8b8', roughness = 0.28, tarnish = 0.3, stain = '#3a2c1c', size = 0.05, seed = 0, ...rest } = {}) {
  const dull = ramp(noise(size, { octaves: 5, seed }), 0.5 - tarnish, 0.9 - tarnish * 0.6).mul(edges(0.002).oneMinus());
  const streaks = noise(size / 6, { octaves: 3, seed: seed + 1 });
  return pbr({
    color: mix(tint(color), tint(stain), dull.mul(0.55)),
    metalness: float(1).sub(dull.mul(0.25)),
    roughness: clamp(input(roughness).add(streaks.mul(0.07)).add(dull.mul(0.35)), 0.04, 1),
    ...rest,
  });
}

/** Paint over metal. It chips at the edges first; `wear` from 0 to 1. */
export function painted({ color = '#8c2f24', under = '#8d8a85', roughness = 0.42, wear = 0.3, size = 0.02, seed = 0, ...rest } = {}) {
  const chips = noise(size, { octaves: 5, seed }), bare = ramp(chips.add(edges(0.002).mul(0.9)), 1.15 - wear, 1.2 - wear);
  const dirt = noise(size * 4, { seed: seed + 3 });
  return pbr({
    color: mix(tint(color).mul(dirt.mul(0.14).add(1)), tint(under), bare),
    metalness: bare,
    roughness: clamp(mix(input(roughness).add(dirt.mul(0.1)), 0.38, bare), 0.04, 1),
    ...rest,
  });
}

/** Wood with rings and pores along `axis`: 'x', 'y' or 'z', the long side of the plank. */
export function wood({ color = '#9a6a3c', dark = '#4d2e17', axis = 'x', roughness = 0.62, rings = 0.012, seed = 0, ...rest } = {}) {
  const along = { x: vec3(0.06, 1, 1), y: vec3(1, 0.06, 1), z: vec3(1, 1, 0.06) }[axis];
  const [bend, turns] = [input(rings * 1.6), input((2 * Math.PI) / rings)];
  const figure = (at) => {
    const place = at.mul(along), bent = noise(rings * 6, { at: place, octaves: 3, seed }).mul(bend);
    const across = { x: place.z.add(place.y.mul(0.35)), y: place.x.add(place.z.mul(0.35)), z: place.x.add(place.y.mul(0.35)) }[axis];
    return sin(across.add(bent).mul(turns)).mul(0.5).add(0.5);
  };
  const pores = (at) => ramp(noise(0.0016, { at: at.mul(along), octaves: 2, seed }), 0.15, 0.6);
  const ring = figure(positionLocal), pore = pores(positionLocal), patch = noise(0.15, { octaves: 2, seed: seed + 5 });
  return pbr({
    color: mix(tint(color), tint(dark), clamp(ring.pow(2).mul(0.5).add(pore.mul(0.35)).add(patch.mul(0.18)), 0, 1)),
    roughness: clamp(input(roughness).add(pore.mul(0.2)).sub(ring.mul(0.08)), 0.04, 1),
    normal: relief((at) => pores(at).mul(-0.00012).add(figure(at).mul(0.00008)), 0.0004),
    ...rest,
  });
}

/** Clear glass that bends what is behind it. `thickness` is in metres. */
export const glass = ({ color = '#ffffff', roughness = 0.02, thickness = 0.003, ...rest } = {}) =>
  pbr({ color, roughness, thickness, metalness: 0, transmission: 1, ior: 1.5, ...rest });

/** Stone or concrete with pits. `size` is the size of the large patches. */
export function stone({ color = '#8b8780', dark = '#5d5a55', roughness = 0.88, size = 0.12, pits = 0.006, seed = 0, ...rest } = {}) {
  const hole = (at) => ramp(cells(pits, { at, seed }), 0, 0.35).oneMinus();
  const patch = noise(size, { octaves: 6, seed });
  return pbr({
    color: mix(tint(color), tint(dark), clamp(patch.mul(0.6).add(0.35).add(hole(positionLocal).mul(0.3)), 0, 1)),
    roughness: clamp(input(roughness).add(patch.mul(0.08)), 0.04, 1),
    normal: relief((at) => noise(pits * 2, { at, octaves: 4, seed }).mul(input(pits * 0.06)).sub(hole(at).mul(input(pits * 0.08))), pits * 0.1),
    ...rest,
  });
}

/** Plastic, rubber, lacquer: one colour with a fine uneven gloss. */
export function plastic({ color = '#2b2d30', roughness = 0.4, size = 0.03, seed = 0, ...rest } = {}) {
  const uneven = noise(size, { octaves: 5, seed });
  return pbr({ color, metalness: 0, roughness: clamp(input(roughness).add(uneven.mul(0.08)), 0.04, 1), ...rest });
}

/** Woven or knitted cloth: threads up close, and light in the fibres along the outline. `thread` is the size of the weave in metres, `sheen` how much light the
 * fibres catch. `normal` are the folds, such as those of `baked`. */
export const cloth = ({ color = '#3a3b3f', normal = normalView, roughness = 0.8, thread = 0.0012, sheen = 0.4, seed = 0, ...rest } = {}) =>
  pbr({ color: tint(color), normal: grain(thread, { on: normal, seed }), roughness, sheen, sheenRoughness: 0.45, sheenColor: '#8a8f99', ...rest });

/** Light without shading, brighter than white when `strength` is over 1, so it blooms. */
export const glow = ({ color = '#ffb45e', strength = 4, ...rest } = {}) =>
  pbr({ color: '#000000', roughness: 1, emissive: tint(color).mul(input(strength)), ...rest });
