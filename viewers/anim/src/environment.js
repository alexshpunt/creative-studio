import * as THREE from 'three/webgpu';
import { blocks } from './cameras.js';

const REFLECTIONS = { at: new THREE.Vector3(0, 1, 5), near: 0.1, far: 200, size: 512 };

/** A place around a clip, from a file in environments/. The clip does not know it: the actors, the contacts and the checks stay the same. */
export async function build(name) {
  const { default: make, solids, covers, look } = await import(`/environments/${name}.js`);
  const { group, sky } = await make();
  let reflections = null;

  // What the wet ground and the metal reflect: the place itself, seen once from its middle.
  function reflection(renderer) {
    if (!reflections) {
      const scene = new THREE.Scene(), parent = group.parent;
      scene.background = sky;
      scene.add(new THREE.HemisphereLight(look.ambient.sky, look.ambient.ground, 2.5), group);
      const maker = new THREE.PMREMGenerator(renderer);
      reflections = maker.fromScene(scene, 0, REFLECTIONS.near, REFLECTIONS.far, { size: REFLECTIONS.size, position: REFLECTIONS.at }).texture;
      if (parent) parent.add(group);
      else group.removeFromParent();
    }
    return reflections;
  }
  return { name, group, sky, covers, look, reflection, solids: blocks(solids) };
}
