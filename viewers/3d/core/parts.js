// Parts: solids with a material, a name and a place in the scene.
import { BufferAttribute, BufferGeometry, Euler, Float32BufferAttribute, Group, InstancedMesh, MathUtils, Matrix4, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { Quads } from './quads.js';
import { Manifold, paints } from './solids.js';

const CREASE = 40; // degrees: a harder edge than this stays sharp

function place(object, { name = '', at = [0, 0, 0], turn = [0, 0, 0], scale = 1 } = {}) {
  object.name = name;
  object.position.set(...at);
  object.rotation.set(...turn.map(MathUtils.degToRad));
  object.scale.setScalar(scale);
  return object;
}

/** A solid or quads with a material. Give it a `name`: the user sees it on a click and `check` reports by it.
 * `at` is a position, `turn` are degrees around x, y, z. Quads take one material, or one for each tag: { sole: rubber, upper: leather }. */
export function part(shape, material, { crease = CREASE, ...where } = {}) {
  const made = shape instanceof Quads ? quadMesh(shape, material, where.name) : solidMesh(shape, material, crease, where.name);
  made.castShadow = made.receiveShadow = true;
  return place(made, where);
}

function solidMesh(solid, material, crease, name = 'a part') {
  if (solid.isEmpty()) throw new Error(`The solid of ${name} is empty`);
  const { geometry, ids } = surface(solid, crease);
  const made = new Mesh(geometry, ids.length > 1 ? ids.map((id) => paints.get(id) ?? material) : paints.get(ids[0]) ?? material);
  made.userData.solid = solid;
  return made;
}

/** One mesh with a run of indices for each tag, so submeshes share their points and leave no gap. Only at the rims of the charts of `unwrap` a point
 * is there twice. */
function quadMesh(quads, material, name = 'a part') {
  const { index, uv, names, counts } = quads.triangles(), geometry = new BufferGeometry(), many = !material.isMaterial;
  for (const tag of names) if (many && !material[tag]) throw new Error(`${name} has faces with the tag "${tag}", but no material for it`);
  const numbers = new Map(), from = [], spots = [];
  const place = (i, k) => {
    const key = `${i},${uv[k]}`;
    if (!numbers.has(key)) { numbers.set(key, from.push(i) - 1); spots.push(...uv[k]); }
    return numbers.get(key);
  };
  const order = uv ? index.map(place) : index, spread = (list) => new Float32BufferAttribute((uv ? from.map((i) => list[i]) : list).flat(), 3);
  geometry.setAttribute('position', spread(quads.points));
  geometry.setAttribute('normal', spread(quads.normals()));
  if (uv) geometry.setAttribute('uv', new Float32BufferAttribute(spots, 2));
  geometry.setIndex(order);
  counts.reduce((from, count, i) => { geometry.addGroup(from, count, i); return from + count; }, 0);
  const made = new Mesh(geometry, names.map((tag) => (many ? material[tag] : material)));
  Object.assign(made.userData, { quads, tags: names });
  return made;
}

/** Quads without open rims as a solid, for `cut`, `union` and `check`. */
export function solidOf(quads) {
  const open = quads.rims();
  if (open.length) throw new Error(`${open.length} open rims, the first near ${quads.points[open[0][0]].map((n) => n.toFixed(3)).join(', ')}`);
  return new Manifold({ numProp: 3, vertProperties: new Float32Array(quads.points.flat()), triVerts: new Uint32Array(quads.triangles().index) });
}

/** A left part of a body and its mirror image on the other side of x: `left shoe` and `right shoe`. */
export function pair(left, material, name) {
  const right = left instanceof Quads ? left.reflect() : left.mirror([1, 0, 0]);
  return [part(left, material, { name: `left ${name}` }), part(right, material, { name: `right ${name}` })];
}

/** Parts that move together. */
export function group(where, ...children) {
  const made = place(new Group(), where);
  if (children.length) made.add(...children.flat());
  return made;
}

/** Many copies of one part in one draw call. `places` is a list of { at, turn, scale }. Use it from about ten copies. */
export function copies(source, places) {
  const made = new InstancedMesh(source.geometry, source.material, places.length);
  places.forEach(({ at = [0, 0, 0], turn = [0, 0, 0], scale = 1 }, i) => {
    const spin = new Quaternion().setFromEuler(new Euler(...turn.map(MathUtils.degToRad)));
    made.setMatrixAt(i, new Matrix4().compose(new Vector3(...at), spin, new Vector3().setScalar(scale)));
  });
  made.name = source.name;
  made.userData.solid = source.userData.solid;
  made.castShadow = made.receiveShadow = true;
  return made;
}

/** Calls `make(angle in degrees, index)` for `count` places around a circle. */
export const around = (count, make) => Array.from({ length: count }, (_, i) => make((360 * i) / count, i));

/** Random numbers that are the same in every run: `const r = random(7); r(); r(-1, 1)`. Never use Math.random in a scene. */
export function random(seed) {
  let state = seed * 2654435761;
  return (min = 0, max = 1) => {
    state = (state + 0x6d2b79f5) | 0;
    let n = Math.imul(state ^ (state >>> 15), 1 | state);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return min + (((n ^ (n >>> 14)) >>> 0) / 2 ** 32) * (max - min);
  };
}

/** The triangles of a solid with normals. Large faces weigh more, so a flat face next to a bevel stays flat to the light. A face
 * counts as a whole, by its area and its angle at the corner: a cut splits it into triangles in any way, and the light must not see it. */
function surface(solid, crease) {
  const { numProp, vertProperties, triVerts, mergeFromVert, mergeToVert, runIndex, runOriginalID, faceID } = solid.getMesh();
  const count = triVerts.length / 3, limit = Math.cos(MathUtils.degToRad(crease));
  const same = Uint32Array.from({ length: vertProperties.length / numProp }, (_, i) => i);
  mergeFromVert.forEach((from, i) => { same[from] = mergeToVert[i]; });

  const position = new Float32Array(count * 9), normal = new Float32Array(count * 9);
  const facing = new Float32Array(count * 3), area = new Map(), angle = new Float32Array(count * 3), touching = Array.from(same, () => []);
  const corners = [new Vector3(), new Vector3(), new Vector3()], [a, b] = [new Vector3(), new Vector3()];
  for (let t = 0; t < count; t++) {
    corners.forEach((corner, k) => {
      const i = t * 3 + k;
      corner.fromArray(vertProperties, triVerts[i] * numProp).toArray(position, i * 3);
      touching[same[triVerts[i]]].push(i);
    });
    corners.forEach((corner, k) => {
      angle[t * 3 + k] = a.subVectors(corners[(k + 1) % 3], corner).angleTo(b.subVectors(corners[(k + 2) % 3], corner));
    });
    a.subVectors(corners[1], corners[0]).cross(b.subVectors(corners[2], corners[0]));
    area.set(faceID[t], (area.get(faceID[t]) ?? 0) + a.length());
    a.normalize().toArray(facing, t * 3);
  }
  for (let i = 0; i < count * 3; i++) {
    const own = Math.floor(i / 3) * 3;
    a.set(0, 0, 0);
    for (const other of touching[same[triVerts[i]]]) {
      const t = Math.floor(other / 3);
      b.fromArray(facing, t * 3);
      if (facing[own] * b.x + facing[own + 1] * b.y + facing[own + 2] * b.z >= limit) a.addScaledVector(b, area.get(faceID[t]) * angle[other]);
    }
    if (a.lengthSq() === 0) a.fromArray(facing, own);
    a.normalize().toArray(normal, i * 3);
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  const ids = [...new Set(runOriginalID)];
  if (ids.length > 1) runOriginalID.forEach((id, run) => geometry.addGroup(runIndex[run], runIndex[run + 1] - runIndex[run], ids.indexOf(id)));
  return { geometry, ids };
}
