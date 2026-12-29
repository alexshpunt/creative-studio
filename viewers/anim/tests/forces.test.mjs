// A force against the laws of motion, on the body of core/body.js in the air. Run: npm test
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import loadMujoco from '@mujoco/mujoco';
import { hinges, mjcf } from '../core/body.js';
import { away, Holds } from '../core/constraints.js';
import { impulse, shove } from '../core/forces.js';
import { Rig } from '../core/rig.js';

const mujoco = await loadMujoco(), STEP = 1 / 1200;
/** Lets the forces work on a body that falls for 0.3 s, and returns the speed of its centre of mass and the turn of its pelvis. */
function fall(forces, spin = new THREE.Quaternion(), constraints = []) {
  const rig = new Rig(), names = ['world'], visit = (b) => { names.push(b.name); b.children.filter((c) => c.isGroup).forEach(visit); };
  visit(rig.bones.hips);
  const model = mujoco.MjModel.from_xml_string(mjcf(rig, { step: STEP })), data = new mujoco.MjData(model), steps = Math.round(0.3 / STEP);
  data.qpos.set([0, 50, 0, spin.w, spin.x, spin.y, spin.z, ...hinges(rig).map(() => 0)]);
  mujoco.mj_forward(model, data);
  const middle = () => { mujoco.mj_forward(model, data); return [...data.subtree_com.slice(3, 6)]; };
  const index = (bone) => names.indexOf(bone), holds = new Holds(model, data, constraints, { index });
  let before;
  for (let i = 0; i <= steps; i++) {
    if (i === steps) before = middle();
    shove(data, forces, (i + 0.5) * STEP, { index });
    holds.apply((i + 0.5) * STEP);
    mujoco.mj_step(model, data);
  }
  const [x, y, z] = middle().map((v, i) => (v - before[i]) / STEP), q = new THREE.Quaternion(data.qpos[4], data.qpos[5], data.qpos[6], data.qpos[3]);
  const { x: pitch, y: yaw, z: roll } = new THREE.Euler().setFromQuaternion(q, 'YXZ'), at = (bone) => new THREE.Vector3(...data.xpos.slice(3 * index(bone), 3 * index(bone) + 3));
  return { x, y, z, pitch, yaw, roll, aside: data.qpos[0], gap: at('handL').distanceTo(at('shinL')) };
}
const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a}, expected ${b} ± ${within}`);

test('a push gives the body its impulse divided by the mass, wherever it hits', () => {
  const free = fall([]);
  near(free.y, -9.81 * 0.3, 0.02, 'a fall of 0.3 s');
  for (const on of ['spine3', 'hips', 'handL']) {
    const push = { on, push: [120, 0, -200], from: 0.02, to: 0.2 }, { x, y, z } = fall([push]), { speed } = impulse(push), size = Math.hypot(120, 200);
    near(x, (speed * 120) / size, 0.02, `${on}, to the left`);
    near(z, (-speed * 200) / size, 0.02, `${on}, back`);
    near(y, free.y, 0.02, `${on}, the fall`);
  }
});

test('a push beside the middle turns the body', () => {
  const push = (x) => [{ on: 'hips', at: [x, 0, 0], push: [0, 0, 600], from: 0, to: 0.1 }];
  assert.ok(fall(push(0.15)).yaw < -0.05, 'the left side pushed ahead turns him to the right');
  assert.ok(fall(push(-0.15)).yaw > 0.05, 'the right side pushed ahead turns him to the left');
});

test('a push in the space of the body turns with it', () => {
  const left = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const { x, z } = fall([{ on: 'hips', in: 'body', push: [0, 0, 400], from: 0, to: 0.2 }], left);
  assert.ok(x > 0.4 && Math.abs(z) < 0.15, `he looks to the left and goes ahead: ${x}, ${z}`);
});

test('a locked plane lets him turn head over heels and nowhere else', () => {
  const push = [{ on: 'spine3', at: [0.15, 0.1, 0], push: [300, 0, -300], from: 0, to: 0.15 }];
  const free = fall(push), held = fall(push, undefined, [{ on: ['hips', 'spine3'], turn: [0, 1, 1], move: [1, 0, 0], from: 0 }]);
  assert.ok(Math.abs(free.yaw) > 0.1 && free.aside > 0.03, `without it he is thrown to the side: ${free.yaw}, ${free.aside}`);
  for (const key of ['yaw', 'roll']) near(held[key], 0, 0.02, key);
  near(held.aside, 0, 0.005, 'the way to the side');
  assert.ok(held.pitch < -0.1, `the free axis still turns: ${held.pitch}`);
});

test('a turn around the free axis is no error of the locked ones', () => {
  const turn = (axis, degrees) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(...axis), THREE.MathUtils.degToRad(degrees));
  for (const pitch of [30, 170, 250]) {
    const { y, z } = away(turn([0, 0, 1], 5).multiply(turn([1, 0, 0], pitch)), [0, 1, 1]);
    near(y, 0, 1e-6, `yaw at a pitch of ${pitch}`);
    near(z, THREE.MathUtils.degToRad(5), 1e-6, `roll at a pitch of ${pitch}`);
  }
});

test('two joined parts come together, and the body does not move by itself', () => {
  const free = fall([]), held = fall([], undefined, [{ on: 'handL', join: 'shinL', move: 0.3, offset: false, from: 0 }]);
  assert.ok(held.gap < free.gap - 0.1, `the hand goes to the shin: ${free.gap} to ${held.gap}`);
  for (const key of ['x', 'y', 'z']) near(held[key], free[key], 0.02, `the speed of the body, ${key}`);
});
