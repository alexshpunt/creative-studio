import * as THREE from 'three/webgpu';

// The virtual cameras of a clip. A camera is a function of the time, so the screen and the video show the same frame.
// Each returns { from, to, fov, roll }: metres in the world, the vertical angle of a 16:9 frame, degrees.
export const CAMERAS = ['side', 'default', 'follow'];
export const START = { from: [2.9, 1.6, 4.1], to: [0, 0.88, 0] };
const V = (...a) => new THREE.Vector3(...a);

// The lenses of the running camera. The operator goes closer with a short lens and further away with a long one, so the actor
// keeps his size and the space around him changes. `near` scales his distance. The fisheye sees 170 degrees across the corners.
const lens = (mm) => ({ fov: THREE.MathUtils.radToDeg(2 * Math.atan(10.125 / mm)), near: mm / 18 });
export const LENSES = { fisheye: { fov: 83, near: 0.6, fisheye: true }, '18 mm': lens(18), '24 mm': lens(24), '35 mm': lens(35), '50 mm': lens(50) };

// `around` are the obstacles of the environment, see `blocks`.
export function cameras(clip, world, bounds, glass = 'fisheye', around = []) {
  const { side, follow } = clip.cameras ?? {};
  const still = { fov: 30, ...(side ?? { from: [bounds.radius / Math.sin(Math.PI / 12), bounds.center.y, bounds.center.z], to: bounds.center.toArray() }) };
  return { side: () => still, follow: chase(clip, world, { ...follow, ...LENSES[glass], around }) };
}

// A camera is a thing with a size: it never goes through a prop or the floor.
const ROOM = 0.35;
const obstacle = (body, out) => ({ into: out.clone().invert(), out, body, box: body.clone().expandByScalar(ROOM) });
// The origin of a prop is in the middle of its bottom.
export const obstacles = (world) => Object.values(world.props).map(({ mesh, half }) => obstacle(
  new THREE.Box3(V(-half.x, 0, -half.z), V(half.x, 2 * half.y, half.z)), mesh.matrixWorld.clone(),
));
// The same for boxes that stand still in the world.
export const blocks = (boxes) => boxes.map((body) => obstacle(body, new THREE.Matrix4()));
// Moves a point out of the props over the nearest face, and takes the speed into that face away.
export function keepOut(point, solid, speed) {
  for (const { into, out, box } of solid) {
    const p = point.clone().applyMatrix4(into);
    if (!box.containsPoint(p)) continue;
    const faces = ['x', 'y', 'z'].flatMap((a) => [[box.max[a] - p[a], a, 1], [p[a] - box.min[a], a, -1]]);
    const floor = (f) => V().copy(p).setComponent('xyz'.indexOf(f[1]), p[f[1]] + f[0] * f[2]).applyMatrix4(out).y > 0.05;
    const [depth, axis, side] = faces.filter(floor).sort((a, b) => a[0] - b[0])[0];
    const normal = V();
    normal[axis] = side;
    normal.transformDirection(out);
    point.addScaledVector(normal, depth);
    speed?.addScaledVector(normal, -Math.min(0, speed.dot(normal)));
  }
  point.y = Math.max(point.y, 0.1);
}
// The last place on the way from the eye to `place` that no body hides, with room for the camera.
function inSight(eye, place, solid) {
  let end = place;
  for (const { into, out, body, box } of solid) {
    const a = eye.clone().applyMatrix4(into), b = end.clone().applyMatrix4(into), hit = V();
    const ray = new THREE.Ray(a, b.clone().sub(a).normalize()), blocked = (by) => ray.intersectBox(by, hit) && hit.distanceTo(a) < b.distanceTo(a);
    if (box.containsPoint(a) || !blocked(body)) continue;
    if (blocked(box)) end = hit.clone().applyMatrix4(out);
  }
  return end;
}

// A runner with a camera low above the floor. He knows where the actor goes, so he starts a little early, but he has a
// mass: springs carry the camera and the eye. `offset` is his place: to the left, above the floor, ahead of the actor.
function chase(clip, world, { actor = Object.keys(world.actors)[0], offset = () => [1.1, 0.35, -2.4], fov, near, fisheye, around }) {
  const STEP = 1 / 120, LEAD = 0.1, count = Math.ceil(clip.duration / STEP) + 1, solid = [];
  const hips = Array.from({ length: count }, (_, i) => {
    world.update(Math.min(i * STEP, clip.duration - 1e-4));
    solid.push([...obstacles(world), ...around]);
    return world.actors[actor].rig.bones.hips.getWorldPosition(V());
  });
  const spring = (goal, stiffness, limit = () => {}) => {
    const at = goal(0, null), speed = V();
    return hips.map((_, i) => {
      for (let n = 0; n < 4; n++) {
        speed.addScaledVector(goal(i, at).sub(at).multiplyScalar(stiffness ** 2).addScaledVector(speed, -2 * stiffness), STEP / 4);
        at.addScaledVector(speed, STEP / 4);
        limit(at, i, speed);
      }
      return at.clone();
    });
  };
  const ahead = (i) => hips[Math.min(count - 1, i + Math.round(LEAD / STEP))];
  // His place never lies behind a wall: it comes closer to the actor until he sees him. When a wall still comes between
  // them, he goes over it.
  const body = spring((i, at) => {
    const [x, y, z] = offset(i * STEP), p = ahead(i), place = inSight(p, V(p.x + x * near, y, p.z + z * near), solid[i]);
    const hiding = at ? solid[i].filter((s) => inSight(p, at, [s]) !== at) : [];
    if (hiding.length) place.y = Math.max(...hiding.map(({ box, out }) => box.clone().applyMatrix4(out).max.y)) + 0.5;
    return place;
  }, 9, (at, i, speed) => keepOut(at, solid[i], speed));
  const eye = spring((i) => ahead(i).clone().add(V(0, 0.08, 0)), 17);
  const wave = (t, hz, phase) => Math.sin(2 * Math.PI * (hz * t + phase));
  return (t) => {
    const i = THREE.MathUtils.clamp(t / STEP, 0, count - 1.001), n = Math.floor(i), f = i - n;
    const from = body[n].clone().lerp(body[n + 1], f), to = eye[n].clone().lerp(eye[n + 1], f);
    // The hand that holds the camera: it breathes when he stands and takes his steps when he runs.
    const pace = Math.min(1, (clip.speed ?? body[n + 1].distanceTo(body[n]) / STEP) / 6);
    from.x += 0.012 * wave(t, 0.53, 0.1) + 0.018 * pace * wave(t, 1.45, 0.3);
    from.y += 0.01 * wave(t, 0.71, 0.6) + 0.022 * pace * wave(t, 2.9, 0);
    to.x += 0.015 * wave(t, 0.63, 0.4) + 0.02 * pace * wave(t, 1.45, 0.55);
    to.y += 0.015 * wave(t, 0.47, 0.8) + 0.025 * pace * wave(t, 2.9, 0.2);
    return { from: from.toArray(), to: to.toArray(), fov, fisheye, roll: 0.5 * wave(t, 0.41, 0.2) + 0.9 * pace * wave(t, 1.45, 0.1) };
  };
}
