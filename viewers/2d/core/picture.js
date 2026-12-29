// What the files of a scene fill: a list of named layers, from the back to the front. It only describes them; `render.js` makes the pixels.
import { BLENDS } from './blend.js';

const OPTIONS = ['uses', 'blend', 'opacity', 'clip', 'filters', 'visible'];
const RESERVED = ['below', 'layer'];

/**
 * Options of every layer:
 *   uses     names of the layers that it reads; 'below' is everything painted so far
 *   blend    one of BLENDS
 *   opacity  0..1
 *   clip     name of a layer: this one shows only where that one has paint
 *   filters  from `filters.js`, one after another
 *   visible  false for a helper that others only read or clip to
 */
export class Picture {
  layers = [];

  constructor({ size, seed = 1 }) {
    this.size = size;
    this.seed = seed;
  }

  /**
   * A fragment shader. `code` holds `fn paint(p: vec2f) -> vec4f` in WGSL: p is the point in picture units with y down, the answer is sRGB with alpha.
   * `values` become variables: a number, a colour, a point, a list of numbers or a list of points. Every layer in `uses` is a function `name(p)`.
   */
  shader(name, { code, values = {}, ...options }) {
    if (!/fn\s+paint\s*\(/.test(code ?? '')) throw new Error(`Layer "${name}": the code needs a function fn paint(p: vec2f) -> vec4f`);
    this.#add(name, 'shader', { code, values }, options);
  }

  /** Canvas2D: `draw(c, { rng, read, size })`. The units are those of the picture at every scale. */
  draw(name, draw, options = {}) {
    this.#add(name, 'draw', { draw }, options);
  }

  /** Brush strokes: `paint(brush, { rng, read, size })`, where `brush(points, options)` lays one stroke. See `brush.js`. */
  strokes(name, paint, options = {}) {
    this.#add(name, 'strokes', { paint }, options);
  }

  /**
   * Paints the layer `source` again with a brush, from large strokes to small ones. See `repaint.js`.
   *   sizes    widths of the brushes, the largest first
   *   length   of a stroke, in widths
   *   angle    direction in degrees, or a function of (x, y); without it strokes follow the edges, and `calm` where there are none
   *   detail   0..1: how small a difference still gets a small stroke
   *   unrest   how much the colours of the strokes differ in lightness
   *   inside   function of (x, y), to leave out a part
   *   alpha, dry, texture, pressure   as in `brush.js`
   */
  repaint(name, source, { sizes = [48, 24, 12], length = 5, angle, calm = 0, detail = 0.6, unrest = 0.03, inside = () => true, alpha = 1, dry = 0.25, texture = 0.1, pressure = 'taper', ...options } = {}) {
    this.#add(name, 'repaint', { options: { sizes, length, angle, calm, detail, unrest, inside, alpha, dry, texture, pressure } }, { ...options, uses: [source] });
  }

  #add(name, kind, content, options) {
    const wrong = Object.keys(options).find((key) => !OPTIONS.includes(key));
    if (wrong) throw new Error(`Layer "${name}" has an unknown option "${wrong}". Options: ${OPTIONS.join(', ')}`);
    if (!/^[a-z]\w*$/i.test(name) || RESERVED.includes(name)) throw new Error(`"${name}" cannot be the name of a layer: use one word such as farHills`);
    if (this.layers.some((layer) => layer.name === name)) throw new Error(`Two layers have the name "${name}"`);

    const { uses = [], blend = 'normal', opacity = 1, clip, filters = [], visible = true } = options;
    if (!BLENDS.includes(blend)) throw new Error(`Layer "${name}": blend "${blend}" is not one of ${BLENDS.join(', ')}`);
    for (const used of [...uses, ...(clip ? [clip] : [])]) {
      if (used !== 'below' && !this.layers.some((layer) => layer.name === used)) throw new Error(`Layer "${name}" uses "${used}", which is not under it`);
    }
    this.layers.push({ name, kind, ...content, uses, blend, opacity, clip, filters: filters.flat(), visible });
  }
}

/** Runs the layers of a scene from `scene.js` and gives its picture. A file may add helpers, but the layer that shows has the name of the file. */
export function describe({ layers, missing = [], ...scene }) {
  const art = new Picture(scene);
  for (const { name, paint } of layers) {
    if (typeof paint !== 'function') throw new Error(`${name}.js has to export default (art) => { … }`);
    paint(art);
    if (!art.layers.some((layer) => layer.name === name)) throw new Error(`${name}.js makes no layer "${name}"`);
  }
  art.missing = missing;
  return art;
}
