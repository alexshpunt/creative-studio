// Makes the pixels of a picture with WebGPU. Runs in a page: the viewer and `tools/shot.mjs` use the same code.
// All layers are premultiplied sRGB in half floats. Blending happens in sRGB, as in CSS and Photoshop.
import { blendCode } from './blend.js';
import { createBrush, STROKES } from './brush.js';
import { rgb } from './color.js';
import { Gpu } from './gpu.js';
import { boundsOf, layerAt, strengthAt } from './pick.js';
import { describe } from './picture.js';
import { random } from './random.js';
import { repaint } from './repaint.js';
import { LIBRARY } from './wgsl.js';

const COPY = /* wgsl */ `
@group(0) @binding(0) var<uniform> plan: vec4f; // the size of the target
@group(0) @binding(2) var map: texture_2d<f32>;
@fragment fn main(@builtin(position) at: vec4f) -> @location(0) vec4f { return textureSampleLevel(map, smoothly, at.xy / plan.xy, 0.0); }`;

// The picture on the canvas. Four samples keep it calm when it is smaller than its pixels; the noise hides the steps of 8 bits.
const DISPLAY = /* wgsl */ `
struct Plan { corner: vec2f, size: vec2f, zoom: f32, scale: f32 }
@group(0) @binding(0) var<uniform> plan: Plan;
@group(0) @binding(2) var map: texture_2d<f32>;
const PIXELS_SHOW_AT = 4.0; // canvas pixels per picture pixel
fn chance(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
@fragment fn main(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let p = plan.corner + at.xy / plan.zoom;
  if (any(p < vec2f(0)) || any(p >= plan.size)) { return vec4f(0); }
  var c = vec4f(0);
  if (plan.zoom / plan.scale > PIXELS_SHOW_AT) { c = textureLoad(map, vec2i(p * plan.scale), 0); }
  else {
    let reach = 0.25 * max(0.0, 1.0 / plan.zoom - 1.0 / plan.scale);
    for (var i = 0; i < 4; i++) { c += 0.25 * textureSampleLevel(map, smoothly, (p + reach * vec2f(f32(i % 2 * 2 - 1), f32(i / 2 * 2 - 1))) / plan.size, 0.0); }
  }
  let tile = floor(at.xy / 8.0); let board = select(0.5, 0.42, (tile.x + tile.y) % 2.0 < 1.0);
  return vec4f(c.rgb + board * (1.0 - c.a) + (chance(at.xy) - 0.5) / 255.0, 1.0);
}`;

// What one layer brings into the picture, one pixel per unit, from `corner` on.
const PART = /* wgsl */ `
struct Plan { corner: vec2f, size: vec2f, opacity: f32, clipped: f32 }
@group(0) @binding(0) var<uniform> plan: Plan;
@group(0) @binding(2) var layer: texture_2d<f32>;
@group(0) @binding(3) var stencil: texture_2d<f32>;
@fragment fn main(@builtin(position) at: vec4f) -> @location(0) vec4f {
  let p = (plan.corner + at.xy) / plan.size;
  return textureSampleLevel(layer, smoothly, p, 0.0) * plan.opacity * select(1.0, textureSampleLevel(stencil, smoothly, p, 0.0).a, plan.clipped > 0.0);
}`;

const finite = (v) => (Number.isFinite(v) ? v : fail(`${v} is not a number for a shader`));
const float = (v) => (Number.isInteger(finite(v)) ? `${v}.0` : String(v));
const vector = (v) => `vec${v.length}f(${v.map(float).join(', ')})`;
/**
 * The values of a scene as WGSL variables. Their numbers go into buffers and not into the code, so that all layers of one tool share a compiled shader.
 * `code` declares them for buffers from `binding` on, `start` fills them at the beginning of the shader.
 */
function variables(values, binding) {
  const numbers = [], lists = [], code = [], start = [];
  const single = (name, type, value) => {
    const at = value.map((v) => `values_[${numbers.push(finite(v)) - 1}]`).join(', ');
    code.push(`var<private> ${name}: ${type};`);
    start.push(`${name} = ${type}(${at});`);
  };
  for (const [name, value] of Object.entries(values)) {
    const points = Array.isArray(value?.[0]);
    if (typeof value === 'number') single(name, 'f32', [value]);
    else if (typeof value === 'string') single(name, 'vec3f', rgb(value));
    else if (points || value?.length > 4) {
      code.push(`@group(0) @binding(${binding + 1 + lists.length}) var<storage, read> ${name}: array<${points ? 'vec2f' : 'f32'}>;`);
      lists.push(new Float32Array(value.flat().map(finite)));
      single(`${name}Count`, 'i32', [value.length]);
    } else if (value?.length >= 2) single(name, `vec${value.length}f`, value);
    else throw new Error(`Value "${name}" is not a number, a colour, a point or a list of them`);
  }
  if (numbers.length) code.unshift(`@group(0) @binding(${binding}) var<storage, read> values_: array<f32>;`);
  return { code, start: start.join(' '), buffers: numbers.length ? [new Float32Array(numbers), ...lists] : [] };
}

export class PictureRenderer {
  #gpu;
  #context;
  #shown = null;   // the run on the screen
  #loading = null; // the run that is being made

  /** Rejects with a message for the user when the browser or the machine has no WebGPU. */
  static async open(canvas) {
    return new PictureRenderer(canvas, await Gpu.open());
  }

  constructor(canvas, gpu) {
    this.#gpu = gpu;
    this.gpuName = gpu.name;
    this.lost = gpu.lost;
    this.canvas = canvas;
    this.#context = canvas.getContext('webgpu');
    this.#context.configure({ device: gpu.device, format: navigator.gpu.getPreferredCanvasFormat(), alphaMode: 'premultiplied' });
  }

  /**
   * Runs a scene. `scale` is pixels per unit. The old picture stays until the new one is complete, so a broken script does not clear the view.
   * `progress(name)` is called before each layer. Gives null when another load started in the meantime.
   */
  async load(scene, { scale = 1, hidden, progress = () => {} } = {}) {
    const art = describe(scene), pixels = art.size.map((v) => Math.round(v * scale)), limit = this.#gpu.device.limits.maxTextureDimension2D;
    if (Math.max(...pixels) > limit) throw new Error(`${pixels.join('×')} is larger than this graphics card can hold (${limit})`);
    const run = { art, scale, pixels, layers: new Map(), pair: [], turn: 0 };
    this.#loading = run;
    try {
      run.pair = [this.#gpu.target(...pixels), this.#gpu.target(...pixels)];
      for (const layer of art.layers) {
        const live = layer.uses.some((used) => used === 'below' || run.layers.get(used).live); // depends on which layers are shown
        run.layers.set(layer.name, { layer, live, target: null });
      }
      await this.#compose(run, { hidden, progress, fresh: true });
    } catch (error) {
      release(run);
      throw error;
    }
    if (this.#loading !== run) {
      release(run);
      return null;
    }
    if (this.#shown) release(this.#shown);
    this.#shown = run;
    return art;
  }

  /** Puts the layers on each other again. `hidden` is the set of all names to leave out; without it these are the helpers. Only layers that read what is below them are painted again. */
  compose({ hidden, progress }) {
    return this.#compose(this.#shown, { hidden, progress });
  }

  /**
   * Draws the picture into the canvas. `corner` is the picture point at the top left of the canvas, `zoom` the canvas pixels per unit,
   * `only` the name of a layer to show alone on a checkerboard.
   */
  async show({ width, height, corner, zoom, only }) {
    const { art, scale, layers, result } = this.#shown, canvas = this.canvas;
    if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
    const target = { format: navigator.gpu.getPreferredCanvasFormat(), createView: () => this.#context.getCurrentTexture().createView() };
    await this.#gpu.draw({ code: DISPLAY, target, draws: [{ textures: [only ? layers.get(only).target : result], numbers: [...corner, ...art.size, zoom, scale] }] });
  }

  /** The name of the layer that the user sees at a point of the picture, or null. `isShown(name)` tells which layers count. */
  async pick([x, y], isShown) {
    const run = this.#shown, layers = run.art.layers.filter(({ name }) => isShown(name)).toReversed();
    if (x < 0 || y < 0 || x >= run.art.size[0] || y >= run.art.size[1]) return null;
    const found = await Promise.all(layers.map(async (layer) => ({ layer, strength: strengthAt(layer.blend, await this.#part(run, layer, [x - 0.5, y - 0.5], 1, 1)) })));
    return layerAt(found)?.name ?? null;
  }

  /** The box [x, y, width, height] in units around what a layer paints, or null for an empty one. */
  async bounds(name) {
    const run = this.#shown, { layer } = run.layers.get(name), [width, height] = run.art.size.map(Math.ceil);
    return boundsOf(layer.blend, await this.#part(run, layer, [0, 0], width, height), width, height);
  }

  async #part(run, { name, opacity, clip }, corner, width, height) {
    const target = run.layers.get(name).target, stencil = clip ? run.layers.get(clip).target : target, part = this.#gpu.target(width, height, 'rgba8unorm');
    await this.#gpu.draw({ code: PART, target: part, draws: [{ textures: [target, stencil], numbers: [...corner, ...run.art.size, opacity, clip ? 1 : 0] }] });
    const data = await this.#gpu.read(part);
    part.destroy();
    return data;
  }

  async #compose(run, { hidden = helpersOf(run.art), progress = () => {}, fresh = false }) {
    const turn = ++run.turn, stale = () => turn !== run.turn || (fresh ? this.#loading !== run : this.#shown !== run);
    let [below, next] = run.pair;
    await this.#gpu.draw({ code: COPY, target: below, draws: [{ textures: [next], numbers: [1, 1], count: [3, 0] }] }); // clears it
    for (const entry of run.layers.values()) {
      const { layer, live } = entry;
      if (fresh || live) {
        progress(layer.name);
        const target = await this.#make(run, layer, below);
        if (stale()) return target.destroy();
        entry.target?.destroy();
        entry.target = target;
      }
      if (hidden.has(layer.name)) continue;
      const stencil = layer.clip ? run.layers.get(layer.clip).target : entry.target;
      await this.#gpu.draw({ code: blendCode(layer.blend), target: next, draws: [{ textures: [below, entry.target, stencil], numbers: [layer.opacity, layer.clip ? 1 : 0] }] });
      if (stale()) return;
      [below, next] = [next, below];
    }
    run.result = below;
  }

  // Layers

  async #make(run, layer, below) {
    const sources = Object.fromEntries(layer.uses.map((used) => [used, used === 'below' ? below : run.layers.get(used).target])), rng = random(`${run.art.seed} ${layer.name}`);
    let target;
    try {
      if (layer.kind === 'shader') target = await this.#shade(run, layer, sources);
      else {
        const images = {};
        for (const [name, source] of Object.entries(sources)) images[name] = await this.#read(run, source);
        const read = (name) => images[name] ?? fail(`read("${name}") needs "${name}" in the list "uses"`), tools = { rng, read, size: run.art.size };
        if (layer.kind === 'draw') target = this.#sketch(run, layer.draw, tools);
        if (layer.kind === 'strokes') target = await this.#stroke(run, layer.paint, tools);
        if (layer.kind === 'repaint') target = await this.#repaint(run, images[layer.uses[0]], rng, layer.options);
        Object.values(images).forEach(({ texture }) => texture.destroy());
      }
      for (const filter of layer.filters) {
        const filtered = await this.#shade(run, filter, { layer: target });
        target.destroy();
        target = filtered;
      }
      await this.#gpu.settled();
    } catch (error) {
      target?.destroy();
      throw new Error(`Layer "${layer.name}": ${error.message}`, { cause: error });
    }
    return target;
  }

  async #shade(run, { code, values = {} }, sources) {
    const names = Object.keys(sources), target = this.#gpu.target(...run.pixels), given = variables(values, names.length + 2), buffers = given.buffers.map((data) => this.#gpu.buffer(data));
    const head = [
      frame(run), LIBRARY,
      ...given.code,
      'fn plain_(c: vec4f) -> vec4f { return vec4f(c.rgb / max(c.a, 1e-6), c.a); }',
      ...names.map((name, i) => `@group(0) @binding(${i + 2}) var from_${name}: texture_2d<f32>; fn ${name}(p: vec2f) -> vec4f { return plain_(textureSampleLevel(from_${name}, smoothly, p / size, 0.0)); }`),
      '',
    ].join('\n');
    const tail = `\n@fragment fn main(@builtin(position) pixel_: vec4f) -> @location(0) vec4f { ${given.start} let paint_ = clamp(paint(pixel_.xy * pixel), vec4f(0), vec4f(1)); return vec4f(paint_.rgb * paint_.a, paint_.a); }`;
    await this.#gpu.draw({ code: head + code.replace(/^\n/, '') + tail, before: head.split('\n').length - 1, target, draws: [{ textures: Object.values(sources), buffers }] });
    buffers.forEach((buffer) => buffer.destroy());
    return target;
  }

  #sketch(run, draw, tools) {
    const canvas = new OffscreenCanvas(...run.pixels), c = canvas.getContext('2d'), target = this.#gpu.target(...run.pixels, 'rgba8unorm'); // no more than the canvas has
    c.scale(run.scale, run.scale);
    draw(c, tools);
    this.#gpu.device.queue.copyExternalImageToTexture({ source: canvas }, { texture: target, premultipliedAlpha: true }, run.pixels);
    return target;
  }

  async #stroke(run, paint, tools) {
    const brush = createBrush(tools.rng);
    paint(brush, tools);
    const { points, strokes, segments, count } = brush.data(), buffers = [points, strokes, segments].map((data) => this.#gpu.buffer(data));
    const piece = '@group(0) @binding(4) var<storage, read> segments: array<vec2u>; fn piece(i: u32) -> vec2u { return segments[i]; }';
    return this.#ribbons(run, piece, [{ buffers, count: [4, count] }]);
  }

  async #repaint(run, image, rng, options) {
    const draws = await repaint(this.#gpu, image, rng, options);
    const piece = '@group(0) @binding(0) var<uniform> plan: vec4f; fn piece(i: u32) -> vec2u { let room = u32(plan.x); return vec2u(i / (room - 1) * room + i % (room - 1), i / (room - 1)); }';
    return draws.length ? this.#ribbons(run, piece, draws) : this.#gpu.target(...run.pixels);
  }

  async #ribbons(run, piece, draws) {
    const target = this.#gpu.target(...run.pixels);
    await this.#gpu.draw({ code: `${frame(run)}${LIBRARY}${STROKES}\n${piece}`, vertex: 'ribbon', target, draws });
    draws.forEach(({ buffers }) => buffers.forEach((buffer) => buffer.destroy()));
    return target;
  }

  /** The pixels of a layer for JavaScript, one per unit at every scale. */
  async #read(run, source) {
    const [width, height] = run.art.size, texture = this.#gpu.target(width, height, 'rgba8unorm');
    await this.#gpu.draw({ code: COPY, target: texture, draws: [{ textures: [source], numbers: [width, height] }] });
    const data = await this.#gpu.read(texture);
    return {
      data, width, height, texture,
      /** [r, g, b, a] with 0..1; the colour is premultiplied by a. */
      at(x, y) {
        const i = (Math.min(height - 1, Math.max(0, Math.floor(y))) * width + Math.min(width - 1, Math.max(0, Math.floor(x)))) * 4;
        return [0, 1, 2, 3].map((k) => data[i + k] / 255);
      },
    };
  }
}

const helpersOf = ({ layers }) => new Set(layers.filter(({ visible }) => !visible).map(({ name }) => name));
const fail = (message) => { throw new Error(message); };
const frame = ({ art, scale }) => `var<private> size: vec2f = ${vector(art.size)}; var<private> pixel: f32 = ${float(1 / scale)};\n`;

function release({ layers, pair }) {
  [...pair, ...[...layers.values()].map(({ target }) => target)].forEach((target) => target?.destroy());
}
