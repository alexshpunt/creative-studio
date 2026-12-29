// Secondary motion by itself: the arms, the hands and the head hang on springs, so they lag behind the body, swing past and settle.
// The motion is computed once when the file loads, so a clip is still a function of time and can be scrubbed.
import * as THREE from 'three';
import { hinges, read } from './body.js';
import { Rig, turn } from './rig.js';

const { clamp, radToDeg } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const RATE = 240, STORE = 4; // steps in a second, and every which one is kept
const WARM = 3; // cycles of a loop before the one that is kept

// The bones that hang on a part, from the body outwards, with the point that lags. `rate` is how often it swings in a second,
// `damping` how fast it settles: 1 does not swing past, 0.2 swings for long.
const CHAINS = {
  arm: [['arm', V(0, -0.28, 0), { rate: 2.2, damping: 0.45 }], ['forearm', V(0, -0.25, 0), { rate: 2.8, damping: 0.4 }], ['hand', V(0, -0.17, 0), { rate: 3.5, damping: 0.4 }]],
  head: [['neck', V(0, 0.09, 0.01), { rate: 4.5, damping: 0.6 }], ['head', V(0, 0.2, 0.01), { rate: 4, damping: 0.55 }]],
};

/**
 * Puts parts of a script on springs: springs(script, { armL: {}, armR: { rate, damping }, head: {} }, { duration, loop, move }) → (t) => pose.
 * `rate` and `damping` multiply the values of the part: { rate: 0.7 } is looser, { rate: 2 } is nearly the script.
 * `weight` (a number or a function of time) goes back to the script, for a hand that holds something.
 * `move` is the `move` of the actor, when he crosses the scene: the arms feel that he starts and stops.
 */
export function springs(script, spec, { duration, loop = false, move = () => ({}) }) {
  const rig = new Rig(), list = hinges(rig), count = Math.ceil(duration * RATE), dt = duration / count;
  const links = Object.entries(spec).flatMap(([part, { rate = 1, damping = 1, weight = 1 }]) => {
    const side = part.match(/[LR]$/)?.[0] ?? '';
    return CHAINS[part.replace(/[LR]$/, '')].map(([bone, tip, own]) => ({
      bone: rig.bones[bone + side], tip, weight: typeof weight === 'function' ? weight : () => weight,
      hard: (2 * Math.PI * own.rate * rate) ** 2, soft: 4 * Math.PI * own.rate * rate * own.damping * damping, speed: V(),
    }));
  });
  const own = list.map((h, i) => ({ ...h, i })).filter((h) => links.some((l) => l.bone.name === h.bone));
  const arms = [...new Set(own.map((h) => h.part))].filter((part) => part.startsWith('arm'));

  const frames = [], turns = loop ? WARM : 0;
  for (let n = -turns * count; n <= count; n++) {
    const t = (((n % count) + count) % count) * dt, time = n === count && !loop ? duration : t;
    const { x = 0, y = 0, z = 0, ...way } = move(time);
    rig.root.position.set(x, y, z);
    rig.root.quaternion.copy(turn(way));
    rig.apply(script(time));
    for (const link of links) swing(link, time, dt);
    if (n >= 0 && (n % STORE === 0 || n === count)) frames.push({ t: n * dt, angles: read(rig, list).map(radToDeg) });
  }
  // The angles run on from frame to frame, without a jump by a full turn.
  frames.forEach(({ angles }, f) => { if (f) angles.forEach((a, i) => { angles[i] = a - 360 * Math.round((a - frames[f - 1].angles[i]) / 360); }); });

  return (t) => {
    const pose = { ...script(t) }, at = clamp((t / duration) * count / STORE, 0, frames.length - 1), i = Math.min(frames.length - 2, Math.floor(at));
    for (const part of arms) pose[part] = { ...pose[part], ik: 0 };
    for (const { part, name, i: h } of own) {
      const a = frames[i].angles[h], b = frames[i + 1].angles[h];
      pose[part] = { ...pose[part], [name]: a + (b - a) * (at - i) };
    }
    return pose;
  };
}

// One step of a point at the end of a bone. Its spring pulls it to the place that the script wants, from the bone before it, which may swing too.
// The damping counts against the joint, so a body that travels evenly does not drag its arms behind.
function swing(link, t, dt) {
  const { bone, tip, hard, soft, speed, weight } = link, w = weight(t);
  bone.updateWorldMatrix(true, true);
  const joint = bone.getWorldPosition(V()), goal = bone.localToWorld(tip.clone());
  link.at ??= goal.clone();
  const drift = joint.clone().sub(link.joint ?? joint).divideScalar(dt);
  link.joint = joint;
  const old = link.at.clone();
  speed.addScaledVector(goal.clone().sub(link.at), hard * dt).addScaledVector(speed.clone().sub(drift), -soft * dt);
  const there = link.at.clone().addScaledVector(speed, dt).lerp(goal, 1 - w);

  const from = goal.clone().sub(joint).normalize(), to = there.sub(joint).normalize();
  const world = new THREE.Quaternion().setFromUnitVectors(from, to).multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  bone.quaternion.copy(bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(world));
  if (bone.name.startsWith('forearm')) hinge(bone);
  bone.updateWorldMatrix(false, true);
  // The point stays on the bone: its speed is the way that it really went.
  link.at = bone.localToWorld(tip.clone());
  speed.copy(link.at).sub(old).divideScalar(dt);
}

const [STRAIGHT, FOLDED] = [4, 148].map(THREE.MathUtils.degToRad);
/** An elbow only bends, and never the wrong way. */
function hinge(bone) {
  const bend = -2 * Math.atan2(bone.quaternion.x, bone.quaternion.w);
  bone.quaternion.setFromAxisAngle(V(1, 0, 0), -clamp(bend, STRAIGHT, FOLDED));
}
