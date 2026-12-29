// A thin layer over WebGPU: full-screen passes, buffers and reading back. Everything else is in `render.js` and `repaint.js`.

const FORMAT = 'rgba16float';
const U = globalThis.GPUBufferUsage, T = globalThis.GPUTextureUsage, S = globalThis.GPUShaderStage;

// Bindings of every pass: 0 numbers, 1 the sampler, from 2 on the textures, after them the buffers.
const SCREEN = /* wgsl */ `
@group(0) @binding(1) var smoothly: sampler;
@vertex fn fullScreen(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(f32(i / 2) * 4.0 - 1.0, f32(i % 2) * 4.0 - 1.0, 0.0, 1.0); }
`;
const OVER = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }; // for premultiplied colours
const CARD_APPEARS_IN = 10_000; // ms, on a busy machine
const lines = (text) => text.split('\n').length - 1;

export class Gpu {
  #pipelines = new Map();
  #error = null;

  /** Resolves with a reason when the graphics card goes away, for example after a driver update. */
  lost;

  static async open() {
    if (!navigator.gpu) throw new Error('This browser has no WebGPU. Use a new Chrome or Edge, and turn on its hardware acceleration.');
    let adapter = null;
    for (const start = performance.now(); !adapter; ) { // a browser that has just started may not see the fast card yet
      adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter && performance.now() - start > CARD_APPEARS_IN) throw new Error('WebGPU finds no graphics card.');
      if (!adapter) await new Promise((done) => setTimeout(done, 200));
    }
    const { maxTextureDimension2D, maxBufferSize, maxStorageBufferBindingSize } = adapter.limits;
    return new Gpu(await adapter.requestDevice({ requiredLimits: { maxTextureDimension2D, maxBufferSize, maxStorageBufferBindingSize } }), adapter.info);
  }

  constructor(device, info) {
    this.device = device;
    this.name = [info.vendor, info.architecture].filter(Boolean).join(' ');
    this.lost = device.lost.then(({ message }) => message);
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    device.addEventListener('uncapturederror', ({ error }) => { this.#error ??= error; });
  }

  /** Waits until the card has done everything so far, and throws what went wrong. */
  async settled() {
    await this.device.queue.onSubmittedWorkDone();
    const error = this.#error;
    this.#error = null;
    if (error) throw new Error(error.message);
  }

  target(width, height, format = FORMAT) {
    return this.device.createTexture({ size: [width, height], format, usage: T.RENDER_ATTACHMENT | T.TEXTURE_BINDING | T.COPY_SRC | T.COPY_DST });
  }

  /** A storage buffer with `data` (a typed array), or an empty one of so many bytes. */
  buffer(data) {
    const empty = typeof data === 'number', buffer = this.device.createBuffer({ size: Math.max(64, empty ? data : data.byteLength), usage: U.STORAGE | U.COPY_DST });
    if (!empty) this.device.queue.writeBuffer(buffer, 0, data);
    return buffer;
  }

  /**
   * Draws into `target`: a texture, or anything else with `format` and `createView()`.
   *   code    WGSL with the fragment function `main`; `before` is how many lines of it a scene did not write, for the line numbers of errors
   *   draws   [{ textures, buffers, numbers, count: [vertices, instances] }]; without `count` a draw fills the target
   *   vertex  name of the vertex function in `code`, for draws that do not fill the target
   *   keep    true to draw over what the target has
   */
  async draw({ code, before = 0, vertex, draws, target, keep = false }) {
    const [{ textures = [], buffers = [] }] = draws;
    const { pipeline, layout } = await this.#pipeline({ code, before, vertex, textures: textures.length, buffers: buffers.length, format: target.format });
    const encoder = this.device.createCommandEncoder(), numbers = [];
    const pass = encoder.beginRenderPass({ colorAttachments: [{ view: target.createView(), loadOp: keep ? 'load' : 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    pass.setPipeline(pipeline);
    for (const draw of draws) {
      pass.setBindGroup(0, this.#bind(layout, draw, numbers));
      pass.draw(...(draw.count ?? [3]));
    }
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    numbers.forEach((buffer) => buffer.destroy());
  }

  /** Runs the compute function `main` with `groups` workgroups. The buffers can be written. */
  async compute({ code, textures = [], buffers = [], numbers, groups }) {
    const { pipeline, layout } = await this.#pipeline({ code, compute: true, textures: textures.length, buffers: buffers.length });
    const encoder = this.device.createCommandEncoder(), pass = encoder.beginComputePass(), used = [];
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.#bind(layout, { textures, buffers, numbers }, used));
    pass.dispatchWorkgroups(groups);
    pass.end();
    this.device.queue.submit([encoder.finish()]);
    used.forEach((buffer) => buffer.destroy());
  }

  /** The pixels of an rgba8unorm texture, row by row from the top. */
  async read(texture) {
    const { width, height } = texture, row = Math.ceil((width * 4) / 256) * 256;
    const buffer = this.device.createBuffer({ size: row * height, usage: U.COPY_DST | U.MAP_READ }), encoder = this.device.createCommandEncoder();
    encoder.copyTextureToBuffer({ texture }, { buffer, bytesPerRow: row }, [width, height]);
    this.device.queue.submit([encoder.finish()]);
    await buffer.mapAsync(GPUMapMode.READ);
    const padded = new Uint8Array(buffer.getMappedRange()), data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) data.set(padded.subarray(y * row, y * row + width * 4), y * width * 4);
    buffer.destroy();
    return data;
  }

  #bind(layout, { textures = [], buffers = [], numbers = [0] }, used) {
    const data = new Float32Array(Math.ceil(numbers.length / 4) * 4), uniform = this.device.createBuffer({ size: data.byteLength, usage: U.UNIFORM | U.COPY_DST });
    data.set(numbers);
    this.device.queue.writeBuffer(uniform, 0, data);
    used.push(uniform);
    const resources = [{ buffer: uniform }, this.sampler, ...textures.map((texture) => texture.createView()), ...buffers.map((buffer) => ({ buffer }))];
    return this.device.createBindGroup({ layout, entries: resources.map((resource, binding) => ({ binding, resource })) });
  }

  #pipeline(plan) {
    const key = JSON.stringify(plan);
    if (!this.#pipelines.has(key)) {
      const made = this.#compile(plan);
      this.#pipelines.set(key, made);
      made.catch(() => this.#pipelines.delete(key));
    }
    return this.#pipelines.get(key);
  }

  async #compile({ code, before, vertex, compute = false, textures, buffers, format }) {
    const { device } = this, module = device.createShaderModule({ code: SCREEN + code }), { messages } = await module.getCompilationInfo();
    const error = messages.find(({ type }) => type === 'error');
    if (error) {
      this.#error = null; // the same mistake, told less clearly
      throw new Error(`line ${error.lineNum - lines(SCREEN) - before}: ${error.message}`);
    }
    const visibility = compute ? S.COMPUTE : S.VERTEX | S.FRAGMENT;
    const kinds = [{ buffer: {} }, { sampler: {} }, ...Array(textures).fill({ texture: {} }), ...Array(buffers).fill({ buffer: { type: compute ? 'storage' : 'read-only-storage' } })];
    const layout = device.createBindGroupLayout({ entries: kinds.map((kind, binding) => ({ binding, visibility, ...kind })) }), shared = device.createPipelineLayout({ bindGroupLayouts: [layout] });
    const pipeline = compute
      ? await device.createComputePipelineAsync({ layout: shared, compute: { module, entryPoint: 'main' } })
      : await device.createRenderPipelineAsync({
        layout: shared,
        vertex: { module, entryPoint: vertex ?? 'fullScreen' },
        fragment: { module, entryPoint: 'main', targets: [{ format, blend: vertex ? { color: OVER, alpha: OVER } : undefined }] },
        primitive: { topology: vertex ? 'triangle-strip' : 'triangle-list' },
      });
    return { pipeline, layout };
  }
}
