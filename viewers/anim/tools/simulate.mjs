// Hands an actor over to MuJoCo and records what happens: node tools/simulate.mjs NAME
// simulations/NAME.js says who and when, and what the muscles want. The result is takes/NAME.js, with the same channels as a clip.
import * as THREE from 'three';
import loadMujoco from '@mujoco/mujoco';
import { hinges, mjcf, read, write } from '../core/body.js';
import { Holds, touched } from '../core/constraints.js';
import { shove } from '../core/forces.js';
import { Rig } from '../core/rig.js';
import { World } from '../core/world.js';
import { lift, lowest, near, recording } from './recording.mjs';
import { project } from './project.mjs';

const name = process.argv[2];
const { default: sim } = await import(`${project}/simulations/${name}.js`);
const { scene, actor = 'hero', record, to, pose, muscle = () => 1, kg, friction, save, forces = [], constraints = [] } = sim;
const FPS = 60, from = record + Math.round((sim.from - record) * FPS) / FPS; // on a frame of the recording
const SUB = 20, STEP = 1 / (FPS * SUB), D = 1 / 240;
const deg = THREE.MathUtils.radToDeg, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// Where the script leaves the body: the angles, and their speed from two moments next to each other.
const world = new World(scene), { rig } = world.actors[actor], list = hinges(rig);
const state = (t) => {
  world.update(t);
  return { angles: read(rig, list), position: rig.bones.hips.getWorldPosition(V()), spin: rig.bones.hips.getWorldQuaternion(new THREE.Quaternion()) };
};
const { store, put, save: finish } = recording(list);
const before = state(from - D), start = state(from);

const frames = Math.round((from - record) * FPS);
for (let f = 0; f < frames; f++) { const s = state(record + f / FPS); store(s.angles, s.position, s.spin); }

const { file: { props = {} } } = world;
world.update(from);
const boxes = Object.keys(props).map((key) => {
  const { mesh, half } = world.props[key];
  return { half, quaternion: mesh.quaternion, position: mesh.localToWorld(V(0, half.y, 0)) };
});
const mujoco = await loadMujoco();
const model = mujoco.MjModel.from_xml_string(mjcf(new Rig(), { props: boxes, start: start.angles, kg, friction, step: STEP }));
const data = new mujoco.MjData(model);
const { qpos, qvel, ctrl, xpos, xquat } = data;
const { actuator_gainprm: gain, actuator_biasprm: bias, actuator_forcerange: range } = model;
const base = list.map((h) => ({ kp: h.force / 0.3, kv: h.force * 0.2, force: h.force })), G = gain.length / list.length, B = bias.length / list.length;

qpos.set([...start.position, start.spin.w, start.spin.x, start.spin.y, start.spin.z, ...start.angles]);
const turn = before.spin.clone().invert().multiply(start.spin); // in the frame of the pelvis, as MuJoCo wants it
const angle = 2 * Math.acos(Math.min(1, Math.abs(turn.w))), rate = V(turn.x, turn.y, turn.z).multiplyScalar(turn.w < 0 ? -1 : 1).normalize().multiplyScalar(angle / D);
qvel.set([...start.position.clone().sub(before.position).divideScalar(D), ...rate, ...start.angles.map((a, i) => near(a, before.angles[i]) - before.angles[i]).map((a) => a / D)]);
mujoco.mj_forward(model, data);

// What the script of the muscles can feel. `touch` is the time since anything hit something for the first time.
const goal = new Rig(), names = ['world', ...hingeBodies(goal)];
function hingeBodies(r) { const out = []; const visit = (b) => { out.push(b.name); b.children.filter((c) => c.isGroup).forEach(visit); }; visit(r.bones.hips); return out; }
const where = (bone) => { const i = names.indexOf(bone); return V(xpos[3 * i], xpos[3 * i + 1], xpos[3 * i + 2]); };
const facing = (bone, v, back) => { const i = 4 * names.indexOf(bone), q = new THREE.Quaternion(xquat[i + 1], xquat[i + 2], xquat[i + 3], xquat[i]); return v.applyQuaternion(back ? q.invert() : q); };
const holds = new Holds(model, data, constraints, { index: (bone) => names.indexOf(bone), touching: () => touched(model, data, names) });
let hit = null, touchdown = '', met;
const flight = []; // the physics, frame by frame; `before` is the state 1/240 s earlier
const now = () => ({ angles: [...qpos.slice(7)], position: V(qpos[0], qpos[1], qpos[2]), spin: new THREE.Quaternion(qpos[4], qpos[5], qpos[6], qpos[3]) });
let earlier = before;
const log = [], seen = new Set();
const total = Math.round((to - from) * FPS);
for (let f = 0; f <= total; f++) {
  flight.push({ ...now(), before: earlier });
  for (let k = 0; k < SUB; k++) {
    if (k === SUB - SUB / 4) earlier = now();
    const t = from + f / FPS + k * STEP;
    if (k % 5 === 0) {
      const feel = {
        touch: hit === null ? -1 : t - hit, where, held: holds.held, front: facing('spine2', V(0, 0, 1)), up: facing('spine2', V(0, 1, 0)),
        speed: V(qvel[0], qvel[1], qvel[2]), local: (bone, v) => facing(bone, v.clone(), true),
      };
      goal.apply(pose(t, feel));
      const wanted = read(goal, list);
      list.forEach((h, i) => {
        const m = muscle(t, feel, h.bone), b = base[i];
        ctrl[i] = near(wanted[i], qpos[7 + i]);
        gain[i * G] = b.kp * m; bias[i * B + 1] = -b.kp * m; bias[i * B + 2] = -b.kv * m;
        range[2 * i] = -b.force * m; range[2 * i + 1] = b.force * m;
      });
    }
    if (forces.length || constraints.length) shove(data, forces, t + STEP / 2, { index: (bone) => names.indexOf(bone) });
    holds.apply(t + STEP / 2);
    mujoco.mj_step(model, data);
    if (data.ncon) {
      const contacts = data.contact;
      for (let i = 0; i < data.ncon; i++) {
        const c = contacts.get(i), [a, b] = [c.geom1, c.geom2].map((g) => names[model.geom_bodyid[g]]);
        c.delete();
        if (a !== 'world' && b !== 'world') continue;
        const part = a === 'world' ? b : a;
        if (hit === null) {
          hit = t;
          const tilt = Math.round(deg(facing('spine2', V(0, 1, 0)).angleTo(V(0, 1, 0)))), belly = facing('spine2', V(0, 0, 1)).y;
          const up = facing('spine2', V(0, 1, 0));
          met = { t, at: where('hips'), speed: V(qvel[0], qvel[1], qvel[2]), yaw: deg(Math.atan2(up.x, up.z)) }; // he looks where the head points
          touchdown = `touch at ${t.toFixed(2)} s: the trunk ${tilt}° from upright, the chest ${belly > 0.35 ? 'up' : belly < -0.35 ? 'down' : 'to the side'} (${belly.toFixed(2)}), the pelvis at ${where('hips').toArray().map((v) => v.toFixed(2)).join(', ')}`;
        }
        if (!seen.has(part)) { seen.add(part); log.push(`${part} ${t.toFixed(2)}`); }
      }
      contacts.delete();
    }
  }
}
const cut = save ? Math.round((save.from - from) * FPS) : total + 1;
flight.slice(0, cut).forEach((s) => store(s.angles, s.position, s.spin));
const end = where('hips').toArray().map((v) => v.toFixed(2)).join(', ');
if (!qpos.every(Number.isFinite)) throw new Error('the simulation blew up'); // before the network: its memory moves these arrays
if (save) await rescue();

// The network takes over at `save.from` with the pose and all speeds. Its goal is the flight of the physics,
// which fades in `meet` into `save.pose(t)`: how he would land and stand up if all went well.
async function rescue() {
  const { Tracker, mix } = await import('../core/tracker.js');
  const { meet, ahead = 0.15, yaw = 0, side = 0 } = save, tracker = await Tracker.load(mujoco, { props: boxes, friction, forces });
  const body = new Rig(), ideal = new Rig(), smooth = (v) => { const x = Math.min(1, Math.max(0, v)); return x * x * (3 - 2 * x); };
  const first = from + cut / FPS, spot = met.at.clone().addScaledVector(met.speed, ahead);
  let heading = THREE.MathUtils.degToRad(met.yaw + yaw);
  if (save.place === 'body') { // he lies already: the goal begins where he is, with the head to the same side
    const lying = (pose) => {
      pose(); body.root.updateMatrixWorld(true);
      const hips = body.bones.hips.getWorldPosition(V()), way = body.bones.head.getWorldPosition(V()).sub(hips);
      return { hips, yaw: Math.atan2(way.x, way.z) };
    };
    const his = lying(() => write(body, list, flight[cut])), its = lying(() => body.apply(save.pose(first, met)));
    heading = his.yaw - its.yaw + THREE.MathUtils.degToRad(yaw);
    spot.copy(his.hips).sub(its.hips.applyAxisAngle(V(0, 1, 0), heading));
  }
  const states = [];
  flight.reduce((past, s) => { write(body, list, s); states.push(tracker.from(body, past)); return states.at(-1); }, undefined);
  let past;
  const wish = (t) => {
    ideal.root.position.set(0, 0, 0); ideal.root.quaternion.identity();
    ideal.apply(save.pose(t, met));
    ideal.root.position.set(spot.x + side * Math.cos(heading), 0, spot.z - side * Math.sin(heading));
    ideal.root.rotation.set(0, heading, 0);
    ideal.root.updateMatrixWorld(true);
    return (past = tracker.from(ideal, past));
  };
  const flown = (t) => { const f = Math.min((t - from) * FPS, states.length - 1.001), i = Math.max(0, Math.floor(f)); return mix(states[i], states[i + 1], f - i); };
  const goal = (t) => { const w = smooth((t - meet[0]) / (meet[1] - meet[0])); return w <= 0 ? flown(t) : w >= 1 ? wish(t) : mix(flown(t), wish(t), w); };
  write(body, list, flight[cut].before);
  const a = tracker.from(body, states[cut]);
  tracker.start(states[cut], tracker.speed(a, states[cut], D));
  const report = [], parts = new Set(), frames = [];
  // Its feet are thinner than ours, and its back too: how deep ours would be in the floor.
  const under = save.place === 'body' ? /^(foot|toe|shin|leg|hips|spine|head)/ : /^(foot|toe|shin)/;
  const sole = () => Math.max(0, -lowest(body, under));
  for (let f = cut; f <= total; f++) {
    tracker.to(body);
    frames.push({ angles: read(body, list), position: body.bones.hips.getWorldPosition(V()), spin: body.bones.hips.getWorldQuaternion(new THREE.Quaternion()), deep: sole() });
    const t = from + f / FPS, off = await tracker.frame(t, goal);
    for (const part of tracker.touching()) if (!parts.has(part)) { parts.add(part); report.push(`  ${t.toFixed(2)} s: ${part} touches`); }
    if ((f - cut) % 12 === 0) {
      const up = V(0, 1, 0).applyQuaternion(body.bones.spine2.getWorldQuaternion(new THREE.Quaternion()));
      report.push(`  ${t.toFixed(2)} s: ${off.toFixed(2)} m from the goal, the pelvis at ${body.bones.hips.position.toArray().map((v) => v.toFixed(2)).join(', ')}, the trunk ${Math.round(deg(up.angleTo(V(0, 1, 0))))}° from upright`);
    }
  }
  lift(frames);
  put(frames);
  touchdown += `\nthe network from ${first.toFixed(2)} s:\n${report.join('\n')}\nwithout the network:`;
}

const size = await finish(name, FPS, `Generated by tools/simulate.mjs from simulations/${name}.js with MuJoCo. Starts at ${record.toFixed(3)} s of the clip, the physics at ${from.toFixed(3)} s.`);
console.log(`takes/${name}.js: ${(size / FPS).toFixed(2)} s\n${touchdown}\nfirst contacts: ${log.join(', ')}\nthe pelvis at the end: ${end}`);
