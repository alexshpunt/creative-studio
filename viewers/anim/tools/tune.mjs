// Runs a simulation of poses and forces without recording it, for a look at its numbers and for a search of better ones:
// node tools/tune.mjs NAME [--set '{"up":1800}'] prints how it goes. simulations/NAME.js exports `make(numbers)` and NUMBERS.
import * as THREE from 'three';
import loadMujoco from '@mujoco/mujoco';
import { hinges, mjcf, read } from '../core/body.js';
import { Holds, touched } from '../core/constraints.js';
import { shove } from '../core/forces.js';
import { Rig } from '../core/rig.js';
import { World } from '../core/world.js';
import { project } from './project.mjs';

const deg = THREE.MathUtils.radToDeg, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const mujoco = await loadMujoco(), SUB = 20, FPS = 60, STEP = 1 / (FPS * SUB);

/** One run. Returns frames: { t, com, hips, head, feet, turn (degrees of the pelvis, forward), touch: names }. */
export function run(sim, until = () => false) {
  const world = new World(sim.scene), { rig } = Object.values(world.actors)[0], list = hinges(rig), goal = new Rig();
  world.update(sim.from);
  const start = { angles: read(rig, list), position: rig.bones.hips.getWorldPosition(V()), spin: rig.bones.hips.getWorldQuaternion(new THREE.Quaternion()) };
  const model = mujoco.MjModel.from_xml_string(mjcf(new Rig(), { start: start.angles, step: STEP })), data = new mujoco.MjData(model);
  const names = ['world'], visit = (b) => { names.push(b.name); b.children.filter((c) => c.isGroup).forEach(visit); };
  visit(goal.bones.hips);
  const { qpos, qvel, ctrl, xpos, xquat, subtree_com: com } = data, index = (bone) => names.indexOf(bone);
  qpos.set([...start.position, start.spin.w, start.spin.x, start.spin.y, start.spin.z, ...start.angles]);
  mujoco.mj_forward(model, data);
  const where = (bone) => { const i = 3 * index(bone); return V(xpos[i], xpos[i + 1], xpos[i + 2]); };
  const facing = (bone, v, back) => { const i = 4 * index(bone), q = new THREE.Quaternion(xquat[i + 1], xquat[i + 2], xquat[i + 3], xquat[i]); return v.applyQuaternion(back ? q.invert() : q); };
  const frames = [];
  const touching = () => touched(model, data, names), holds = new Holds(model, data, sim.constraints, { index, touching });
  const { actuator_gainprm: gain, actuator_biasprm: bias, actuator_forcerange: range } = model, G = gain.length / list.length, B = bias.length / list.length;
  const strength = (t) => list.forEach(({ bone, force }, i) => { // as in tools/simulate.mjs
    const f = force * sim.muscle(t, feel, bone);
    gain[i * G] = f / 0.3; bias[i * B + 1] = -f / 0.3; bias[i * B + 2] = -f * 0.2; range[2 * i] = -f; range[2 * i + 1] = f;
  });
  let turn = 0, last = 0;
  const feel = { touch: 0, where, held: holds.held, get front() { return facing('spine2', V(0, 0, 1)); }, get up() { return facing('spine2', V(0, 1, 0)); }, get speed() { return V(qvel[0], qvel[1], qvel[2]); }, local: (bone, v) => facing(bone, v.clone(), true) };
  for (let f = 0; f <= Math.round((sim.to - sim.from) * FPS); f++) {
    const t = sim.from + f / FPS, up = facing('hips', V(0, 1, 0)), angle = deg(Math.atan2(up.z, up.y));
    turn += angle - last - 360 * Math.round((angle - last) / 360); last = angle;
    frames.push({ t, com: V(com[3], com[4], com[5]), hips: where('hips'), head: where('head'), feet: where('footL').add(where('footR')).multiplyScalar(0.5), fold: where('shinL').distanceTo(where('spine3')), turn, touch: [...touching()] });
    if (until(frames.at(-1))) break;
    for (let k = 0; k < SUB; k++) {
      const now = t + k * STEP;
      if (k % 5 === 0) { goal.apply(sim.pose(now, feel)); read(goal, list).forEach((v, i) => { const q = qpos[7 + i]; ctrl[i] = v - 2 * Math.PI * Math.round((v - q) / (2 * Math.PI)); }); }
      if (k % 5 === 0 && sim.muscle) strength(now);
      shove(data, sim.forces ?? [], now + STEP / 2, { index });
      holds.apply(now + STEP / 2);
      mujoco.mj_step(model, data);
    }
  }
  data.delete(); model.delete();
  return frames;
}

if (process.argv[1].endsWith('tune.mjs')) {
  const [name, , set = '{}'] = process.argv.slice(2), { make, NUMBERS } = await import(`${project}/simulations/${name}.js`);
  const f2 = (v) => v.toFixed(2).padStart(6);
  const began = Date.now(), frames = run(make({ ...NUMBERS, ...JSON.parse(set) }));
  console.log('     t   com y   com z  feet y  feet z  head y   turn  touches');
  frames.filter((_, i) => i % 5 === 0).forEach((f) => console.log(f2(f.t), f2(f.com.y), '', f2(f.com.z), '', f2(f.feet.y), '', f2(f.feet.z), '', f2(f.head.y), '', String(Math.round(f.turn)).padStart(5), '', f.touch.join(' ')));
  console.log(`${Date.now() - began} ms`);
}
