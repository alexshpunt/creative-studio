import * as THREE from 'three/webgpu';

/** The way between the window and the world, for the flat camera and for the fisheye. `bend` gives the fisheye of the shot, or null. */
export function optics(camera, bend) {
  const ray = new THREE.Raycaster();

  /** Where a point of the world is in the window. */
  function flat(point) {
    const lens = bend(), p = point.clone();
    if (!lens) {
      p.project(camera);
      return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight, front: p.z < 1 };
    }
    const { x, y, height, aspect, wide } = lens, d = p.applyMatrix4(camera.matrixWorldInverse).normalize();
    const far = Math.hypot(d.x, d.y) || 1, r = Math.acos(THREE.MathUtils.clamp(-d.z, -1, 1)) / wide;
    return { x: ((x + ((d.x / far) * r * height) / aspect + 1) / 2) * innerWidth, y: ((1 - y - (d.y / far) * r * height) / 2) * innerHeight, front: true };
  }

  /** The ray from the eye through a point of the window. */
  function aim(left, top) {
    const lens = bend(), at = new THREE.Vector2((left / innerWidth) * 2 - 1, 1 - (top / innerHeight) * 2);
    ray.near = 0; ray.far = Infinity;
    if (!lens) ray.setFromCamera(at, camera);
    else {
      const { x, y, height, aspect, wide } = lens, p = new THREE.Vector3(((at.x - x) * aspect) / height, (at.y - y) / height, 0), r = p.length() || 1e-6, angle = r * wide;
      ray.set(camera.position, new THREE.Vector3((p.x / r) * Math.sin(angle), (p.y / r) * Math.sin(angle), -Math.cos(angle)).transformDirection(camera.matrixWorld));
    }
    return ray;
  }
  return { flat, aim };
}
