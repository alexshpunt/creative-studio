// The stage: light, floor, camera and film look around the root of a scene. The viewer and the pictures of the agent share it.
import * as THREE from 'three/webgpu';
import {
  builtinAOContext, color, float, length, mix, mrt, normalViewGeometry, output, packNormalToRGB, pass, positionWorld, sample, screenUV, smoothstep,
  texture, uniform, unpackRGBToNormal, vec4,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ssao } from 'three/addons/tsl/display/SSAONode.js';
import { Layers } from './layers.js';
import { Room, SIDES, faceOf, openReference } from './reference.js';

// `dome` lights from everywhere, `boxes` are soft lamps that metal and glass reflect, `sun` gives the shadow.
// Directions are seen from the scene: x to the right, y up, z to the camera.
export const LIGHTS = {
  studio: {
    back: ['#c9ccd0', '#8f949b'], floor: '#9a9da2', dome: ['#aab4c2', '#4a4744'], sun: { from: [2.5, 4, 3], color: '#fff3e2', power: 2.2 },
    boxes: [{ from: [3, 4, 3], size: 3, power: 9, color: '#fff1de' }, { from: [-5, 2, 1], size: 3, power: 5, color: '#dfeaff' }, { from: [0, 3, -5], size: 2.5, power: 7, color: '#ffffff' }],
  },
  soft: { // even light from the front, as in reference photos
    back: ['#c9ccd0', '#8f949b'], floor: '#9a9da2', dome: ['#c9cbd0', '#8d8986'], sun: { from: [0.6, 3, 4], color: '#fff6ec', power: 0.7 },
    boxes: [{ from: [0, 1.5, 5], size: 5, power: 2.2, color: '#fffaf4' }, { from: [5, 2, 0.5], size: 3, power: 2.5, color: '#ffffff' }, { from: [-5, 2, 0.5], size: 3, power: 2.5, color: '#ffffff' }],
  },
  dark: {
    back: ['#23262c', '#0d0e11'], floor: '#2a2c31', dome: ['#20262f', '#0c0b0a'], sun: { from: [2, 4, 2.5], color: '#ffe6c8', power: 0.9 },
    boxes: [{ from: [4, 3, 2], size: 1.6, power: 9, color: '#ffe0b8' }, { from: [-4, 2, -3], size: 2, power: 7, color: '#9fc0ff' }],
  },
  day: {
    back: ['#7fa6cf', '#dbe4ea'], floor: '#a8a59c', dome: ['#7ea9dc', '#8c8474'], sun: { from: [3, 4, 2], color: '#fff0d6', power: 4.5 },
    boxes: [{ from: [3, 4, 2], size: 1, power: 40, color: '#fff0d6' }],
  },
};
const TONES = { neutral: THREE.NeutralToneMapping, film: THREE.AgXToneMapping, aces: THREE.ACESFilmicToneMapping };
const LOOK = { tone: 'neutral', exposure: 1, bloom: 0.25, ao: true };
export const FOV = 32; // degrees, for scenes that do not set their own
const FLAT = 0.5; // degrees: a flat view is a camera far away, so everything that works with the camera works there too
const PATIENCE = 5000; // ms
export const MODES = ['material', 'clay', 'normals', 'wire'];

export class Stage {
  /** WebGPU, or WebGL 2 where the browser has none, such as the headless browser of the agent. `webgl` forces WebGL 2. */
  constructor(canvas, { webgl = false } = {}) {
    this.webgl = webgl;
    this.renderer = new THREE.WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance', forceWebGL: webgl });
    this.renderer.shadowMap.enabled = true;
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 100);
    this.scene = new THREE.Scene();
    this.sun = new THREE.DirectionalLight();
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    this.mode = 'material';
    this.view = null; // one of SIDES, or null for a free camera
    this.behind = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }); // the walls with the references and the grid
    this.lens = { reference: 'behind', opacity: 1, grid: false };
    this.leftover = null;
    this.overrides = {
      clay: new THREE.MeshStandardNodeMaterial({ color: '#b9b4ab', roughness: 0.75 }),
      normals: new THREE.MeshNormalNodeMaterial(),
      wire: new THREE.MeshStandardNodeMaterial({ color: '#cfcac0', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), // under the lines
    };
  }

  async init() {
    if (!this.webgl) await adapter();
    await this.renderer.init();
    this.gpu = gpuOf(this.renderer.backend);
    this.reflections = new THREE.PMREMGenerator(this.renderer);
  }

  /** Puts a scene file on the stage. Throws when its script is wrong and then keeps the old scene. */
  async show(file, version = 0) {
    const root = new THREE.Group();
    const parts = await file.build?.();
    if (parts) root.add(parts);
    file.update?.(0, root);
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root, true);
    const reference = file.reference ? await openReference(file.reference, version) : null;
    if (box.isEmpty() && !reference) throw new Error('build() returned nothing to see');

    this.dispose();
    [this.file, this.root, this.box, this.whole] = [file, root, box, reference];
    this.layers = new Layers(root);
    this.sphere = (reference ? box.clone().union(reference.box) : box).getBoundingSphere(new THREE.Sphere());
    const opened = [[null, reference ?? { box, images: {} }], ...Object.entries(reference?.regions ?? {})];
    this.rooms = new Map(opened.map(([name, { box: space, images }]) => [name, new Room(space, images, file.light === 'dark')]));
    this.scene.add(root);
    this.light(LIGHTS[file.light ?? 'studio'] ?? file.light, file.floor ?? true);
    this.film({ ...LOOK, ...file.look });
  }

  /** Takes the old scene away, but frees it only after the first picture of the new one: until then both share their compiled shaders. */
  dispose() {
    const { root, floor, reflection, pipeline } = this;
    for (const room of this.rooms?.values() ?? []) room.dispose();
    this.wire?.traverse((lines) => lines.geometry?.dispose());
    this.wire = null;
    root?.removeFromParent();
    floor?.removeFromParent();
    const free = () => {
      root.traverse((object) => {
        object.geometry?.dispose();
        for (const material of [object.material ?? []].flat()) material.dispose();
      });
      floor.geometry.dispose();
      floor.material.dispose();
      reflection.dispose();
      pipeline.dispose();
    };
    if (root && this.leftover) free(); // never drawn with its materials: the older one still holds the shaders
    else if (root) this.leftover = free;
  }

  light({ back, floor, dome, sun, boxes }, hasFloor) {
    const { center, radius } = this.sphere, backdrop = mix(color(back[0]), color(back[1]), screenUV.y);
    const wall = texture(this.behind.texture, screenUV), papered = (paint) => paint.mul(wall.a.oneMinus()).add(wall.rgb); // the walls are behind everything but the floor
    this.scene.backgroundNode = papered(backdrop);
    this.reflection = this.reflections.fromScene(room(dome, boxes), 0.02);
    this.scene.environment = this.reflection.texture;

    this.sun.color.set(sun.color);
    this.sun.intensity = sun.power;
    this.sun.target.position.copy(center);
    this.sun.position.set(...sun.from).setLength(radius * 4).add(center);
    const reach = radius * 1.3;
    Object.assign(this.sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: radius, far: radius * 8 });
    this.sun.shadow.camera.updateProjectionMatrix();
    this.sun.shadow.normalBias = radius * 0.002;

    // The floor ends in the backdrop, without a horizon.
    const surface = new THREE.MeshStandardNodeMaterial({ color: floor, roughness: 0.9 });
    const middle = uniform(new THREE.Vector2(center.x, center.z)), far = smoothstep(radius * 1.5, radius * 6, length(positionWorld.xz.sub(middle)));
    surface.outputNode = vec4(papered(mix(output.rgb, backdrop, far)), 1);
    this.floor = new THREE.Mesh(new THREE.CircleGeometry(radius * 8, 96).rotateX(-Math.PI / 2), surface);
    this.floor.position.set(center.x, 0, center.z);
    this.floor.receiveShadow = true;
    this.floor.visible = hasFloor;
    this.scene.add(this.floor);
  }

  film({ tone, exposure, bloom: strength, ao }) {
    const { scene, camera, renderer } = this;
    renderer.toneMapping = TONES[tone];
    renderer.toneMappingExposure = exposure;
    const beauty = pass(scene, camera, { samples: 4 });
    if (ao) {
      const before = pass(scene, camera, { type: THREE.UnsignedByteType });
      before.transparent = false;
      before.setMRT(mrt({ output: packNormalToRGB(normalViewGeometry) })); // without relief, which costs much and does not show in this shade
      const normals = sample((uv) => unpackRGBToNormal(before.getTextureNode().sample(uv)));
      const shade = ssao(before.getTextureNode('depth'), normals, camera);
      shade.radius.value = this.sphere.radius * 0.12;
      shade.bias.value = this.sphere.radius * 0.006;
      beauty.contextNode = builtinAOContext(shade.getTextureNode().sample(screenUV).r);
    }
    this.pipeline = new THREE.RenderPipeline(renderer);
    this.pipeline.outputNode = strength ? beauty.add(bloom(beauty, strength, 0.4, float(1))) : beauty;
  }

  /** The region that is open, such as the head: its box and its pictures take the place of those of the whole. */
  get region() { return this.whole?.regions[this.lens.region] ? this.lens.region : null; }
  get reference() { return this.region ? this.whole.regions[this.region] : this.whole; }
  get room() { return this.rooms.get(this.region); }
  /** The box that views show. */
  get extent() { return this.region ? this.reference.box : this.whole ? this.box.clone().union(this.whole.box) : this.box; }

  update(time) {
    this.file.update?.(time, this.root);
  }

  /** Points the camera from a direction, as near as all corners of a box stay in the picture. */
  frame(direction, box = this.extent, margin = 1.1) {
    const { camera } = this, center = box.getCenter(new THREE.Vector3()), away = new THREE.Vector3(...direction).normalize();
    this.aim(center.clone().add(away), center);
    const turn = camera.quaternion.clone().invert(), high = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / margin, wide = high * camera.aspect;
    const corners = [box.min, box.max].flatMap(({ x }) => [box.min, box.max].flatMap(({ y }) => [box.min, box.max].map(({ z }) => new THREE.Vector3(x, y, z))));
    const distances = corners.map((corner) => {
      const { x, y, z } = corner.sub(center).applyQuaternion(turn);
      return z + Math.max(Math.abs(x) / wide, Math.abs(y) / high);
    });
    this.aim(center.clone().addScaledVector(away, Math.max(...distances)), center);
  }
  /** A flat view from one side, without perspective. */
  face(side, box = this.extent, margin = this.region ? 1.04 : 1.35) {
    this.view = side;
    this.camera.fov = FLAT;
    const { x, y, z } = SIDES[side].from;
    this.frame([x, y, y ? 1e-5 : z], box, margin);
  }
  /** Goes from a flat view to a free camera that sees the same place in the same size. */
  unface(target, fov = this.file.camera?.fov ?? FOV) {
    const { camera } = this, half = (degrees) => Math.tan(THREE.MathUtils.degToRad(degrees / 2));
    this.view = null;
    camera.position.sub(target).multiplyScalar(half(camera.fov) / half(fov)).add(target);
    camera.fov = fov;
  }
  aim(from, to) {
    this.camera.position.copy(from);
    this.camera.lookAt(to);
  }

  size(width, height, ratio) {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.behind.setSize(Math.round(width * ratio), Math.round(height * ratio));
    this.papered = true;
  }

  render() {
    const { camera, scene, sphere, mode } = this, distance = camera.position.distanceTo(sphere.center);
    camera.near = Math.max(sphere.radius / 200, (distance - sphere.radius * 1.5) / 2, distance - sphere.radius * 20);
    camera.far = distance + sphere.radius * 20;
    camera.updateProjectionMatrix();
    const walls = this.room.look(camera, this.view, this.lens);
    if (walls || this.papered) {
      this.renderer.setRenderTarget(this.behind);
      this.renderer.render(this.room.scene, camera);
      this.renderer.setRenderTarget(null);
    }
    this.papered = walls;
    const { visible } = this.floor;
    if (this.view && !SIDES[this.view].from.y) this.floor.visible = false; // exactly from the side it is only a bright line
    if (mode === 'material') {
      this.pipeline.render();
      this.floor.visible = visible;
      this.leftover?.();
      this.leftover = null;
      return;
    }
    if (mode === 'wire') {
      this.wire ??= wiresOf(this.root);
      for (const lines of this.wire.children) lines.layers.mask = lines.userData.of.layers.mask;
    }
    scene.overrideMaterial = this.overrides[mode];
    this.floor.visible &&= mode === 'clay';
    this.renderer.render(scene, camera);
    this.floor.visible = visible;
    scene.overrideMaterial = null;
    if (mode === 'wire') this.#drawOver(this.wire);
  }

  #drawOver(lines) {
    this.renderer.autoClear = false;
    this.renderer.render(lines, this.camera);
    this.renderer.autoClear = true;
  }

  /** The shape of the model from one side as 0 or 255 for each pixel, from the upper left corner. */
  async silhouette(side, box, wide, high, width, height) {
    const { from, up } = SIDES[side], { center, depth } = faceOf(box, side), target = new THREE.RenderTarget(width, height);
    const camera = new THREE.OrthographicCamera(-wide / 2, wide / 2, high / 2, -high / 2, 0, depth * 2 + 1);
    camera.up.copy(up);
    camera.position.copy(center).addScaledVector(from, depth / 2 + 0.5);
    camera.lookAt(center);
    this.dummy ??= Object.assign(new THREE.Scene(), { overrideMaterial: new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }) });
    this.dummy.add(this.root);
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.dummy, camera);
    this.renderer.setRenderTarget(null);
    this.scene.add(this.root);
    const pixels = await this.renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height);
    target.dispose();
    const shape = new Uint8Array(width * height), upsideDown = this.renderer.coordinateSystem === THREE.WebGLCoordinateSystem;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) shape[y * width + x] = pixels[((upsideDown ? height - 1 - y : y) * width + x) * 4];
    return shape;
  }

  /** The ray from the eye through a point of the page. */
  ray(clientX, clientY) {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2), this.camera);
    return ray;
  }
  /** Where a place of the world is in the picture, from 0 to 1, and on the page. `front` is false when the picture does not show it. */
  spot(point) {
    const { left, top, width, height } = this.renderer.domElement.getBoundingClientRect(), flat = point.clone().project(this.camera);
    const [x, y] = [(flat.x + 1) / 2, (1 - flat.y) / 2], inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    return { x, y, clientX: left + x * width, clientY: top + y * height, front: flat.z < 1 && inside };
  }

  /** The part under a point of the page, its layer, and the place of the hit. */
  pick(clientX, clientY) {
    const [hit] = this.ray(clientX, clientY).intersectObject(this.root, true);
    if (!hit) return null;
    const layer = this.layers.of(hit.object), path = layer ? this.layers.path(layer) : pathOf(hit.object, this.root);
    return { object: hit.object, layer, tag: hit.object.userData.tags?.[hit.face?.materialIndex], path: [path, hit.object.userData.tags?.[hit.face?.materialIndex]].filter(Boolean).join(':'), copy: hit.instanceId, point: hit.point, normal: (hit.face?.normal ?? hit.object.up).clone().transformDirection(hit.object.matrixWorld) };
  }

  /** The part with this name, path or layer ID. */
  find(wanted) {
    let found = this.layers.object(wanted) ?? null;
    this.root.traverse((object) => { if (!found && object.name && (object.name === wanted || pathOf(object, this.root) === wanted)) found = object; });
    if (!found) throw new Error(`No part has the name "${wanted}"`);
    return found;
  }
}

const LINES = { main: { color: '#1d2733', opacity: 0.9 }, fine: { color: '#1d2733', opacity: 0.28 } };
/** The edges of all parts: quads as quads, with strong lines for their cage and fine ones for what `smooth` added, solids as triangles. */
function wiresOf(root) {
  const scene = new THREE.Scene(), paints = Object.fromEntries(Object.entries(LINES).map(([kind, look]) => [kind, new THREE.LineBasicNodeMaterial({ ...look, transparent: true })]));
  root.traverse((object) => {
    if (!object.isMesh) return;
    const quads = object.userData.quads?.lines(), whole = quads ? null : new THREE.WireframeGeometry(object.geometry);
    for (const [kind, points] of Object.entries(quads ?? { main: whole.attributes.position.array })) {
      if (!points.length) continue;
      const lines = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)), paints[kind]);
      lines.userData.of = object;
      lines.matrixAutoUpdate = false;
      lines.matrix.copy(object.matrixWorld);
      scene.add(lines);
    }
  });
  return scene;
}

/** Waits for WebGPU: a window that has just started may say for a moment that there is none, and the renderer asks only once. */
async function adapter() {
  const start = performance.now();
  while (navigator.gpu && !(await navigator.gpu.requestAdapter()) && performance.now() - start < PATIENCE) await new Promise((done) => setTimeout(done, 200));
}

/** What really draws: the interface and the graphics card. */
function gpuOf({ device, gl }) {
  if (device) {
    const { vendor, architecture, description } = device.adapterInfo;
    return { api: 'WebGPU', card: description || [vendor, architecture].filter(Boolean).join(' ') };
  }
  const names = gl.getExtension('WEBGL_debug_renderer_info');
  const card = gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
  return { api: 'WebGL 2', card: /^ANGLE \([^,]+, ([^,]+)/.exec(card)?.[1] ?? card };
}

function pathOf(object, root) {
  const names = [];
  for (let o = object; o && o !== root; o = o.parent) if (o.name) names.unshift(o.name);
  return names.join('/');
}

/** What metal and glass reflect: a dome with a gradient and soft lamps. */
function room([top, bottom], boxes) {
  const scene = new THREE.Scene(), sky = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide });
  sky.colorNode = mix(color(bottom), color(top), smoothstep(-0.4, 0.6, positionWorld.normalize().y));
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 24), sky));
  for (const { from, size, power, color: tint } of boxes) {
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide }));
    lamp.position.set(...from);
    lamp.lookAt(0, 0, 0);
    scene.add(lamp);
  }
  return scene;
}
