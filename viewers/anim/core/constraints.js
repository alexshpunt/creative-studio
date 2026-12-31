// Constraints on parts of a simulated body, after the constraint events of Endorphin: what a part may not do for a while.
// { on: 'hips', turn: [0, 1, 1], move: [1, 0, 0], from: 0.7, to: 1.6 }   he turns only around x, and does not drift to the side
//
// `move` and `turn` are strengths along the axes of the world, one number or [x, y, z]: 0 is free, 1 is hard, 0.05 to 0.3 only guides.
// With one of them, the other is free (Lock Position, Lock Orientation). With none, both are 1 (Lock).
// `on` is a bone or a list of bones. The part is held where it is when the constraint begins, or
//   path: (t) => ({ x, y, z, pitch, yaw, roll })  on a way from there, in metres and degrees: a soft one steers him
//   parent: 'spine3'  as it is to another bone, which feels nothing (Lock With Parent)
//   join: 'shinL'     the same, and the other bone is pulled back (Join Bodies)
//   offset: false     without the distance to the other bone: `at` on this one is pulled to the point `there` on the other.
//                     Without another bone the way is not measured from the start but from the origin of the world
// `when: 'touch'` waits for a contact with the floor or a prop from `from` on, and lasts for `stay` seconds or up to `to` (Hold).
// `damp` above 1 calms a soft one that swings: it only knows the weight of the part, not of the body that hangs on it.
// `blend` is the time in which it takes hold. `name` lets the muscles ask `feel.held(name)`: seconds since it took hold, or -1.
import * as THREE from 'three';

const HARD = 150; // 1/s: how fast a hard constraint takes an error back
const V = (v = [0, 0, 0]) => new THREE.Vector3(...v), rad = THREE.MathUtils.degToRad;
const three = (v = 0) => (Array.isArray(v) ? v : [v, v, v]);

/** The strengths of a constraint: { move, turn }, each [x, y, z]. */
export function strengths({ move, turn }) {
  const all = move === undefined && turn === undefined;
  return { move: three(all ? 1 : move), turn: three(all ? 1 : turn) };
}

const long = (q) => { // the shortest rotation as a vector
  const s = q.w < 0 ? -1 : 1, v = V([q.x, q.y, q.z]).multiplyScalar(s), sin = v.length();
  return sin < 1e-9 ? v.multiplyScalar(2) : v.multiplyScalar((2 * Math.atan2(sin, q.w * s)) / sin);
};
/** How far a part has turned away, axis by axis. A big turn around a free axis must not look like an error of the others. */
export function away(q, turn) {
  const free = turn.filter((s) => s === 0).length;
  if (turn.every((s) => s === turn[0])) return long(q);
  // The rotation is split into a turn around one axis and a swing of that axis.
  const i = free === 2 ? turn.findIndex((s) => s > 0) : turn.indexOf(Math.min(...turn)), part = [q.x, q.y, q.z][i];
  const twist = new THREE.Quaternion(...[0, 1, 2].map((k) => (k === i ? part : 0)), q.w), size = twist.length();
  if (size < 1e-6) return V();
  twist.normalize();
  return long(q.clone().multiply(twist.clone().invert())).setComponent(i, long(twist).getComponent(i));
}

/** The bodies that touch the floor or a prop now. `names` are the bodies of MuJoCo in their order, the first one is the world. */
export function touched(model, data, names) {
  const touch = new Set(), contacts = data.contact;
  for (let i = 0; i < data.ncon; i++) {
    const c = contacts.get(i), [a, b] = [c.geom1, c.geom2].map((g) => names[model.geom_bodyid[g]]);
    c.delete();
    if (a === 'world' || b === 'world') touch.add(a === 'world' ? b : a);
  }
  contacts.delete();
  return touch;
}

/** Holds the parts of one simulated body. Call `apply(t)` before every step, after `shove`. */
export class Holds {
  constructor(model, data, list = [], { index, touching = () => new Set() }) {
    Object.assign(this, { data, index, touching });
    const heavy = (i) => [1 / model.body_invweight0[2 * i], 1 / model.body_invweight0[2 * i + 1]];
    this.items = list.flatMap((c) => [c.on].flat().map((bone) => {
      const i = index(bone), other = c.parent ?? c.join, j = other ? index(other) : -1;
      if (!(i > 0) || (other && !(j > 0))) throw new Error(`a constraint on an unknown bone "${i > 0 ? other : bone}"`);
      const [a, b] = [heavy(i), c.join ? heavy(j) : [Infinity, Infinity]];
      return { c, bone, i, j, mass: Math.min(a[0], b[0]), inertia: Math.min(a[1], b[1]), ...strengths(c), start: null, done: false };
    }));
  }

  /** Seconds since a named constraint took hold, or -1. */
  held = (name) => { const on = this.items.filter((item) => item.c.name === name && item.start !== null); return on.length ? this.t - Math.min(...on.map((item) => item.start)) : -1; };

  state(i, at) {
    const { xpos, xquat, cvel, subtree_com: com } = this.data, get = (list, k) => V([list[k], list[k + 1], list[k + 2]]);
    const q = new THREE.Quaternion(xquat[4 * i + 1], xquat[4 * i + 2], xquat[4 * i + 3], xquat[4 * i]), p = V(at).applyQuaternion(q).add(get(xpos, 3 * i)), w = get(cvel, 6 * i);
    return { q, p, w, v: get(cvel, 6 * i + 3).add(w.clone().cross(p.clone().sub(get(com, 3)))) };
  }

  push(i, p, force, torque, sign) {
    const { xfrc_applied: out, xipos } = this.data, arm = p.clone().sub(V([xipos[3 * i], xipos[3 * i + 1], xipos[3 * i + 2]]));
    [...force, ...torque.clone().add(arm.cross(force))].forEach((v, k) => { out[6 * i + k] += sign * v; });
  }

  apply(t) {
    this.t = t;
    let touching;
    for (const item of this.items) {
      const { c, bone, i, j, mass, inertia, move, turn } = item, until = Math.min(c.to ?? Infinity, item.start !== null && c.stay ? item.start + c.stay : Infinity);
      if (t < c.from || t > until) continue;
      if (item.start === null && c.when === 'touch' && !(touching ??= this.touching()).has(bone)) continue;
      const me = this.state(i, c.at), other = j > 0 ? this.state(j, c.there) : { p: V(), q: new THREE.Quaternion(), v: V(), w: V() }, back = other.q.clone().invert();
      if (item.start === null) {
        item.start = t;
        item.p = c.offset === false ? V() : me.p.clone().sub(other.p).applyQuaternion(back);
        item.q = c.offset === false ? new THREE.Quaternion() : back.clone().multiply(me.q);
      }
      const goal = item.p.clone().applyQuaternion(other.q), to = other.q.clone().multiply(item.q), v = other.v.clone().add(other.w.clone().cross(goal)), w = other.w.clone();
      goal.add(other.p);
      if (c.path) {
        const D = 1e-3, [a, b] = [c.path(t), c.path(t + D)], rot = ({ pitch = 0, yaw = 0, roll = 0 }) => new THREE.Quaternion().setFromEuler(new THREE.Euler(rad(pitch), rad(yaw), rad(roll), 'YXZ'));
        const [pa, pb] = [a, b].map(({ x = 0, y = 0, z = 0 }) => V([x, y, z]));
        goal.add(pa); v.add(pb.sub(pa).divideScalar(D));
        w.add(long(rot(b).multiply(rot(a).invert())).divideScalar(D)); to.premultiply(rot(a));
      }
      const x = c.blend ? Math.min(1, (t - item.start) / c.blend) : 1;
      const pull = (error, speed, strong, m) => V([0, 1, 2].map((k) => { const s = HARD * strong[k] * x; return -m * s * (s * error.getComponent(k) + 2 * (c.damp ?? 1) * speed.getComponent(k)); }));
      const force = pull(me.p.clone().sub(goal), me.v.clone().sub(v), move, mass);
      const torque = pull(away(me.q.clone().multiply(to.invert()), turn), me.w.clone().sub(w), turn, inertia);
      this.push(i, me.p, force, torque, 1);
      if (c.join) this.push(j, me.p, force, torque, -1);
    }
  }
}

const COLOR = 0x3f5f8f;

/**
 * Shows the `constraints` of the actors while they hold: a ring in the plane in which a part may turn (thick when it is led),
 * a small plate at a part that may not move away, a rope between two parts. `update(t)` after every change of the world.
 */
export function drawConstraints(world) {
  const group = new THREE.Group(), marks = [];
  const add = (geometry, opacity) => { const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity, side: THREE.DoubleSide })); group.add(mesh); return mesh; };
  for (const { item, rig } of Object.values(world.actors)) for (const c of item.constraints ?? []) for (const [i, bone] of [c.on].flat().entries()) {
    const { move, turn } = strengths(c), other = c.parent ?? c.join, strong = Math.max(...move, ...turn), opacity = strong > 0.5 ? 0.75 : 0.45;
    const free = turn.map((s, k) => (s ? -1 : k)).filter((k) => k >= 0), held = [0, 1, 2].filter((k) => turn[k]);
    const normal = free.length === 1 ? free[0] : held.length === 1 ? held[0] : -1, meshes = [];
    if (normal >= 0 && !i) { const ring = add(new THREE.TorusGeometry(c.path ? 0.36 : 0.42, c.path ? 0.012 : 0.006, 8, 64), opacity); ring.quaternion.setFromUnitVectors(V([0, 0, 1]), V([0, 1, 2].map((k) => (k === normal ? 1 : 0)))); ring.base = ring.quaternion.clone(); meshes.push(ring); }
    if (other) meshes.push(Object.assign(add(new THREE.CylinderGeometry(0.01, 0.01, 1, 8), opacity), { rope: other }));
    else if (normal < 0 && strong) meshes.push(add(new THREE.BoxGeometry(0.16, 0.012, 0.16), opacity));
    marks.push({ c, bone, rig, meshes });
  }
  const low = (rig, bone) => Math.min(...rig.parts.filter((p) => p.name === bone).flatMap(({ mesh, half }) => [-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => mesh.localToWorld(V([x * half.x, y * half.y, z * half.z])).y)))));
  const update = (t) => {
    for (const { c, bone, rig, meshes } of marks) {
      // A clip does not know the moment of a contact, but it is seen: the part is at the floor.
      const on = rig.root.visible && t >= c.from && t <= (c.to ?? Infinity) && (c.when !== 'touch' || low(rig, bone) < 0.03), a = on && rig.bones[bone].localToWorld(V(c.at));
      for (const mesh of meshes) {
        mesh.visible = on;
        if (!on) continue;
        mesh.position.copy(a);
        if (mesh.base) mesh.quaternion.copy(rig.root.quaternion).multiply(mesh.base);
        if (!mesh.rope) continue;
        const way = rig.bones[mesh.rope].localToWorld(V(c.there)).sub(a), size = Math.max(0.001, way.length());
        mesh.position.addScaledVector(way, 0.5);
        mesh.scale.y = size;
        mesh.quaternion.setFromUnitVectors(V([0, 1, 0]), way.divideScalar(size));
      }
    }
  };
  return { group, update };
}
