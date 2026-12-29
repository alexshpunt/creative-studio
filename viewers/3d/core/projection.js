// Pictures as paint: they lie on a part as if they were thrown from the front, the side and so on. No UVs.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, SRGBColorSpace, Texture } from 'three/webgpu';
import { dot, mix, normalLocal, normalMap, positionLocal, texture, vec2, vec3 } from 'three/tsl';
import { input, relief } from './materials.js';

const GREY = vec3(0.2126, 0.7152, 0.0722); // how bright red, green and blue are

/** Loads a picture for a shader: `await picture(new URL('../assets/name/front.webp', import.meta.url))`. Without a browser it is one grey pixel.
 * `colors: false` reads numbers, such as a map of normals, as they are. */
export async function picture(url, { colors = true } = {}) {
  if (typeof Image === 'undefined') return Object.assign(new DataTexture(new Uint8Array([128, 128, 128, 255])), { needsUpdate: true });
  const image = Object.assign(new Image(), { src: String(url) });
  await image.decode().catch(() => { throw new Error(`picture: cannot open ${url}`); });
  return Object.assign(new Texture(image), { colorSpace: colors ? SRGBColorSpace : NoColorSpace, anisotropy: 8, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, needsUpdate: true });
}

/** The colour and the relief that tools/bake.py made for quads with `uv`: `const { color, normal } = await baked(new URL('../assets/name/hand', import.meta.url))`
 * reads hand-color.webp and hand-normal.webp. `deep` makes the relief stronger or weaker. */
export async function baked(url, { deep = 1 } = {}) {
  const [color, normal] = await Promise.all([picture(`${url}-color.webp`), picture(`${url}-normal.webp`, { colors: false })]);
  return { color: texture(color).rgb, normal: normalMap(texture(normal), vec2(deep, deep)) };
}

// Each view as the pictures of `reference` show it: the side the camera is on, and how a place in the box, from 0 to 1, lies in the picture.
const VIEWS = {
  front: [[0, 0, 1], (p) => vec2(p.x, p.y)], back: [[0, 0, -1], (p) => vec2(p.x.oneMinus(), p.y)],
  left: [[-1, 0, 0], (p) => vec2(p.z, p.y)], right: [[1, 0, 0], (p) => vec2(p.z.oneMinus(), p.y)],
  top: [[0, 1, 0], (p) => vec2(p.x, p.z.oneMinus())], bottom: [[0, -1, 0], (p) => vec2(p.x, p.z)],
};
const OTHER = { front: 'back', back: 'front', left: 'right', right: 'left', top: 'bottom', bottom: 'top' };

/** The colours of pictures that lie on a box in metres, `size` with the middle of its floor `at`, like a region of `reference`:
 * projected({ front, right }, { size: [0.34, 0.34, 0.34], at: [0, 1.5, 0] }). Each place takes the picture that it faces most; a side without a
 * picture can take that of the opposite side, mirrored. `sharp` is how short the change from one to the other is, and `favour` makes a view reach
 * further: { front: 3 }. `mirrored` names the pictures that also serve the opposite side. `blur` from 0 up takes smaller, softer copies of the
 * pictures. `place` and `facing` are the position and the normal. */
export function projected(pictures, { size, at = [0, 0, 0], sharp = 4, favour = {}, mirrored = Object.keys(pictures), blur = 0, place = positionLocal, facing = normalLocal }) {
  const spot = place.sub(vec3(at[0] - size[0] / 2, at[1], at[2] - size[2] / 2)).div(vec3(...size));
  let sum = vec3(0), all = input(1e-9);
  for (const [view, map] of Object.entries(pictures)) {
    if (!VIEWS[view]) throw new Error(`projected: no view "${view}": ${Object.keys(VIEWS).join(', ')}`);
    const [way, lie] = VIEWS[view], towards = dot(facing.normalize(), vec3(...way));
    const share = (mirrored.includes(view) && !pictures[OTHER[view]] ? towards.abs().max(0.05) : towards.max(0)).pow(input(sharp)).mul(input(favour[view] ?? 1));
    const shown = texture(map, lie(spot));
    sum = sum.add((blur ? shown.level(input(blur)) : shown).rgb.mul(share));
    all = all.add(share);
  }
  return sum.div(all);
}

/** Relief for `normal` from the small differences of brightness in projected pictures: dark pores, folds and hairs go in. `depth` is in metres;
 * differences wider than 2^`blur` pixels do not count, and `step` is as in relief(). The other options are those of projected(). */
export function engraved(pictures, { depth = 0.0004, blur = 4, step = 0.0003, ...lie }) {
  const bright = (place, level) => dot(projected(pictures, { ...lie, place, blur: level }), GREY);
  return relief((place) => bright(place, 0).div(bright(place, blur).max(0.01)).clamp(0, 2).mul(input(depth)), step);
}

/** Colours made stronger or weaker, brighter or darker: 1 changes nothing. */
export const graded = (color, { bright = 1, strong = 1 } = {}) => mix(vec3(dot(color, GREY)), color, input(strong)).max(0).mul(input(bright));
