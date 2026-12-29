// The neural network of NVIDIA that drives a body in MuJoCo: the motion tracker of ProtoMotions for the anatomical SOMA skeleton.
// It sees its own body and a goal, the next 0.83 s of a motion, and moves the joints 30 times a second to follow it.
// The network has a body of its own, so a pose goes there and back: `from(rig)` and `to(rig)`.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import * as ort from 'onnxruntime-node';
import { dress } from './body.js';
import { MASS, shove } from './forces.js';
import { project } from '../tools/project.mjs';

const HOME = pathToFileURL(`${project}/models/anatomic-soma/`); // the model is not a part of the engine, see the skill animate-character
export const RATE = 960, CONTROL = 32; // steps of the physics in a second, and for each decision of the network
const LIFT = 0.03; // its hip joints are 3 cm nearer to the sole than ours
const HIP = new THREE.Vector3(0.0261, 0, -0.0837); // the middle of its hip joints in its pelvis
const OURS = new THREE.Vector3(0, -0.02, 0); // the same in ours

const BONES = { Hips: 'hips', Spine1: 'spine1', Spine2: 'spine2', Chest: 'spine3', Neck1: 'neck', Head: 'head' };
for (const [s, S] of [['L', 'Left'], ['R', 'Right']]) for (const [theirs, ours] of Object.entries({ Shoulder: 'clavicle', Arm: 'arm', ForeArm: 'forearm', Hand: 'hand', Leg: 'leg', Shin: 'shin', Foot: 'foot', ToeBase: 'toe' })) BONES[S + theirs] = ours + s;
// In its rest pose the arms point to the sides, in ours they hang.
const rest = (bone) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), /^(arm|forearm|hand)/.test(bone) ? (bone.endsWith('L') ? 1 : -1) * Math.PI / 2 : 0);
// Its world has Z up and X forward.
const there = (v) => new THREE.Vector3(v.z, v.x, v.y), back = (v) => new THREE.Vector3(v.y, v.z, v.x);
const spinThere = (q) => new THREE.Quaternion(q.z, q.x, q.y, q.w), spinBack = (q) => new THREE.Quaternion(q.y, q.z, q.x, q.w);
const NAMES = Object.fromEntries(Object.entries(BONES).map(([theirs, ours]) => [ours, theirs]));
const near = (a, b) => a - 2 * Math.PI * Math.round((a - b) / (2 * Math.PI));
const n = (list) => [...list].map((v) => +v.toFixed(5)).join(' ');

export class Tracker {
  static async load(mujoco, options) {
    const [xml, info, session] = await Promise.all([readFile(new URL('body.xml', HOME), 'utf8'), readFile(new URL('tracker.json', HOME), 'utf8'), ort.InferenceSession.create(new URL('tracker.onnx', HOME).pathname)]);
    return new Tracker(mujoco, xml, JSON.parse(info), session, options);
  }

  constructor(mujoco, xml, info, session, { props = [], friction = 1, forces = [], muscle } = {}) {
    // `forces` push the body (core/forces.js), `muscle(t, bone)` is the strength of a joint from 0 to 1.
    Object.assign(this, { mujoco, info, session, forces, muscle });
    this.space = { index: (bone) => this.names.indexOf(NAMES[bone]), turn: (bone, q) => spinBack(q).multiply(rest(bone)), there, back };
    // The joints, the outer one first: { name, axis, sign, from, to }, by the bone that they turn.
    this.groups = {};
    for (const name of info.joints) {
      const tag = xml.match(new RegExp(`<joint name="${name}"[^>]*>`))[0];
      const axis = tag.match(/axis="([^"]*)"/)[1].split(' ').map(Number), range = tag.match(/range="([^"]*)"/)[1].split(' ').map((v) => THREE.MathUtils.degToRad(+v));
      const i = axis.findIndex((v) => Math.abs(v) > 0.9);
      (this.groups[name.replace(/_\w+$/, '')] ??= []).push({ i: info.joints.indexOf(name), axis: 'XYZ'[i], sign: Math.sign(axis[i]), range });
    }
    const boxes = props.map((p) => `<geom type="box" size="${n([p.half.z, p.half.x, p.half.y])}" pos="${n(there(p.position))}" quat="${n([p.quaternion.w, ...spinThere(p.quaternion).toArray().slice(0, 3)])}"/>`);
    const text = xml
      .replace(/<sensor>[\s\S]*?<\/sensor>/, '')
      .replace('<worldbody>', `<option timestep="${1 / RATE}" integrator="implicitfast"/><worldbody><geom name="floor" type="plane" size="50 50 1" friction="${friction}"/>${boxes.join('')}`)
      .replace(/(<joint name="(\w+)"[^>]*?)stiffness="[^"]*" damping="[^"]*" armature="[^"]*"/g, (_, head, name) => `${head}stiffness="0" damping="0" armature="${info.kp[info.joints.indexOf(name)] / (20 * Math.PI) ** 2}"`)
      .replace(/<motor name="(\w+)"[^>]*>/g, (_, name) => { const i = info.joints.indexOf(name); return `<position name="${name}" joint="${name}" kp="${info.kp[i]}" kv="${info.kd[i]}" forcerange="${-info.effort[i]} ${info.effort[i]}"/>`; });
    this.model = mujoco.MjModel.from_xml_string(text);
    this.data = new mujoco.MjData(this.model);
    this.space.scale = this.model.body_mass.reduce((sum, m) => sum + m, 0) / MASS; // its body weighs only 42 kg
    this.ghost = new mujoco.MjData(this.model); // the goal
    this.names = ['world', ...info.bodies];
    this.steps = 0;
    this.cache = new Map();
  }

  /** The state of its body for the pose of our rig: place, rotation (w x y z) and joint angles. `last` is the state just before. */
  from(rig, last) {
    const world = Object.fromEntries(Object.entries(BONES).map(([name, bone]) => [name, spinThere(rig.bones[bone].getWorldQuaternion(new THREE.Quaternion()).multiply(rest(bone).invert()))]));
    const middle = there(rig.bones.hips.localToWorld(OURS.clone())).sub(HIP.clone().applyQuaternion(world.Hips));
    const q = world.Hips, state = [middle.x, middle.y, middle.z - LIFT, q.w, q.x, q.y, q.z, ...this.info.joints.map(() => 0)];
    const parents = { Spine1: 'Hips', Spine2: 'Spine1', Chest: 'Spine2', Neck1: 'Chest', Head: 'Neck1' };
    for (const S of ['Left', 'Right']) Object.assign(parents, { [S + 'Shoulder']: 'Chest', [S + 'Arm']: S + 'Shoulder', [S + 'ForeArm']: S + 'Arm', [S + 'Hand']: S + 'ForeArm', [S + 'Leg']: 'Hips', [S + 'Shin']: S + 'Leg', [S + 'Foot']: S + 'Shin', [S + 'ToeBase']: S + 'Foot' });
    for (const [name, parent] of Object.entries(parents)) {
      const local = world[parent].clone().invert().multiply(world[name]), group = this.groups[name];
      const order = group.map((h) => h.axis).join('');
      const e = new THREE.Euler().setFromQuaternion(local, (order + [...'XYZ'].filter((a) => !order.includes(a)).join('')));
      const raw = group.length === 1
        ? [[2 * Math.atan2(local[group[0].axis.toLowerCase()], local.w)]]
        : [[0, 1, 2].map((i) => e[order[i].toLowerCase()])].flatMap((a) => [a, [a[0] + Math.PI, Math.PI - a[1], a[2] + Math.PI]]);
      const sets = raw.map((set) => set.map((v, k) => {
        const { sign, range, i } = group[k], value = near(v * sign, last ? last[7 + i] : (range[0] + range[1]) / 2);
        return THREE.MathUtils.clamp(value, range[0], range[1]);
      }));
      const cost = (set) => set.reduce((sum, v, k) => {
        const { sign, i } = group[k];
        return sum + 20 * (1 - Math.cos(v - raw[sets.indexOf(set)][k] * sign)) + (last ? (v - last[7 + i]) ** 2 : 0.01 * v * v);
      }, 0);
      const best = sets.reduce((a, b) => (cost(b) < cost(a) ? b : a));
      group.forEach((h, k) => { state[7 + h.i] = best[k]; });
    }
    return state;
  }

  /** The speeds between two states. */
  speed(a, b, dt) {
    const qa = new THREE.Quaternion(a[4], a[5], a[6], a[3]), qb = new THREE.Quaternion(b[4], b[5], b[6], b[3]);
    const d = qa.invert().multiply(qb), angle = 2 * Math.acos(Math.min(1, Math.abs(d.w)));
    const spin = new THREE.Vector3(d.x, d.y, d.z).multiplyScalar(d.w < 0 ? -1 : 1).normalize().multiplyScalar(angle / dt);
    return [...[0, 1, 2].map((i) => (b[i] - a[i]) / dt), ...spin, ...b.slice(7).map((v, i) => (v - a[7 + i]) / dt)];
  }

  start(state, speed) {
    this.data.qpos.set(state);
    this.data.qvel.set(speed);
    this.mujoco.mj_forward(this.model, this.data);
  }

  // Places, rotations (x y z w) and speeds of all bodies.
  #bodies(data) {
    const count = this.info.bodies.length, out = { pos: [], rot: [], vel: [], ang: [] };
    const { xpos, xquat, cvel, subtree_com: com } = data, root = [com[3], com[4], com[5]];
    for (let b = 1; b <= count; b++) {
      const p = [xpos[3 * b], xpos[3 * b + 1], xpos[3 * b + 2]], w = [cvel[6 * b], cvel[6 * b + 1], cvel[6 * b + 2]];
      const r = p.map((v, i) => v - root[i]);
      out.pos.push(...p);
      out.rot.push(xquat[4 * b + 1], xquat[4 * b + 2], xquat[4 * b + 3], xquat[4 * b]);
      out.ang.push(...w);
      out.vel.push(cvel[6 * b + 3] + w[1] * r[2] - w[2] * r[1], cvel[6 * b + 4] + w[2] * r[0] - w[0] * r[2], cvel[6 * b + 5] + w[0] * r[1] - w[1] * r[0]);
    }
    return out;
  }

  #wanted(goal, t) {
    const key = Math.round(t * 1000);
    if (!this.cache.has(key)) {
      const a = goal(t - 1 / 120), b = goal(t + 1 / 120);
      this.ghost.qpos.set(goal(t));
      this.ghost.qvel.set(this.speed(a, b, 1 / 60));
      this.mujoco.mj_forward(this.model, this.ghost);
      this.cache.set(key, this.#bodies(this.ghost));
    }
    return this.cache.get(key);
  }

  #strength(t) {
    const { model, info } = this, { actuator_gainprm: gain, actuator_biasprm: bias, actuator_forcerange: range } = model;
    const count = info.joints.length, G = gain.length / count, B = bias.length / count;
    info.joints.forEach((name, i) => {
      const m = this.muscle(t, BONES[name.replace(/_\w+$/, '')]);
      gain[i * G] = info.kp[i] * m; bias[i * B + 1] = -info.kp[i] * m; bias[i * B + 2] = -info.kd[i] * m;
      range[2 * i] = -info.effort[i] * m; range[2 * i + 1] = info.effort[i] * m;
    });
  }

  /** One frame of 1/60 s. `goal(t)` gives the wanted state of its body. Returns how far the worst body part is from the goal, metres. */
  async frame(t, goal) {
    const { info, data } = this, count = info.bodies.length;
    for (let k = 0; k < RATE / 60; k++) {
      if (this.steps++ % CONTROL === 0) {
        const now = this.#bodies(data), next = info.steps.map((s) => this.#wanted(goal, t + s / 30));
        const one = (list, size) => new ort.Tensor('float32', Float32Array.from(list), [1, count, size]);
        const seven = (part, size) => new ort.Tensor('float32', Float32Array.from(next.flatMap((f) => f[part])), [1, info.steps.length, count, size]);
        const { joint_pos_targets: target } = await this.session.run({
          current_ground_heights: new ort.Tensor('float32', new Float32Array(1), [1]),
          current_rigid_body_pos: one(now.pos, 3), current_rigid_body_rot: one(now.rot, 4), current_rigid_body_vel: one(now.vel, 3), current_rigid_body_ang_vel: one(now.ang, 3),
          mimic_future_pos: seven('pos', 3), mimic_future_rot: seven('rot', 4), mimic_future_vel: seven('vel', 3), mimic_future_ang_vel: seven('ang', 3),
        });
        data.ctrl.set(target.data);
        if (this.muscle) this.#strength(t + k / RATE);
      }
      if (this.forces.length) shove(data, this.forces, t + (k + 0.5) / RATE, this.space);
      this.mujoco.mj_step(this.model, data);
    }
    const now = this.#bodies(data).pos, goalNow = this.#wanted(goal, t + 1 / 60).pos;
    return Math.max(...info.bodies.map((_, i) => Math.hypot(...[0, 1, 2].map((k) => now[3 * i + k] - goalNow[3 * i + k]))));
  }

  /** The body parts that touch the floor or a prop now. */
  touching() {
    const { data, model, names } = this, contacts = data.contact, out = new Set();
    for (let i = 0; i < data.ncon; i++) {
      const c = contacts.get(i), [a, b] = [c.geom1, c.geom2].map((g) => names[model.geom_bodyid[g]]);
      c.delete();
      if (a === 'world' || b === 'world') out.add(a === 'world' ? b : a);
    }
    contacts.delete();
    return [...out];
  }

  /** Puts the pose of its body on our rig. */
  to(rig) {
    const { xquat, xpos } = this.data, world = {};
    for (const [name, bone] of Object.entries(BONES)) {
      const i = 4 * this.names.indexOf(name);
      world[bone] = spinBack(new THREE.Quaternion(xquat[i + 1], xquat[i + 2], xquat[i + 3], xquat[i])).multiply(rest(bone));
    }
    const i = 3 * this.names.indexOf('Hips'), hips = new THREE.Vector3(xpos[i], xpos[i + 1], xpos[i + 2] + LIFT);
    dress(rig, world, back(hips).add(back(HIP).applyQuaternion(world.hips)));
  }
}

/** Between two states of the body. */
export function mix(a, b, w) {
  const q = new THREE.Quaternion(a[4], a[5], a[6], a[3]).slerp(new THREE.Quaternion(b[4], b[5], b[6], b[3]), w);
  const out = a.map((v, i) => v + (b[i] - v) * w);
  out.splice(3, 4, q.w, q.x, q.y, q.z);
  return out;
}
