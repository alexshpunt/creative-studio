// Forces on parts of a simulated body: a shove, a kick, a rope, wind. The physics does the rest.
// { on: 'spine3', at: [0, 0.1, 0.1], push: [0, 0, -400], from: 1, to: 1.2 }
// `on` is a bone, `at` a point in its space (the middle of its mass without it): a push beside the middle also turns the body.
// `push` is in newtons, in the world or, with `in: 'body'`, in the space of the bone. It swells and fades like a real shove, with this peak.
// `push(t, at)` gives the force itself, moment by moment, for a rope or wind. `spin` is a torque in N·m, by the same rules.
import * as THREE from 'three';

const V = (v = [0, 0, 0]) => new THREE.Vector3(...v);
export const MASS = 75; // kg, as in core/body.js

const swell = ({ from, to }, t) => (t < from || t > to ? 0 : Math.sin((Math.PI * (t - from)) / (to - from)));
const now = (value, force, t, at) => (typeof value === 'function' ? (t < force.from || t > force.to ? V() : V(value(t, at))) : V(value).multiplyScalar(swell(force, t)));

/** What a push gives the whole body: { impulse } in N·s and { speed } in m/s, along its direction. Only for a push that is a list. */
export function impulse({ push, from, to }) {
  const size = (V(push).length() * 2 * (to - from)) / Math.PI;
  return { impulse: size, speed: size / MASS };
}

/**
 * Puts the forces of the moment on the body of MuJoCo. Call it before every step.
 * `space` tells how its bodies relate to our bones: `index(bone)`, `turn(bone, quaternion)` to ours, the axes `there` and `back`,
 * and `scale` for a body that is lighter than ours: the same newtons then give the same speed.
 */
export function shove(data, forces, t, { index, turn = (_, q) => q, there = (v) => v, back = (v) => v, scale = 1 }) {
  const { xfrc_applied: out, xipos, xpos, xquat } = data;
  out.fill(0);
  for (const force of forces) {
    if (t < force.from || t > force.to) continue;
    const i = index(force.on);
    if (!(i > 0)) throw new Error(`a force on an unknown bone "${force.on}"`);
    const get = (list) => back(V([list[3 * i], list[3 * i + 1], list[3 * i + 2]]));
    const spin = turn(force.on, new THREE.Quaternion(xquat[4 * i + 1], xquat[4 * i + 2], xquat[4 * i + 3], xquat[4 * i])), middle = get(xipos);
    const at = force.at ? V(force.at).applyQuaternion(spin).add(get(xpos)) : middle.clone();
    const [push, torque] = [force.push, force.spin].map((v) => { const f = now(v, force, t, at); return force.in === 'body' ? f.applyQuaternion(spin) : f; });
    torque.add(at.sub(middle).cross(push));
    [...there(push), ...there(torque)].forEach((v, k) => { out[6 * i + k] += v * scale; });
  }
}

const STAY = 0.25; // s: a shove is short, the eye needs longer
const LONG = 1 / 1800; // m for a newton

/** Red arrows that push the actors of a world where their `forces` do. `update(t)` after every change of the world. */
export function drawForces(world) {
  const group = new THREE.Group(), arrows = [];
  for (const { item, rig } of Object.values(world.actors)) for (const force of item.forces ?? []) {
    const arrow = new THREE.ArrowHelper(V([0, 0, 1]), V(), 1, 0xe03020), material = new THREE.MeshBasicMaterial({ color: 0xe03020, transparent: true });
    arrow.line.removeFromParent(); // a line is one pixel wide
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 12).translate(0, 0.5, 0), material);
    arrow.cone.material = material;
    arrow.add(shaft);
    group.add(arrow);
    arrows.push({ arrow, shaft, material, force, rig });
  }
  const update = (t) => {
    for (const { arrow, shaft, material, force, rig } of arrows) {
      const on = rig.root.visible && force.push && t >= force.from && t <= force.to + STAY, bone = rig.bones[force.on];
      arrow.visible = Boolean(on);
      if (!on) continue;
      const tip = bone.localToWorld(V(force.at)), space = force.in === 'body' ? bone : rig.root;
      const push = (typeof force.push === 'function' ? now(force.push, force, Math.min(t, force.to), rig.root.worldToLocal(tip.clone())) : V(force.push)).applyQuaternion(space.getWorldQuaternion(new THREE.Quaternion()));
      const length = THREE.MathUtils.clamp(push.length() * LONG, 0.25, 0.9), way = push.normalize();
      material.opacity = 1 - THREE.MathUtils.smoothstep(t, force.to, force.to + STAY);
      arrow.position.copy(tip).addScaledVector(way, -length);
      arrow.setDirection(way);
      shaft.scale.y = length - 0.1;
      arrow.cone.scale.set(0.09, 0.12, 0.09);
      arrow.cone.position.y = length;
      arrow.cone.updateMatrix(); // three.js does not do it for this part
    }
  };
  return { group, update };
}
