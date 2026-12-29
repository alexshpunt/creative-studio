// The biped as a physical body for MuJoCo: the boxes of the rig, hinges with the limits of a human, and a muscle in each of them.
// Every hinge is one channel of the rig, with the same order of rotations and the same sign, so a state of the body is a pose.
import * as THREE from 'three';
import { neighbours } from './collide.js';

const SIDE = { L: 1, R: -1 };
const axis = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
// [channel, axis, sign, from, to] in degrees, the outer hinge first. 'side' is 1 on the left and -1 on the right.
// `force` is the strongest pull of the muscles in N·m, one number or one for each hinge.
const JOINTS = {
  spine: { force: 170, hinges: [['yaw', 'y', 1, -20, 20], ['pitch', 'x', 1, -18, 30], ['roll', 'z', 1, -14, 14]] },
  neck: { force: 35, hinges: [['yaw', 'y', 1, -40, 40], ['pitch', 'x', 1, -35, 50], ['roll', 'z', 1, -22, 22]] },
  head: { force: 25, hinges: [['yaw', 'y', 1, -35, 35], ['pitch', 'x', 1, -30, 50], ['roll', 'z', 1, -20, 20]] },
  clavicle: { force: 90, hinges: [['forward', 'y', '-side', -20, 28], ['lift', 'z', 'side', -8, 35]] },
  arm: { force: [90, 80, 45], hinges: [['swing', 'x', -1, -75, 190], ['out', 'z', 'side', -45, 130], ['twist', 'y', '-side', -80, 90]] },
  forearm: { force: 65, hinges: [['bend', 'x', -1, 2, 148]] },
  hand: { force: 10, hinges: [['twist', 'y', '-side', -80, 80], ['tilt', 'x', -1, -25, 25], ['flex', 'z', '-side', -75, 80]] },
  leg: { force: [230, 170, 70], hinges: [['swing', 'x', -1, -30, 135], ['out', 'z', 'side', -25, 55], ['twist', 'y', '-side', -40, 40]] },
  shin: { force: 230, hinges: [['bend', 'x', 1, 2, 148]] },
  foot: { force: [30, 130, 30], hinges: [['yaw', 'y', 'side', -20, 20], ['pitch', 'x', 1, -28, 68], ['roll', 'z', 'side', -22, 22]] },
  toe: { force: 15, hinges: [['toe', 'x', -1, -20, 65]] },
};
/** The part of the pose that has the channel: the elbow belongs to the arm, the ankle partly to the leg. */
const home = (bone, channel) => {
  const s = bone.at(-1);
  if (bone.startsWith('forearm')) return ['arm' + s, channel];
  if (bone.startsWith('shin')) return ['leg' + s, channel];
  if (bone.startsWith('toe')) return ['foot' + s, channel];
  if (bone.startsWith('foot') && channel !== 'pitch') return ['leg' + s, channel === 'yaw' ? 'ankleYaw' : 'ankleRoll'];
  return [bone, channel];
};

/** All hinges of a rig in the order of MuJoCo: { bone, channel, axis, sign, from, to, force, part, name }. */
export function hinges(rig) {
  const list = [];
  const visit = (bone) => {
    const kind = bone.name.replace(/[LR1-3]$/, '');
    const { force = 0, hinges: own = [] } = JOINTS[kind] ?? {};
    own.forEach(([channel, ax, sign, from, to], i) => {
      const side = SIDE[bone.name.at(-1)] ?? 1;
      const [part, name] = home(bone.name, channel);
      list.push({ bone: bone.name, channel, axis: ax, sign: sign === 'side' ? side : sign === '-side' ? -side : sign, from, to, force: [force].flat()[i] ?? [force].flat()[0], part, name });
    });
    for (const child of bone.children) if (child.isGroup) visit(child);
  };
  visit(rig.bones.hips);
  return list;
}

/** The angles of all hinges in the pose that the rig has now, in radians. */
export function read(rig, list) {
  const euler = {};
  return list.map(({ bone, axis: ax, sign }) => {
    const order = list.filter((h) => h.bone === bone).map((h) => h.axis).join('');
    euler[bone] ??= new THREE.Euler().setFromQuaternion(rig.bones[bone].quaternion, (order + [...'xyz'].filter((a) => !order.includes(a)).join('')).toUpperCase());
    return euler[bone][ax] * sign;
  });
}

/** The inverse of `read`: puts the hinges on a rig, with the pelvis at a place and a rotation in the world. */
export function write(rig, list, { angles, position, spin }) {
  rig.root.position.set(0, 0, 0);
  rig.root.quaternion.identity();
  const turns = {};
  list.forEach(({ bone, axis: ax, sign }, i) => { ((turns[bone] ??= { x: 0, y: 0, z: 0, order: '' })[ax] = angles[i] * sign); turns[bone].order += ax; });
  for (const [bone, { x, y, z, order }] of Object.entries(turns)) {
    rig.bones[bone].quaternion.setFromEuler(new THREE.Euler(x, y, z, (order + [...'xyz'].filter((a) => !order.includes(a)).join('')).toUpperCase()));
  }
  rig.bones.hips.position.copy(position);
  rig.bones.hips.quaternion.copy(spin);
  rig.root.updateMatrixWorld(true);
}

/** Puts a pose on a rig that comes as rotations of the bones in the world. `middle` is the place between the hip joints. */
export function dress(rig, world, middle) {
  rig.root.position.set(0, 0, 0);
  rig.root.quaternion.identity();
  const visit = (bone, parent) => {
    const local = parent.clone().invert().multiply(world[bone.name]);
    if (bone.name.startsWith('clavicle')) local.setFromEuler(Object.assign(new THREE.Euler().setFromQuaternion(local, 'YZX'), { x: 0 })); // ours has two hinges, the arm takes the rest
    bone.quaternion.copy(local);
    const now = parent.clone().multiply(local);
    bone.children.filter((c) => c.isGroup).forEach((c) => visit(c, now));
  };
  visit(rig.bones.hips, new THREE.Quaternion());
  rig.bones.hips.position.copy(middle).sub(new THREE.Vector3(0, -0.02, 0).applyQuaternion(world.hips));
  rig.root.updateMatrixWorld(true);
}

/** The model for MuJoCo. `props` are boxes: [{ half, position, quaternion }]. `start` are angles that the limits must allow. */
export function mjcf(rig, { props = [], start, kg = 75, step = 1 / 1200, friction = 0.9 }) {
  const list = hinges(rig), total = rig.parts.reduce((sum, p) => sum + p.mass, 0);
  const n = (values) => [...values].map((v) => +v.toFixed(5)).join(' ');
  const body = (bone, pad) => {
    const own = list.map((h, i) => ({ ...h, i })).filter((h) => h.bone === bone.name);
    const joints = bone.name === 'hips' ? [`${pad}  <freejoint/>`] : own.map((h) => {
      const now = THREE.MathUtils.radToDeg(start?.[h.i] ?? 0);
      return `${pad}  <joint name="${h.bone}.${h.channel}" axis="${n(axis[h.axis].map((v) => v * h.sign))}" range="${n([Math.min(h.from, now - 1), Math.max(h.to, now + 1)])}"/>`;
    });
    const boxes = rig.parts.filter((p) => p.name === bone.name).map((p) => `${pad}  <geom type="box" pos="${n(p.mesh.position)}" size="${n(p.half)}" mass="${n([kg * p.mass / total])}"/>`);
    return [`${pad}<body name="${bone.name}" pos="${n(bone.position)}">`, ...joints, ...boxes, ...bone.children.filter((c) => c.isGroup).map((c) => body(c, pad + '  ')), `${pad}</body>`].join('\n');
  };
  const names = rig.parts.map((p) => p.name);
  const pairs = names.flatMap((p, i) => names.slice(i + 1).filter((q) => neighbours(p, q)).map((q) => `    <exclude body1="${p}" body2="${q}"/>`));
  rig.apply({}); // the bodies are written in the rest pose
  return `<mujoco>
  <compiler angle="degree"/>
  <option timestep="${step}" gravity="0 -9.81 0" integrator="implicitfast" iterations="60"/>
  <default>
    <geom friction="${friction} 0.01 0.001" solref="0.004 1" solimp="0.95 0.99 0.002"/>
    <joint limited="true" damping="0.6" armature="0.012" solreflimit="0.02 1"/>
  </default>
  <worldbody>
    <geom name="floor" type="plane" size="50 50 1" zaxis="0 1 0"/>
${props.map((p) => `    <geom type="box" size="${n(p.half)}" pos="${n(p.position)}" quat="${n([p.quaternion.w, p.quaternion.x, p.quaternion.y, p.quaternion.z])}"/>`).join('\n')}
${body(rig.bones.hips, '    ')}
  </worldbody>
  <contact>
${pairs.join('\n')}
  </contact>
  <actuator>
${list.map((h) => `    <position joint="${h.bone}.${h.channel}" kp="${n([h.force / 0.3])}" kv="${n([h.force * 0.2])}" forcerange="${-h.force} ${h.force}"/>`).join('\n')}
  </actuator>
</mujoco>`;
}
