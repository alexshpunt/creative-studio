// Turns a generated motion into the channels of the rig: node tools/take.mjs INPUT.json NAME [--source TEXT] [--flight FROM,TO]
// The input has the joints of the SOMA skeleton: positions and global rotations, where the T-pose is the identity.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import { take } from '../core/motion.js';
import { Rig, SIZE } from '../core/rig.js';

const { values: { source, flight }, positionals: [input, name] } = parseArgs({ allowPositionals: true, options: {
  source: { type: 'string', default: 'Kimodo-SOMA-RP-v1.2' },
  flight: { type: 'string' }, // FROM,TO in seconds
} });
const { fps, prompt, joints } = JSON.parse(await readFile(input, 'utf8'));
const count = joints.Hips.p.length;
const deg = THREE.MathUtils.radToDeg;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const at = (joint, f) => new THREE.Vector3(...joints[joint].p[f]);
const spin = (joint, f) => new THREE.Quaternion(...joints[joint].q[f]);
const between = (parent, child) => parent.clone().invert().multiply(child);

const mean = (from, to) => joints[from].p.reduce((sum, _, f) => sum + at(from, f).distanceTo(at(to, f)), 0) / count;
const scale = (SIZE.thigh + SIZE.shin) / (mean('LeftLeg', 'LeftShin') + mean('LeftShin', 'LeftFoot'));
// The ankle is at another height above the sole: compare the lowest ankles over the clip.
const ankle = Math.min(...['LeftFoot', 'RightFoot'].flatMap((j) => joints[j].p.map((p) => p[1]))) * scale;

const channels = {};
const last = {};
/** Two sets of Euler angles give one rotation, each with full turns to spare: take the one next to the last frame. */
function angles(bone, q, order, names) {
  const e = new THREE.Euler().setFromQuaternion(q, order);
  const [a, b, c] = [...order.toLowerCase()].map((axis) => deg(e[axis]));
  const before = last[bone] ?? [0, 0, 0];
  const near = (list) => list.map((value, i) => value + 360 * Math.round((before[i] - value) / 360));
  const cost = (list) => list.reduce((sum, value, i) => sum + Math.abs(value - before[i]), 0);
  const [first, second] = [near([a, b, c]), near([a + 180, 180 - b, c + 180])];
  last[bone] = cost(first) <= cost(second) ? first : second;
  names.forEach(([channel, sign], i) => channel && put(bone, channel, last[bone][i] * sign));
}
function put(bone, channel, value) {
  ((channels[bone] ??= {})[channel] ??= []).push(value);
}
const PYR = [['yaw', 1], ['pitch', 1], ['roll', 1]]; // order YXZ

/** The rotation of a limb whose joint is a hinge: along the bone, with the bend in one plane. */
function hinge(upper, lower, spare, sign) {
  const y = upper.clone().negate().normalize();
  const bent = lower.clone().normalize().multiplyScalar(sign);
  const axis = y.clone().cross(bent);
  const sure = THREE.MathUtils.smoothstep(axis.length(), 0.1, 0.35);
  const x = axis.normalize().multiplyScalar(sure).addScaledVector(spare, 1 - sure);
  x.addScaledVector(y, -x.dot(y)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

for (let f = 0; f < count; f++) {
  const world = { hips: spin('Hips', f), spine1: spin('Spine1', f), spine2: spin('Spine2', f), spine3: spin('Chest', f), neck: spin('Neck1', f), head: spin('Head', f) };
  let parent = new THREE.Quaternion();
  for (const [bone, q] of Object.entries(world)) {
    angles(bone, between(parent, q), 'YXZ', PYR);
    parent = q;
  }
  const middle = at('LeftLeg', f).add(at('RightLeg', f)).multiplyScalar(scale / 2);
  const hips = middle.sub(new THREE.Vector3(0, SIZE.hipJoint - SIZE.hips, 0).applyQuaternion(world.hips));
  put('hips', 'x', hips.x);
  put('hips', 'y', hips.y - ankle + SIZE.ankle - SIZE.hips);
  put('hips', 'z', hips.z);

  for (const [s, side, S] of [['L', 1, 'Left'], ['R', -1, 'Right']]) {
    const rest = new THREE.Quaternion().setFromAxisAngle(Z, side * Math.PI / 2); // from the hanging arm to the T-pose
    const shoulder = spin(S + 'Shoulder', f);
    const e = new THREE.Euler().setFromQuaternion(between(world.spine3, shoulder), 'YZX');
    put('clavicle' + s, 'forward', -side * deg(e.y));
    put('clavicle' + s, 'lift', side * deg(e.z));
    const clavicle = world.spine3.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, e.y, e.z, 'YZX')));

    const arm = at(S + 'ForeArm', f).sub(at(S + 'Arm', f)), forearm = at(S + 'Hand', f).sub(at(S + 'ForeArm', f));
    const upper = hinge(arm, forearm, X.clone().applyQuaternion(rest).applyQuaternion(spin(S + 'Arm', f)), 1);
    angles('arm' + s, between(clavicle, upper), 'XZY', [['swing', -1], ['out', side], ['twist', -side]]);
    const bend = arm.angleTo(forearm);
    put('arm' + s, 'bend', deg(bend));
    const lower = upper.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, -bend));
    angles('hand' + s, between(lower, spin(S + 'Hand', f).multiply(rest)), 'YXZ', [['twist', -side], ['tilt', -1], ['flex', -side]]);

    const thigh = at(S + 'Shin', f).sub(at(S + 'Leg', f)), shin = at(S + 'Foot', f).sub(at(S + 'Shin', f));
    const leg = hinge(thigh, shin, X.clone().applyQuaternion(spin(S + 'Leg', f)), -1);
    angles('leg' + s, between(world.hips, leg), 'XZY', [['swing', -1], ['out', side], ['twist', -side]]);
    const knee = thigh.angleTo(shin);
    put('leg' + s, 'bend', deg(knee));
    const calf = leg.clone().multiply(new THREE.Quaternion().setFromAxisAngle(X, knee));
    angles('foot' + s, between(calf, spin(S + 'Foot', f)), 'YXZ', [['yaw', side], ['pitch', 1], ['roll', side]]);
    const toe = new THREE.Euler().setFromQuaternion(between(spin(S + 'Foot', f), spin(S + 'ToeBase', f)), 'XYZ');
    put('foot' + s, 'toe', -deg(toe.x));
  }
}
for (const s of 'LR') {
  const foot = channels['foot' + s];
  foot.ik = 0;
  // The foot turns against the shin here. `turn` and `roll` of a foot belong to the planted sole.
  channels['leg' + s].ankleYaw = foot.yaw;
  channels['leg' + s].ankleRoll = foot.roll;
  delete foot.yaw;
  delete foot.roll;
}

// A video tells the pose well, but not where the body is: it floats and slides. With --flight FROM,TO the feet stand
// on their spot on the floor before and after the flight, and in between the centre of mass follows a parabola.
if (flight) {
  const [a, b] = flight.split(',').map((t) => Math.round(t * fps));
  const rig = new Rig(), pose = take({ fps, channels });
  const frames = Array.from({ length: count }, (_, f) => {
    rig.apply(pose(f / fps));
    const ball = rig.bones.toeL.getWorldPosition(new THREE.Vector3()).add(rig.bones.toeR.getWorldPosition(new THREE.Vector3())).multiplyScalar(0.5);
    const com = new THREE.Vector3();
    let mass = 0;
    for (const part of rig.parts) { com.addScaledVector(part.mesh.getWorldPosition(new THREE.Vector3()), part.mass); mass += part.mass; }
    return { ball, com: com.divideScalar(mass), low: new THREE.Box3().setFromObject(rig.root).min.y };
  });
  const stand = (f) => { const { ball } = frames[f <= a ? a : b], own = frames[f]; return new THREE.Vector3(ball.x - own.ball.x, -own.low, ball.z - own.ball.z); };
  const from = frames[a].com.clone().add(stand(a)), to = frames[b].com.clone().add(stand(b)), T = (b - a) / fps;
  frames.forEach(({ com }, f) => {
    let shift = stand(f);
    if (f > a && f < b) {
      const t = (f - a) / fps;
      shift = from.clone().lerp(to, t / T).sub(com);
      shift.y += 9.81 / 2 * t * (T - t);
    }
    for (const axis of 'xyz') channels.hips[axis][f] += shift[axis];
  });
}

const lines = Object.entries(channels).map(([bone, set]) => `    ${bone}: {\n${Object.entries(set).map(([channel, list]) =>
  `      ${channel}: ${Array.isArray(list) ? `[${list.map((n) => +n.toFixed('xyz'.includes(channel) ? 4 : 1)).join(', ')}]` : list},\n`).join('')}    },`);
await mkdir('takes', { recursive: true });
await writeFile(`takes/${name}.js`, `// Generated by tools/take.mjs from ${source}. Prompt: ${prompt}
export default {
  fps: ${fps},
  channels: {
${lines.join('\n')}
  },
};
`);

// Put the channels on the rig and compare: the directions of the limbs, and the ankles in space.
const rig = new Rig();
const pose = take({ fps, channels });
const limbs = { arm: ['Arm', 'ForeArm', 'forearm'], forearm: ['ForeArm', 'Hand', 'hand'], leg: ['Leg', 'Shin', 'shin'], shin: ['Shin', 'Foot', 'foot'] };
let bent = 0, away = 0;
for (let f = 0; f < count; f++) {
  rig.apply(pose(f / fps));
  const own = (bone) => rig.bones[bone].getWorldPosition(new THREE.Vector3());
  for (const [s, S] of [['L', 'Left'], ['R', 'Right']]) {
    for (const [bone, [from, to, next]] of Object.entries(limbs)) {
      bent = Math.max(bent, deg(own(next + s).sub(own(bone + s)).angleTo(at(S + to, f).sub(at(S + from, f)))));
    }
    const ours = own('foot' + s), theirs = at(S + 'Foot', f).multiplyScalar(scale);
    away = Math.max(away, ours.distanceTo(theirs.setY(theirs.y - ankle + SIZE.ankle)));
  }
}
console.log(`takes/${name}.js: ${(count / fps).toFixed(2)} s, scale ${scale.toFixed(3)}, worst limb direction ${bent.toFixed(1)}°, ${flight ? 'put on the floor' : `worst ankle ${(away * 100).toFixed(1)} cm`}`);
