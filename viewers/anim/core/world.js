// Everything a file in animations/ puts on the stage, for any moment in time.
// A file with only `pose` is a scene with one actor on the empty floor. The format is in the skill animate-character.
//
// An actor is built in layers: the scripted pose and placement, then physics, contacts and collisions.
// Each layer works only in its time windows and with its weight; `on` switches a whole layer off.
import * as THREE from 'three';
import { Rig, SIZE, turn } from './rig.js';
import { Collider } from './collide.js';
import { actorId, actorsOf, boneId, layersOf, present, propId } from './layers.js';
import { boxOf, centerOfMass, corners, flight, massPoints, roll } from './physics.js';

export const LAYERS = ['physics', 'contacts', 'collisions'];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// Seams: where the script hands over to the physics, the body goes on as it moved before and settles over SEAM seconds.
const SEAM = 0.15, EDGE = 0.002, DT = 1 / 120;
const fade = (s, length) => (s < 0 || s > length ? 0 : (1 - s / length) ** 2);
const log = (q) => { const v = V(q.x, q.y, q.z).multiplyScalar(q.w < 0 ? -1 : 1), n = v.length(); return n < 1e-9 ? v.setScalar(0) : v.multiplyScalar((2 * Math.atan2(n, Math.abs(q.w))) / n); };
const exp = (v) => { const a = v.length(); return new THREE.Quaternion().setFromAxisAngle(a < 1e-9 ? V(1, 0, 0) : v.clone().divideScalar(a), a); };
const value = (x, t) => (typeof x === 'function' ? x(t) : x);

// Where an actor or a prop is by script: its fixed placement plus the offsets from `move(t)`.
function placed(item, t) {
  const move = item.move?.(t) ?? {};
  const [x, y, z] = item.at ?? [0, 0, 0];
  const sum = (key) => (item[key] ?? 0) + (move[key] ?? 0);
  const angles = { pitch: sum('pitch'), yaw: sum('yaw'), roll: sum('roll') };
  return { ...angles, position: V(x + (move.x ?? 0), y + (move.y ?? 0), z + (move.z ?? 0)), quaternion: turn(angles) };
}

// How strong a layer entry is now: 0 outside of its window, `weight` inside, eased at the edges.
function strength({ from = -Infinity, to = Infinity, ease = 0, weight = 1 }, t) {
  if (t < from || t > to) return 0;
  const [into, out] = [ease].flat().length > 1 ? ease : [ease, ease];
  const edge = Math.min(into ? (t - from) / into : 1, out ? (to - t) / out : 1);
  return value(weight, t) * THREE.MathUtils.smoothstep(edge, 0, 1);
}

export class World {
  constructor(file) {
    this.file = file;
    this.group = new THREE.Group();
    this.actors = {};
    this.props = {};
    this.colliders = {};
    this.on = Object.fromEntries(LAYERS.map((l) => [l, true]));
    this.active = new Set();
    /** What the user wants to see: the viewer hides layers by their id. */
    this.visible = () => true;
    for (const [name, item] of Object.entries(actorsOf(file))) {
      const rig = new Rig({ color: item.color });
      this.group.add(rig.root);
      const collide = item.collide ?? true;
      this.actors[name] = {
        name, item, rig, hits: [], motions: [],
        contacts: (item.contacts ?? []).map((c) => ({ ...c })),
        collide: Array.isArray(collide) ? collide : collide ? [collide === true ? {} : collide] : [],
      };
    }
    for (const [name, item] of Object.entries(file.props ?? {})) {
      const [w, h, d] = item.size;
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0),
        new THREE.MeshStandardMaterial({ color: item.color ?? 0xb4b0a6, roughness: 0.9 }),
      );
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      this.props[name] = { item, mesh, half: V(w, h, d).multiplyScalar(0.5) };
    }
    this.layers = layersOf(file);
    this.meshes = this.#meshes();
    for (const actor of Object.values(this.actors)) this.#prepare(actor);
    this.update(0);
  }

  // The meshes of each layer by its id, with those of the layers inside it. A mesh knows the id of its own layer.
  #meshes() {
    const own = new Map(Object.entries(this.props).map(([name, { mesh }]) => [propId(name), [mesh]]));
    for (const { name, rig } of Object.values(this.actors)) {
      for (const [bone, joint] of Object.entries(rig.bones)) own.set(boneId(name, bone), joint.children.filter((o) => o.isMesh));
    }
    for (const [layer, meshes] of own) for (const mesh of meshes) mesh.userData.layer = layer;
    const all = new Map();
    const gather = ({ id, children }) => {
      const meshes = [...(own.get(id) ?? []), ...children.flatMap(gather)];
      all.set(id, meshes);
      return meshes;
    };
    this.layers.forEach(gather);
    return all;
  }

  /** Shows what is on the stage at `t` and what the user did not hide. */
  reveal(t) {
    for (const { name, item, rig } of Object.values(this.actors)) {
      rig.root.visible = present(item, t) && this.visible(actorId(name));
      for (const bone of Object.keys(rig.bones)) for (const mesh of this.meshes.get(boneId(name, bone))) mesh.visible = this.visible(boneId(name, bone));
    }
    for (const [name, { item, mesh }] of Object.entries(this.props)) mesh.visible = present(item, t) && this.visible(propId(name));
    for (const trail of this.group.getObjectsByProperty('name', 'trail')) trail.visible = this.actors[trail.userData.actor].rig.root.visible;
  }

  /** The meshes that the user can see now, for a ray from the pointer. */
  seen() {
    const { props, actors } = this;
    return [
      ...Object.values(actors).filter(({ rig }) => rig.root.visible).flatMap(({ name }) => this.meshes.get(actorId(name))),
      ...Object.values(props).map(({ mesh }) => mesh),
    ].filter((mesh) => mesh.visible);
  }

  // Solves the flights and the rolls, and finds where a limb is when a contact without `at` begins.
  #prepare(actor) {
    const { item, rig } = actor;
    const place = (t) => placed(item, t);
    const shape = (t) => { this.#shape(actor, t); return massPoints(rig); };
    const hull = (t) => {
      this.#shape(actor, t);
      return rig.parts.filter((p) => !/^(arm|forearm|hand)/.test(p.name)).flatMap((p) => corners(p));
    };
    // The mass centre by script, and by script and physics together.
    const script = (t) => { const { position, quaternion } = place(t); return centerOfMass(shape(t)).applyQuaternion(quaternion).add(position); };
    const speed = (get, t) => get(t + DT).sub(get(t)).divideScalar(DT);
    actor.seams = [];
    const seams = (item.physics ?? []).filter((e) => e.seam !== 0).map((e) => (e.kind === 'roll'
      ? { at: e.to, length: e.seam ?? SEAM, only: /^(clavicle|arm|forearm|hand)/ }
      : { at: e.from, length: e.seam ?? SEAM, only: /./ }));
    for (const seam of seams) {
      const joints = (t) => { this.#shape(actor, t); return Object.entries(rig.bones).filter(([n]) => seam.only.test(n)).map(([n, o]) => [n, o.quaternion.clone(), o.position.clone()]); };
      const [a0, a1, b0, b1] = [seam.at - EDGE - DT, seam.at - EDGE, seam.at + EDGE, seam.at + EDGE + DT].map(joints);
      const rate = (q, p) => log(q.clone().multiply(p.clone().invert())).divideScalar(DT);
      seam.bones = a1.map(([name, q, p], i) => {
        const spin = rate(q, a0[i][1]), slide = p.clone().sub(a0[i][2]).divideScalar(DT);
        return {
          name, spin: spin.clone().sub(rate(b1[i][1], b0[i][1])), slide: slide.clone().sub(b1[i][2].clone().sub(b0[i][2]).divideScalar(DT)),
          turn: log(exp(spin.multiplyScalar(2 * EDGE)).multiply(q).multiply(b0[i][1].clone().invert())), shift: p.clone().addScaledVector(slide, 2 * EDGE).sub(b0[i][2]),
        };
      });
    }
    actor.seams = seams;
    actor.motions = (item.physics ?? []).map((entry) => {
      const motion = { entry, ...(entry.kind === 'roll' ? roll(entry, hull, place) : flight(entry, shape, place)) };
      const seam = seams.find((s) => s.at === (entry.kind === 'roll' ? entry.to : entry.from));
      if (!seam) return motion;
      if (entry.kind === 'roll') {
        const pelvis = (t, by) => { const com = centerOfMass(shape(t)), at = rig.bones.hips.position.clone(), p = by(t, com); return at.applyQuaternion(p.quaternion).add(p.position); };
        seam.hips = speed((t) => pelvis(t, motion.place), entry.to - EDGE - DT).sub(speed((t) => pelvis(t, place), entry.to + EDGE)).applyQuaternion(place(entry.to).quaternion.invert());
        return motion;
      }
      const extra = speed(script, entry.from - EDGE - DT).sub(motion.info.velocity);
      const free = motion.place;
      motion.place = (t, com) => {
        const p = free(t, com), s = t - entry.from;
        p.position.addScaledVector(extra, s * fade(s, seam.length));
        return p;
      };
      return motion;
    });
    for (const contact of actor.contacts) {
      if (contact.at || contact.push) continue;
      this.#place(actor, contact.from);
      const bone = rig.bones[contact.limb];
      const foot = contact.limb.startsWith('foot');
      const point = bone.localToWorld(V(0, foot ? -SIZE.ankle : 0, contact.aim ? SIZE.ball : 0));
      const forward = V(0, 0, 1).applyQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()));
      contact.yaw ??= THREE.MathUtils.radToDeg(Math.atan2(forward.x, forward.z));
      this.#props(contact.from);
      const frame = this.#frame(actor, contact.on);
      contact.at = (frame ? frame.worldToLocal(point) : point).toArray();
    }
  }

  #props(t) {
    for (const { item, mesh } of Object.values(this.props)) {
      const { position, quaternion } = placed(item, t);
      mesh.position.copy(position);
      mesh.quaternion.copy(quaternion);
      mesh.updateMatrixWorld(true);
    }
  }

  // The pose around the origin, with the hands that hold the own body. It does not depend on where the actor is.
  #shape(actor, t) {
    const { item, rig } = actor;
    rig.root.position.set(0, 0, 0);
    rig.root.quaternion.identity();
    let pose = item.pose(t);
    for (const { at, length, hips } of actor.seams) {
      const s = t - at, k = s * fade(s, length);
      if (!hips || !k) continue;
      const moved = (part = {}) => ({ ...part, y: (part.y ?? 0) + hips.y * k, z: (part.z ?? 0) + hips.z * k });
      pose = { ...pose, hips: moved(pose.hips) };
      // A foot in the air goes with the pelvis, a foot on the floor stays.
      for (const foot of ['footL', 'footR']) if (pose[foot]?.y > 0.05) pose[foot] = moved(pose[foot]);
    }
    rig.apply(pose);
    for (const { at, length, bones } of actor.seams) {
      const s = t - at - EDGE, k = fade(s, length);
      if (k) for (const { name, turn: r, shift, spin, slide } of bones) {
        const start = k * (1 + (2 * s) / length), bone = rig.bones[name];
        bone.quaternion.premultiply(exp(r.clone().multiplyScalar(start).addScaledVector(spin, s * k)));
        bone.position.addScaledVector(shift, start).addScaledVector(slide, s * k);
        // A knee that goes on stretching comes to rest just before it is straight.
        const bend = name.startsWith('shin') ? 2 * Math.atan2(bone.quaternion.x, bone.quaternion.w) : 1;
        if (bend < 0.45) bone.quaternion.setFromAxisAngle(V(1, 0, 0), bend + (0.1 + 0.35 * Math.exp((bend - 0.45) / 0.35) - bend) * Math.min(1, 4 * k));
      }
    }
    rig.root.updateMatrixWorld(true);
    this.#contacts(actor, t, true);
    rig.root.updateMatrixWorld(true);
  }

  #place(actor, t) {
    const { item, rig } = actor;
    this.#shape(actor, t);
    let { position, quaternion } = placed(item, t);
    if (this.on.physics) {
      const com = actor.motions.length ? centerOfMass(massPoints(rig)) : null;
      for (const { entry, place } of actor.motions) {
        const w = t < entry.from || t > entry.to ? 0 : value(entry.weight ?? 1, t);
        if (!w) continue;
        this.active.add('physics');
        const free = place(t, com);
        position = position.lerp(free.position, w);
        quaternion = quaternion.slerp(free.quaternion, w);
      }
    }
    rig.root.position.copy(position);
    rig.root.quaternion.copy(quaternion);
    rig.root.updateMatrixWorld(true);
  }

  // What a contact is attached to: a prop, a bone of the own body, `actor.bone` of another one, or the world.
  #frame(actor, on) {
    if (!on) return null;
    if (this.props[on]) return this.props[on].mesh;
    const [bone, other] = on.split('.').reverse();
    const frame = (other ? this.actors[other]?.rig : actor.rig)?.bones[bone];
    if (!frame) throw new Error(`contact on unknown "${on}"`);
    return frame;
  }

  #contacts(actor, t, own) {
    if (!this.on.contacts) return;
    const { rig } = actor;
    for (const c of actor.contacts) {
      if (!!rig.bones[c.on] !== own || !(c.at || c.push)) continue;
      const w = strength(c, t);
      if (!w) continue;
      this.active.add('contacts');
      if (c.push) { rig.correct(c.limb, { push: V(...value(c.push, t)), spin: c.spin?.(t), toe: c.toe?.(t) }, w); continue; }
      const frame = this.#frame(actor, c.on);
      frame?.updateWorldMatrix(true, false);
      const point = V(...value(c.at, t));
      const direction = (d) => d && (frame ? V(...value(d, t)).transformDirection(frame.matrixWorld) : V(...value(d, t)).normalize());
      if (frame) frame.localToWorld(point);
      const s = c.limb.at(-1);
      if (c.aim) rig.aim(s, point, w);
      else if (c.limb.startsWith('foot')) {
        rig.plant(s, { point, yaw: value(c.yaw, t), pitch: value(c.pitch, t), knee: value(c.knee, t), lift: value(c.lift, t) }, w);
      } else {
        rig.hold(s, { point, fingers: direction(c.fingers), palm: direction(c.palm), elbow: value(c.elbow, t) }, w);
      }
    }
    rig.root.updateMatrixWorld(true);
  }

  // The layers below the collisions: where the script, the physics and the contacts put everything.
  #stage(t) {
    this.#props(t);
    const actors = Object.values(this.actors);
    for (const actor of actors) this.#place(actor, t);
    for (const actor of actors) this.#contacts(actor, t, false);
  }

  // The corrections depend on the layers below, so there is one collider for each combination of them.
  #collider() {
    const key = `${this.on.physics} ${this.on.contacts}`;
    return (this.colliders[key] ??= new Collider({
      actors: Object.values(this.actors),
      duration: this.file.duration,
      loop: this.file.loop,
      stage: (t) => this.#stage(t),
      props: () => Object.entries(this.props).map(([name, p]) => [name, boxOf(p, V(0, p.half.y, 0)), p.item]),
      here: present,
      weight: (actor, t) => Math.max(0, ...actor.collide.map((c) => strength(c, t))),
      touches: (actor, t) => (this.on.contacts ? actor.contacts.filter((c) => !c.aim && !c.push && strength(c, t) > 0) : []),
    }));
  }

  update(t) {
    this.active.clear();
    this.#stage(t);
    const active = [...this.active], collider = this.#collider();
    if (!this.on.collisions) collider.report(t);
    else if (collider.apply(t)) active.push('collisions');
    this.active = new Set(active);
    this.reveal(t);
    this.group.updateMatrixWorld(true);
  }

  /** The sphere around everything that happens in the file. */
  bounds() {
    const box = new THREE.Box3();
    for (let i = 0; i <= 40; i++) {
      this.update((this.file.duration * i) / 40);
      box.expandByObject(this.group);
    }
    return box.getBoundingSphere(new THREE.Sphere());
  }

  dispose() {
    this.group.removeFromParent();
    this.group.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  }
}
