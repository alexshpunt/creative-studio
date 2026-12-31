// The objects of a scene as the layers of the shared inspector. An ID is the path of names in the script, such as `stool/legs/leg 1`,
// so it stays the same when the scene is built again.
import { Box3, Matrix4, Vector3 } from 'three/webgpu';

const LAMP = 0.1; // metres: the box of a layer without a surface, such as a light
const hasSurface = (object) => Boolean(object.isMesh || object.isLine || object.isPoints || object.isSprite);

export class Layers {
  #items = new Map(); // id → { object, path, alone }
  #owners = new Map(); // what draws → the id of its layer, and its own mask of Three.js

  constructor(root) {
    this.tree = this.#list(root.children, null);
  }

  /** The layers of these objects. A group without a name gives its children to the layer above it. A light without a name belongs to that layer. */
  #list(objects, parent) {
    return objects.flatMap((object) => {
      const drawn = hasSurface(object), { name } = object;
      if (object.isLight && !name && parent) this.#own(object, parent);
      if (!name && !drawn) return this.#list(object.children, parent);

      const id = this.#free([parent, name || 'unnamed part'].filter(Boolean).join('/'));
      const item = { object, path: name ? id : this.#items.get(parent)?.path ?? '', alone: false };
      this.#items.set(id, item);
      if (drawn || object.isLight) this.#own(object, id);
      const children = this.#list(object.children, id);
      if (drawn && children.length) children.unshift(this.#surface(id, item));
      if (![...this.#owners.values()].some((owner) => owner.id === id || owner.id.startsWith(`${id}/`))) {
        this.#items.delete(id); // nothing to see in it
        return [];
      }
      return [{ id, name: name || 'Unnamed part', ...children.length && { children } }];
    });
  }
  /** A mesh can hold other parts. Its own surface is then a layer beside them, so each can show alone. */
  #surface(parent, item) {
    const id = this.#free(`${parent}/surface`);
    this.#items.set(id, { ...item, alone: true });
    this.#own(item.object, id);
    return { id, name: 'Surface' };
  }
  #own(object, id) { this.#owners.set(object, { id, mask: object.layers.mask }); }
  /** Two objects with one name in one group: the second is `leg~2`. */
  #free(wanted) {
    let id = wanted;
    for (let i = 2; this.#items.has(id); i++) id = `${wanted}~${i}`;
    return id;
  }

  object(id) { return this.#items.get(id)?.object; }
  /** The names that lead to it in the script. */
  path(id) { return this.#items.get(id).path; }
  /** The layer of an object, or of the nearest object around it that has one. */
  of(object) {
    for (let o = object; o; o = o.parent) if (this.#owners.has(o)) return this.#owners.get(o).id;
    return null;
  }

  /** Draws only the layers for which `visible(id)` is true. It leaves `visible` of the objects to the script, which can change it in `update`. A ray does not hit what is not drawn. */
  show(visible) {
    for (const [object, { id, mask }] of this.#owners) object.layers.mask = visible(id) ? mask : 0;
  }

  /** The corners of its box in the world. The box turns with the layer. Bits 1, 2 and 4 of a number are the sides of x, y and z. */
  corners(id) {
    const { object, alone } = this.#items.get(id), box = new Box3(), home = object.matrixWorld.clone().invert(), matrix = new Matrix4();
    const add = (part) => { if (hasSurface(part)) box.union(boundsOf(part).applyMatrix4(matrix.multiplyMatrices(home, part.matrixWorld))); };
    if (alone) add(object);
    else object.traverse(add);
    if (box.isEmpty()) box.setFromCenterAndSize(new Vector3(), new Vector3().setScalar(LAMP));
    return cornersOf(box).map((corner) => corner.applyMatrix4(object.matrixWorld));
  }
}

export function cornersOf({ min, max }) {
  return Array.from({ length: 8 }, (_, i) => new Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
}

/** The box of one object in its own space. Copies and bones give a mesh a box that its geometry does not know. */
function boundsOf(part) {
  const source = part.computeBoundingBox ? part : part.geometry;
  source.computeBoundingBox();
  return source.boundingBox.clone();
}
