// Reference pictures around the model: a room whose walls carry them, and the comparison of the silhouettes.
//
// A scene describes the box that its model must fill:
//   reference: { size: [w, h, d], pictures: 'figure', views: ['front', …], at: [x, y, z], marks: { y: { chin: 1.6 } }, regions: { head: {…} } }
// Each picture in assets/NAME/VIEW.webp is trimmed to its silhouette, so it covers exactly one face of the box.
// A region is a smaller box of the same kind with larger pictures of its own. While it is open, all views, pictures and comparisons work inside it.
import * as THREE from 'three/webgpu';

/** The six flat views: where the camera is, and how the picture runs in the space of the model. */
export const SIDES = {
  front: { from: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] },
  back: { from: [0, 0, -1], right: [-1, 0, 0], up: [0, 1, 0] },
  left: { from: [-1, 0, 0], right: [0, 0, 1], up: [0, 1, 0] },
  right: { from: [1, 0, 0], right: [0, 0, -1], up: [0, 1, 0] },
  top: { from: [0, 1, 0], right: [1, 0, 0], up: [0, 0, -1] },
  bottom: { from: [0, -1, 0], right: [1, 0, 0], up: [0, 0, 1] },
};
for (const side of Object.values(SIDES)) for (const key in side) side[key] = Object.freeze(new THREE.Vector3(...side[key]));

const GAP = 0.15; // from the box to the walls, as a share of its longest side
const COMPARED = 640; // px along the longest side of a comparison
const OUTSIDE = [232, 93, 4], MISSING = [22, 104, 220], SAME = [70, 74, 80, 70];

export async function openReference({ size, pictures, views = Object.keys(SIDES), at = [0, 0, 0], marks = {}, regions = {} }, version) {
  const [w, h, d] = size, low = new THREE.Vector3(at[0] - w / 2, at[1], at[2] - d / 2);
  const images = {};
  await Promise.all(views.map(async (view) => {
    if (!SIDES[view]) throw new Error(`reference: no view "${view}", only ${Object.keys(SIDES).join(', ')}`);
    const image = Object.assign(new Image(), { src: `/v${version}/assets/${pictures}/${view}.webp` });
    await image.decode().catch(() => { throw new Error(`reference: cannot open assets/${pictures}/${view}.webp`); });
    images[view] = image;
  }));
  return { box: new THREE.Box3(low, low.clone().add(new THREE.Vector3(w, h, d))), images, marks, regions: Object.fromEntries(await Promise.all(Object.entries(regions).map(async ([name, region]) => [name, await openReference(region, version)]))) };
}

/** The rectangle of a box in a view: its middle, and its size along the picture. */
export function faceOf(box, side) {
  const { right, up, from } = SIDES[side], size = box.getSize(new THREE.Vector3());
  const along = (axis) => Math.abs(size.dot(axis));
  return { center: box.getCenter(new THREE.Vector3()), width: along(right), height: along(up), depth: along(from) };
}

/** The even step for lines over a length, and how many of them make a strong line. */
export function stepOf(length) {
  const rough = length / 20, power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough * 0.999);
  return { step, strong: String(step / power)[0] === '5' ? 2 : 5 };
}

/** The walls behind the model, seen from inside: from the front you see the front picture on the far wall. The floor carries the view from the top. */
export class Room {
  constructor(box, images, light) {
    this.scene = new THREE.Scene();
    const size = box.getSize(new THREE.Vector3()), longest = Math.max(...size), gap = longest * GAP;
    const { step, strong } = stepOf(longest), ink = light ? '#ffffff' : '#1c2430';
    const thin = new THREE.LineBasicNodeMaterial({ color: ink, transparent: true, opacity: light ? 0.04 : 0.16, depthWrite: false });
    const thick = new THREE.LineBasicNodeMaterial({ color: ink, transparent: true, opacity: light ? 0.12 : 0.42, depthWrite: false });
    this.walls = Object.entries(SIDES).map(([name, { from, right, up }]) => {
      const { center, width, height, depth } = faceOf(box, name), wall = new THREE.Group();
      wall.position.copy(center).addScaledVector(from, -(depth / 2 + (name === 'top' ? 0 : gap)));
      wall.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, from));

      const range = (axis, half) => { // along the picture, from the middle of the face; the floor stays the lower edge
        const middle = center.dot(axis), onFloor = axis.y > 0;
        return { middle, low: middle - half - (onFloor ? 0 : gap), high: middle + half + gap };
      };
      const x = range(right, width / 2), y = range(up, height / 2), lines = [[], []];
      const rule = (of, place) => {
        for (let i = Math.ceil(of.low / step - 1e-6); i * step <= of.high + step * 1e-6; i++) lines[i % strong ? 0 : 1].push(...place(i * step - of.middle));
      };
      rule(x, (at) => [at, y.low - y.middle, 0, at, y.high - y.middle, 0]);
      rule(y, (at) => [x.low - x.middle, at, 0, x.high - x.middle, at, 0]);
      const grid = new THREE.Group();
      [thin, thick].forEach((material, i) => {
        const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(lines[i], 3));
        if (lines[i].length) grid.add(new THREE.LineSegments(geometry, material));
      });
      wall.add(grid);

      let picture = null;
      if (images[name]) {
        const map = Object.assign(new THREE.Texture(images[name]), { colorSpace: THREE.SRGBColorSpace, anisotropy: 8, needsUpdate: true });
        picture = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false }));
        picture.position.z = longest * 1e-4;
        picture.renderOrder = -1;
        wall.add(picture);
      }
      this.scene.add(wall);
      return { name, wall, grid, picture, from };
    });
  }

  /** Shows the walls that the camera sees from inside, and in a flat view only the wall behind the model. */
  look(camera, view, { reference, grid, opacity }) {
    const eye = new THREE.Vector3();
    let shown = false;
    for (const { name, wall, grid: lines, picture, from } of this.walls) {
      wall.visible = view ? name === view : eye.copy(camera.position).sub(wall.position).dot(from) > 0;
      lines.visible = grid;
      if (picture) {
        picture.visible = reference === 'behind' || (reference === 'over' && !view); // over the model only in a flat view
        picture.material.opacity = opacity;
      }
      shown ||= wall.visible && Boolean(grid || picture?.visible);
    }
    return shown;
  }

  dispose() {
    this.scene.traverse((object) => {
      object.geometry?.dispose();
      object.material?.map?.dispose();
      object.material?.dispose();
    });
  }
}

/** Compares the silhouette of the model with the picture: a coloured picture, the match, and how far each edge of the model is out in metres. */
export async function compare(stage, side) {
  const { box: target, images } = stage.reference, { right, up } = SIDES[side];
  const box = target.clone();
  if (!stage.region) box.union(stage.box).expandByScalar(Math.max(...box.getSize(new THREE.Vector3())) * 0.03); // a region cuts the model at its box
  const face = faceOf(box, side), scale = COMPARED / Math.max(face.width, face.height); // px per metre
  const width = Math.ceil((face.width * scale) / 64) * 64, height = Math.ceil((face.height * scale) / 64) * 64; // WebGPU reads rows of 256 bytes
  const model = await stage.silhouette(side, box, width / scale, height / scale, width, height);

  const canvas = Object.assign(document.createElement('canvas'), { width, height }), paint = canvas.getContext('2d', { willReadFrequently: true });
  const goal = faceOf(target, side), shift = goal.center.clone().sub(face.center);
  paint.drawImage(images[side], width / 2 + (shift.dot(right) - goal.width / 2) * scale, height / 2 - (shift.dot(up) + goal.height / 2) * scale, goal.width * scale, goal.height * scale);
  const drawn = paint.getImageData(0, 0, width, height), { data } = drawn;
  const edges = [0, 1].map(() => ({ left: width, right: -1, top: height, bottom: -1 }));
  let both = 0, either = 0;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, flags = [model[i] > 127, data[i * 4 + 3] > 127];
    flags.forEach((solid, k) => {
      if (!solid) return;
      const edge = edges[k];
      if (x < edge.left) edge.left = x;
      if (x > edge.right) edge.right = x;
      if (y < edge.top) edge.top = y;
      if (y > edge.bottom) edge.bottom = y;
    });
    if (flags[0] && flags[1]) both += 1;
    if (flags[0] || flags[1]) either += 1;
    data.set(!flags[0] && !flags[1] ? [0, 0, 0, 0] : flags[0] && flags[1] ? SAME : [...(flags[0] ? OUTSIDE : MISSING), 190], i * 4);
  }
  paint.putImageData(drawn, 0, 0);
  const [own, wanted] = edges, metres = (px) => Number((px / scale).toFixed(3)), empty = own.right < 0;
  return {
    canvas, center: face.center, width: width / scale, height: height / scale,
    result: {
      view: side, match: Number((both / either).toFixed(4)),
      out: empty ? null : { left: metres(wanted.left - own.left), right: metres(own.right - wanted.right), top: metres(wanted.top - own.top), bottom: metres(own.bottom - wanted.bottom) },
    },
  };
}
