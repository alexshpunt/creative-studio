// Draws the lanes. The graphics card does the work with the shaders of shaders.js: waves, notes and the spectrogram, which it calculates
// again for each view, so a closer look shows more. Only the ruler, which is text, is a plain canvas.
// `view` is `{ from, to }` in seconds: what the width of a canvas shows.
import { NOTES, PICTURE, SIZE, TRANSFORM, WAVE } from './shaders.js';

const FINE = 8, COARSE = 256; // samples in one entry of an outline: for a close and for a far look
export const PITCH = { low: 30, high: 20000 }; // hertz, from the bottom to the top of the spectrogram
const SHARPEST = 1024; // samples: the shortest window of the spectrogram, for a close look
const WHOLE_WINDOW = 4; // seconds in view from which the window has its full length
const MOST_WINDOWS = 8; // in one column of a far look

let device, format, pipes, spans;
const kept = new WeakMap(); // canvas → its context and its small buffers

/** Must end before the first drawing. Returns the name of the graphics card. Without WebGPU it throws, and the drawing functions do nothing. */
export async function start() {
  const adapter = await navigator.gpu?.requestAdapter(); // Windows ignores a wish for the fast card here, only a flag of the browser chooses it
  if (!adapter) throw new Error('No pictures: this browser has no WebGPU');
  const { maxStorageBufferBindingSize, maxBufferSize } = adapter.limits;
  const ready = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize, maxBufferSize } });
  ready.lost.then(() => location.reload()); // the driver started again, for example after sleep
  format = navigator.gpu.getPreferredCanvasFormat();
  const over = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, targets = [{ format, blend: { color: over, alpha: over } }];
  const painter = (code, buffers = []) => {
    const module = ready.createShaderModule({ code });
    return ready.createRenderPipeline({ layout: 'auto', vertex: { module, buffers }, fragment: { module, targets } });
  };
  const transform = ready.createShaderModule({ code: TRANSFORM });
  const step = (entryPoint) => ready.createComputePipeline({ layout: 'auto', compute: { module: transform, entryPoint } });
  pipes = {
    wave: painter(WAVE), picture: painter(PICTURE), load: step('load'), combine: step('combine'), measure: step('measure'),
    notes: painter(NOTES, [{ arrayStride: 20, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32' }] }]),
  };
  device = ready;
  spans = Array.from({ length: Math.log2(SIZE) / 2 }, (_, i) => store(new Uint32Array([4 ** i, 0, 0, 0]), GPUBufferUsage.UNIFORM));
  const { vendor, architecture, description } = adapter.info;
  return description || `${vendor} ${architecture}`.trim() || 'an unknown card';
}

const probe = document.createElement('i');
/** The colours of the page: `css` for the ruler, the others as [red, green, blue, 1] for the card. */
export function palette() {
  document.body.append(probe);
  const read = (name) => { probe.style.color = `var(--${name})`; return getComputedStyle(probe).color; }; // resolves light-dark()
  const css = Object.fromEntries(['ink', 'dim', 'faint', 'grid', 'accent', 'plate'].map((name) => [name, read(name)]));
  probe.remove();
  return { css, ...Object.fromEntries(Object.entries(css).map(([name, color]) => [name, [...color.match(/[\d.]+/g).slice(0, 3).map((x) => x / (color.startsWith('rgb') ? 255 : 1)), 1]])) }; // color-mix() gives color(srgb …), which counts from 0 to 1
}

// Data in the card

function store(data, usage = GPUBufferUsage.STORAGE) {
  const buffer = device.createBuffer({ size: Math.max(16, data.byteLength), usage: usage | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(buffer, 0, data);
  return buffer;
}

/** The lowest and the highest sample of each block, as pairs. */
function outline(channels, block) {
  const pairs = new Float32Array(2 * Math.ceil(channels[0].length / block));
  for (const data of channels) {
    for (let i = 0; i < data.length; i++) {
      const at = 2 * Math.floor(i / block), x = data[i];
      if (x < pairs[at]) pairs[at] = x;
      if (x > pairs[at + 1]) pairs[at + 1] = x;
    }
  }
  return pairs;
}

/** Gives an AudioBuffer to the card. `whole` also gives the samples themselves, which the spectrogram needs. */
export function upload(sound, whole = false) {
  if (!device) return null;
  const channels = Array.from({ length: sound.numberOfChannels }, (_, c) => sound.getChannelData(c)), [left, right = left] = channels;
  const wave = { rate: sound.sampleRate, fine: store(outline(channels, FINE)), coarse: store(outline(channels, COARSE)) };
  if (whole) {
    const pairs = new Float32Array(2 * left.length);
    for (let i = 0; i < left.length; i++) { pairs[2 * i] = left[i]; pairs[2 * i + 1] = right[i]; }
    wave.samples = store(pairs);
  }
  return wave;
}
export const forget = (wave) => { for (const part of Object.values(wave ?? {})) if (part instanceof GPUBuffer) part.destroy(); };

// Drawing

/** The canvas as sharp as the screen, with a context and buffers that live as long as it does. */
function prepare(canvas) {
  if (!kept.has(canvas)) {
    const context = canvas.getContext('webgpu');
    context.configure({ device, format, alphaMode: 'premultiplied' });
    kept.set(canvas, { context, buffers: {} });
  }
  const { width, height } = canvas.getBoundingClientRect(), own = kept.get(canvas);
  const wide = Math.max(1, Math.round(width * devicePixelRatio)), tall = Math.max(1, Math.round(height * devicePixelRatio));
  if (canvas.width !== wide || canvas.height !== tall) Object.assign(canvas, { width: wide, height: tall });
  /** A buffer that the canvas uses again for each drawing. */
  const buffer = (name, size, usage) => {
    if (!(own.buffers[name]?.size >= size)) {
      own.buffers[name]?.destroy();
      own.buffers[name] = device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
    }
    return own.buffers[name];
  };
  const write = (name, data, usage = GPUBufferUsage.UNIFORM) => {
    const target = buffer(name, data.byteLength, usage);
    device.queue.writeBuffer(target, 0, data);
    return target;
  };
  const paint = (orders) => orders.beginRenderPass({ colorAttachments: [{ view: own.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' }] });
  return { width, height, wide, tall, buffer, write, paint };
}
/** `buffers` by their number in the shader. */
const bind = (pipe, buffers) => device.createBindGroup({
  layout: pipe.getBindGroupLayout(0), entries: Object.entries(buffers).map(([binding, buffer]) => ({ binding: Number(binding), resource: { buffer } })),
});

/** A wave, and over it the notes of a track as bars: higher is higher in pitch. `peak` fills the height. */
export function drawWave(canvas, wave, view, color, { peak = 1, notes = [], accent } = {}) {
  if (!device) return;
  const { width, height, wide, tall, write, paint } = prepare(canvas), orders = device.createCommandEncoder(), pass = paint(orders);
  const perColumn = ((view.to - view.from) * wave.rate) / wide, far = perColumn >= COARSE, block = far ? COARSE : FINE;
  const look = write('look', new Float32Array([...color, (view.from * wave.rate) / block, perColumn / block, wide, (1 - 8 / height) / peak, 2 / tall, 0, 0, 0]));
  pass.setPipeline(pipes.wave);
  pass.setBindGroup(0, bind(pipes.wave, [look, far ? wave.coarse : wave.fine]));
  pass.draw(6, wide);

  const pitched = notes.filter((n) => n.midi !== undefined);
  if (pitched.length) {
    const all = pitched.map((n) => n.midi), low = Math.min(...all), high = Math.max(...all), scale = width / (view.to - view.from);
    const row = Math.min(6, (height - 12) / (high - low + 1)), free = height - 12 - row;
    const bars = pitched.flatMap((n) => {
      const y = 6 + (high === low ? free / 2 : free * (1 - (n.midi - low) / (high - low)));
      return [(n.start - view.from) * scale, y, Math.max(2, n.seconds * scale - 1), Math.max(2, row - 1), 0.4 + 0.6 * n.velocity];
    });
    pass.setPipeline(pipes.notes);
    pass.setBindGroup(0, bind(pipes.notes, [write('page', new Float32Array([...accent, width, height, 0, 0]))]));
    pass.setVertexBuffer(0, write('bars', new Float32Array(bars), GPUBufferUsage.VERTEX));
    pass.draw(6, pitched.length);
  }
  pass.end();
  device.queue.submit([orders.finish()]);
}

/** The spectrogram, from quiet (the plate) over the accent to loud (the ink). A close look uses a shorter window: sharper in time. */
export function drawSpectrum(canvas, wave, view, colors) {
  if (!device) return;
  const { width, wide, tall, buffer, write, paint } = prepare(canvas), orders = device.createCommandEncoder(), seconds = view.to - view.from;
  const columns = Math.max(1, Math.round(width)), perColumn = (seconds * wave.rate) / columns;
  const window = Math.round(Math.max(SHARPEST, SIZE * Math.min(1, seconds / WHOLE_WINDOW)));
  const windows = Math.min(MOST_WINDOWS, Math.ceil(perColumn / (window / 2))); // so that no hit falls between two columns
  const { STORAGE } = GPUBufferUsage, one = buffer('one', columns * SIZE * 8, STORAGE), other = buffer('other', columns * SIZE * 8, STORAGE);
  const power = buffer('power', columns * (SIZE / 2) * 4, STORAGE), pass = orders.beginComputePass();
  const run = (pipe, buffers, values) => {
    pass.setPipeline(pipe);
    pass.setBindGroup(0, bind(pipe, buffers));
    pass.dispatchWorkgroups(values / 64, columns);
  };
  for (let w = 0; w < windows; w++) {
    const place = new Float32Array([view.from * wave.rate + ((w + 0.5) / windows - 0.5) * perColumn, perColumn, window, 0]);
    new Uint32Array(place.buffer)[3] = Number(w === 0);
    const at = write(`place${w}`, place);
    run(pipes.load, { 0: at, 1: wave.samples, 3: one }, SIZE);
    spans.forEach((span, i) => run(pipes.combine, { 2: i % 2 ? other : one, 3: i % 2 ? one : other, 5: span }, SIZE / 4));
    run(pipes.measure, { 0: at, 2: spans.length % 2 ? other : one, 4: power }, SIZE / 2);
  }
  pass.end();
  const picture = paint(orders), look = [...colors.plate, ...colors.accent, ...colors.ink, PITCH.low, PITCH.high, tall, wide, columns, SIZE / wave.rate, 0, 0];
  picture.setPipeline(pipes.picture);
  picture.setBindGroup(0, bind(pipes.picture, [write('look', new Float32Array(look)), power]));
  picture.draw(3);
  picture.end();
  device.queue.submit([orders.finish()]);
}

/** The plain canvas of the ruler. */
function flat(canvas) {
  const { width, height } = canvas.getBoundingClientRect(), pen = canvas.getContext('2d');
  canvas.width = Math.round(width * devicePixelRatio);
  canvas.height = Math.round(height * devicePixelRatio);
  pen.scale(devicePixelRatio, devicePixelRatio);
  return { pen, width, height };
}

const STEPS = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120];

/** Seconds, or bars (`1`, `2`, …) and beats when the piece has a tempo. */
export function drawRuler(canvas, view, { bpm, beat }, colors) {
  const { pen, width, height } = flat(canvas), scale = width / (view.to - view.from), room = 48;
  const bars = [0.25, 1, 4, 8, 16, 32, 64].map((beats) => beats * beat);
  const step = (bpm ? bars : STEPS).find((s) => s * scale >= room) ?? 240;
  pen.font = `12px ${getComputedStyle(document.body).fontFamily}`;
  pen.textBaseline = 'middle';
  for (let i = Math.floor(view.from / step); i * step <= view.to; i++) {
    const x = (i * step - view.from) * scale, beats = Math.round((i * step) / beat * 4) / 4;
    pen.fillStyle = colors.grid;
    pen.fillRect(x, 0, 1, height);
    pen.fillStyle = colors.dim;
    const inBar = (beats % 4) + 1;
    const label = bpm ? `${Math.floor(beats / 4) + 1}${inBar === 1 ? '' : `.${inBar}`}` : `${(i * step).toFixed(step < 0.1 ? 2 : step < 1 ? 1 : 0)} s`;
    if (x > -room) pen.fillText(label, x + 4, height / 2);
  }
}
