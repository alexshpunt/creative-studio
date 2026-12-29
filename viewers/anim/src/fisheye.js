import * as THREE from 'three/webgpu';
import { Fn, cubeTexture, dFdx, dFdy, length, min, max, positionGeometry, uniform, vec2, vec3, vec4 } from 'three/tsl';

// A real fisheye: the camera looks in all directions at once (a cube), and the lens bends that onto the picture. The angle
// from the middle grows evenly with the distance from it. A flat projection cannot show such a wide angle.
export class Fisheye {
  #eye; #sun; #quad;
  #turn = uniform(new THREE.Matrix3()); #middle = uniform(new THREE.Vector2()); #reach = uniform(new THREE.Vector2()); #wide = uniform(1);

  constructor(size, sun) {
    const cube = new THREE.CubeRenderTarget(size, { type: THREE.HalfFloatType });
    this.#eye = new THREE.CubeCamera(0.05, 200, cube);
    this.#sun = sun;
    const seen = (p) => {
      const r = length(p), angle = min(r.mul(this.#wide), 3.1), edge = min(r.div(2.04), 1);
      const ray = this.#turn.mul(vec3(p.div(max(r, 1e-6)).mul(angle.sin()), angle.cos().negate()));
      return cubeTexture(cube.texture, ray).rgb.mul(edge.pow(4).mul(0.3).oneMinus());
    };
    const material = new THREE.NodeMaterial();
    material.depthTest = material.depthWrite = false;
    material.fragmentNode = Fn(() => {
      // Nine looks for each pixel make the edges smooth: a cube has no antialiasing of its own.
      const p = positionGeometry.xy.sub(this.#middle).mul(this.#reach).toVar(), step = vec2(dFdx(p.x), dFdy(p.y)).div(3).toVar();
      const sum = vec3(0).toVar();
      for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1]) sum.addAssign(seen(p.add(step.mul(vec2(i, j)))));
      return vec4(sum.div(9), 1);
    })();
    this.#quad = new THREE.QuadMesh(material);
  }

  // `frame` is the 16:9 picture inside the canvas: its middle and half its height, in the units of the canvas from -1 to 1.
  render(renderer, scene, camera, { x = 0, y = 0, height = 1, aspect = 16 / 9 } = {}) {
    camera.updateMatrixWorld();
    this.#eye.position.copy(camera.position);
    this.#sun.shadow.autoUpdate = false; // one shadow for all six sides
    this.#sun.shadow.needsUpdate = true;
    this.#eye.update(renderer, scene);
    this.#sun.shadow.autoUpdate = true;
    this.#turn.value.setFromMatrix4(camera.matrixWorld);
    this.#middle.value.set(x, y);
    this.#reach.value.set(aspect / height, 1 / height);
    this.#wide.value = THREE.MathUtils.degToRad(camera.fov / 2);
    this.#quad.render(renderer);
  }
}
