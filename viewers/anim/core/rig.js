// The biped: bones, cubes, and `apply(pose)`, which turns a pose object into bone rotations.
// Channel names, units and signs are documented in the skill animate-character. Y is up, the character faces +Z, its left is +X.
import * as THREE from 'three';

const rad = THREE.MathUtils.degToRad;
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export const SIZE = {
  hips: 0.95, hipJoint: 0.93, stance: 0.095,
  thigh: 0.43, shin: 0.42, ankle: 0.08, heel: -0.07, ball: 0.12,
  upperArm: 0.28, forearm: 0.25,
};

const COLOR = { center: 0xf0ede6, left: 0x4f8fd0, right: 0xe08a4a, dark: 0x2b2e34 };

const MASS = {
  hips: 0.13, spine1: 0.09, spine2: 0.09, spine3: 0.11, neck: 0.01, head: 0.07,
  clavicle: 0.008, arm: 0.027, forearm: 0.016, hand: 0.006, leg: 0.142, shin: 0.043, foot: 0.012, toe: 0.002,
};
const SIDE = { L: 1, R: -1 };

const v = (x, y, z) => new THREE.Vector3(x, y, z);
const about = (axis, degrees) => new THREE.Quaternion().setFromAxisAngle(axis, rad(degrees));
const mul = (...qs) => qs.reduce((a, q) => a.multiply(q), new THREE.Quaternion());
export const turn = ({ pitch = 0, yaw = 0, roll = 0 } = {}) => mul(about(Y, yaw), about(X, pitch), about(Z, roll));

export class Rig {
  constructor({ color = COLOR.center } = {}) {
    this.root = new THREE.Group();
    this.bones = {};
    // The boxes with mass: colliders and inertia. Shares follow a human body; World normalizes them.
    this.parts = [];
    // Frames where a limb could not reach its IK target: { footL: metres, ... }
    this.overreach = {};
    this.#build({ ...COLOR, center: color });
    this.apply({});
  }

  #bone(name, parent, position) {
    const bone = new THREE.Group();
    bone.name = name;
    bone.position.copy(position);
    (parent ? this.bones[parent] : this.root).add(bone);
    this.bones[name] = bone;
  }

  #cube(bone, size, center, color) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(...size),
      new THREE.MeshStandardMaterial({ color, roughness: 0.75 }),
    );
    mesh.position.set(...center);
    mesh.castShadow = mesh.receiveShadow = true;
    this.bones[bone].add(mesh);
    if (color !== COLOR.dark) this.parts.push({ name: bone, mesh, half: v(...size).multiplyScalar(0.5), mass: MASS[bone.replace(/[LR]$/, '')] });
  }

  #build(C) {
    const S = SIZE;
    this.#bone('hips', null, v(0, S.hips, 0));
    this.#bone('spine1', 'hips', v(0, 0.08, 0));
    this.#bone('spine2', 'spine1', v(0, 0.12, 0));
    this.#bone('spine3', 'spine2', v(0, 0.12, 0));
    this.#bone('neck', 'spine3', v(0, 0.2, 0));
    this.#bone('head', 'neck', v(0, 0.08, 0.01));

    this.#cube('hips', [0.3, 0.15, 0.18], [0, 0, 0], C.center);
    this.#cube('spine1', [0.25, 0.11, 0.16], [0, 0.06, 0], C.center);
    this.#cube('spine2', [0.28, 0.11, 0.17], [0, 0.06, 0], C.center);
    this.#cube('spine3', [0.33, 0.18, 0.2], [0, 0.095, 0], C.center);
    this.#cube('neck', [0.09, 0.09, 0.09], [0, 0.035, 0], C.center);
    this.#cube('head', [0.17, 0.22, 0.2], [0, 0.11, 0.01], C.center);
    this.#cube('head', [0.13, 0.035, 0.02], [0, 0.13, 0.112], C.dark);

    for (const [s, side] of [['L', 1], ['R', -1]]) {
      const color = side > 0 ? C.left : C.right;
      this.#bone('clavicle' + s, 'spine3', v(side * 0.03, 0.14, 0));
      this.#bone('arm' + s, 'clavicle' + s, v(side * 0.18, 0, 0));
      this.#bone('forearm' + s, 'arm' + s, v(0, -S.upperArm, 0));
      this.#bone('hand' + s, 'forearm' + s, v(0, -S.forearm, 0));
      this.#cube('clavicle' + s, [0.1, 0.08, 0.12], [side * 0.165, 0, 0], color);
      this.#cube('arm' + s, [0.085, 0.24, 0.085], [0, -0.15, 0], color);
      this.#cube('forearm' + s, [0.07, 0.225, 0.07], [0, -0.125, 0], color);
      this.#cube('hand' + s, [0.035, 0.16, 0.085], [0, -0.09, 0], color);

      this.#bone('leg' + s, 'hips', v(side * S.stance, S.hipJoint - S.hips, 0));
      this.#bone('shin' + s, 'leg' + s, v(0, -S.thigh, 0));
      this.#bone('foot' + s, 'shin' + s, v(0, -S.shin, 0));
      this.#bone('toe' + s, 'foot' + s, v(0, -S.ankle, S.ball));
      this.#cube('leg' + s, [0.13, 0.38, 0.14], [0, -0.215, 0], color);
      this.#cube('shin' + s, [0.1, 0.37, 0.11], [0, -0.21, 0], color);
      this.#cube('foot' + s, [0.095, 0.075, S.ball - S.heel], [0, -S.ankle + 0.0375, (S.ball + S.heel) / 2], color);
      this.#cube('toe' + s, [0.095, 0.045, 0.075], [0, 0.0225, 0.0385], color);
    }
  }

  apply(pose) {
    const { bones } = this;
    const hips = pose.hips ?? {};
    this.overreach = {};
    bones.hips.position.set(hips.x ?? 0, SIZE.hips + (hips.y ?? 0), hips.z ?? 0);
    for (const name of ['hips', 'spine1', 'spine2', 'spine3', 'neck', 'head']) {
      bones[name].quaternion.copy(turn(pose[name]));
    }
    this.root.updateMatrixWorld(true);
    for (const [s, side] of [['L', 1], ['R', -1]]) {
      this.#leg(s, side, pose['leg' + s] ?? {}, pose['foot' + s] ?? {});
      this.#arm(s, side, pose['clavicle' + s] ?? {}, pose['arm' + s] ?? {}, pose['hand' + s] ?? {});
    }
    this.root.updateMatrixWorld(true);
  }

  #leg(s, side, leg, foot) {
    const bones = this.bones;
    const upper = bones['leg' + s], lower = bones['shin' + s], end = bones['foot' + s];
    const pitch = foot.pitch ?? 0;
    const height = foot.y ?? 0;

    // FK: rotations relative to the pelvis and the shin.
    upper.quaternion.copy(limb(side, leg));
    lower.quaternion.copy(about(X, leg.bend ?? 0));
    end.quaternion.copy(turn({ pitch, yaw: side * (leg.ankleYaw ?? 0), roll: side * (leg.ankleRoll ?? 0) }));

    bones['toe' + s].quaternion.copy(about(X, -(foot.toe ?? 0)));

    // IK: the sole is placed in the space of the actor.
    this.plant(s, {
      point: v(side * (SIZE.stance + (foot.out ?? 0)) + (foot.x ?? 0), height, foot.z ?? 0),
      yaw: side * (foot.turn ?? 0), pitch, roll: foot.roll ?? 0, knee: foot.knee ?? 0, toe: foot.toe, lift: height,
    }, foot.ik ?? 1);
  }

  /**
   * Puts a sole on a point of the world, by leg IK. The foot rolls over its ball (pitch > 0, heel up)
   * or its heel (toes up). `lift` is the height above the ground: near it the toes stay flat.
   */
  plant(s, { point, yaw = 0, pitch = 0, roll = 0, knee = 0, toe, lift = 0 }, weight = 1) {
    if (weight <= 0) return;
    const bones = this.bones;
    const heading = about(Y, yaw);
    const world = mul(heading, about(X, pitch), about(Z, roll));
    const pivot = v(0, -SIZE.ankle, pitch > 0 ? SIZE.ball : SIZE.heel);
    const target = v(point.x, point.y + SIZE.ankle, point.z)
      .add(pivot.clone().applyQuaternion(heading))
      .sub(pivot.clone().applyQuaternion(world));
    // The knee points between the pelvis heading and the foot heading; `knee` opens it outwards.
    const pole = v(0, 0, 1).applyQuaternion(bones.hips.getWorldQuaternion(new THREE.Quaternion()))
      .add(v(0, 0, 1).applyQuaternion(heading))
      .applyQuaternion(about(Y, SIDE[s] * knee));
    this.#reach('foot' + s, target, pole, weight, world);
    const flat = (1 - THREE.MathUtils.smoothstep(lift, 0, 0.08)) * THREE.MathUtils.clamp(pitch, 0, 75);
    bones['toe' + s].quaternion.slerp(about(X, -(toe ?? flat)), weight);
  }

  /**
   * Puts a wrist on a point of the world, by arm IK. `fingers` and `palm` are directions in the world;
   * give both to orient the hand. `elbow` opens the elbow outwards.
   */
  hold(s, { point, fingers, palm, elbow = 20 }, weight = 1) {
    if (weight <= 0) return;
    const side = SIDE[s];
    const chest = this.bones.spine3.getWorldQuaternion(new THREE.Quaternion());
    const pole = v(0, -0.3, -1).applyQuaternion(about(Y, -side * elbow)).applyQuaternion(chest);
    let world;
    if (fingers && palm) {
      const y = fingers.clone().negate().normalize();
      const x = palm.clone().multiplyScalar(-side);
      x.addScaledVector(y, -x.dot(y)).normalize();
      world = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
    }
    this.#reach('hand' + s, point, pole, weight, world);
  }

  /** Turns a leg in the hip and the foot in the ankle until the toes point at `point` of the world. The knee keeps its bend. */
  aim(s, point, weight = 1) {
    if (weight <= 0) return;
    const foot = this.bones['foot' + s], leg = this.bones['leg' + s];
    const ball = foot.localToWorld(v(0, -SIZE.ankle, SIZE.ball));
    const away = THREE.MathUtils.smoothstep(ball.distanceTo(point), 0, 0.5);
    // The ankle turns to the point little by little.
    for (const [bone, w] of [[leg, weight], [foot, weight * away]]) {
      bone.updateWorldMatrix(true, true);
      const joint = bone.getWorldPosition(v(0, 0, 0));
      const toes = foot.localToWorld(v(0, -SIZE.ankle, SIZE.ball)).sub(joint).normalize();
      const swing = new THREE.Quaternion().setFromUnitVectors(toes, point.clone().sub(joint).normalize());
      const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
      const goal = parent.invert().multiply(swing).multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
      bone.quaternion.slerp(goal, w);
    }
    // The toes unroll while the foot moves away from the point.
    foot.updateWorldMatrix(true, true);
    const pitch = THREE.MathUtils.radToDeg(Math.asin(-v(0, 0, 1).transformDirection(foot.matrixWorld).y));
    this.bones['toe' + s].quaternion.slerp(about(X, (THREE.MathUtils.smoothstep(ball.distanceTo(point), 0, 1) - 1) * THREE.MathUtils.clamp(pitch, 0, 75)), weight);
  }

  /** Shifts a hand or a foot by a vector of the world and keeps its orientation. `swing` turns the elbow or the knee around the line from the shoulder or the hip to it, in radians. */
  nudge(limb, push, swing = 0) {
    const end = this.bones[limb];
    const joint = end.parent.getWorldPosition(v(0, 0, 0));
    const root = end.parent.parent.getWorldPosition(v(0, 0, 0));
    const target = end.getWorldPosition(v(0, 0, 0));
    const middle = root.clone().add(target).multiplyScalar(0.5);
    const hinge = limb.startsWith('foot') ? 1 : -1;
    const pole = joint.sub(middle).add(v(0, 0, 0.01 * hinge).applyQuaternion(end.parent.getWorldQuaternion(new THREE.Quaternion())));
    target.add(push);
    if (swing) pole.applyAxisAngle(target.clone().sub(root).normalize(), swing);
    this.#reach(limb, target, pole, 1, end.getWorldQuaternion(new THREE.Quaternion()), 0);
  }

  /** Shifts a foot by `push`, turns it by `spin` (both in the world) and bends the toes to `toe` [degrees, weight]. The knee stays on its side. */
  correct(limb, { push, spin = new THREE.Quaternion(), toe }, weight = 1) {
    const end = this.bones[limb], goal = new THREE.Quaternion().slerp(spin, weight).multiply(end.getWorldQuaternion(new THREE.Quaternion()));
    this.nudge(limb, push.multiplyScalar(weight));
    end.quaternion.copy(end.parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(goal));
    if (toe) this.bones['toe' + limb.at(-1)].quaternion.slerp(about(X, -toe[0]), toe[1] * weight);
  }

  #arm(s, side, clavicle, arm, hand) {
    const bones = this.bones;
    const upper = bones['arm' + s], lower = bones['forearm' + s], end = bones['hand' + s];
    bones['clavicle' + s].quaternion.copy(mul(about(Y, -side * (clavicle.forward ?? 0)), about(Z, side * (clavicle.lift ?? 0))));
    upper.quaternion.copy(limb(side, arm));
    lower.quaternion.copy(about(X, -(arm.bend ?? 0)));
    end.quaternion.copy(mul(about(Y, -side * (hand.twist ?? 0)), about(X, -(hand.tilt ?? 0)), about(Z, -side * (hand.flex ?? 0))));

    // IK: the wrist goes to a position in the space of the actor.
    this.hold(s, { point: v(arm.x ?? 0, arm.y ?? 0, arm.z ?? 0), elbow: arm.elbow }, arm.ik ?? 0);
  }

  // Two-bone IK in the world. `hinge` is 1 when the joint bends backwards (knee) and -1 when it bends forwards (elbow).
  #reach(name, target, pole, weight, endWorld, ease = 0.07) {
    const leg = name.startsWith('foot');
    const [a, b, hinge] = leg ? [SIZE.thigh, SIZE.shin, 1] : [SIZE.upperArm, SIZE.forearm, -1];
    const end = this.bones[name], lower = end.parent, upper = lower.parent;
    upper.updateWorldMatrix(true, false);
    const from = upper.getWorldPosition(v(0, 0, 0));
    const parent = upper.parent.getWorldQuaternion(new THREE.Quaternion());
    const dir = target.clone().sub(from);
    const wanted = dir.length();
    const max = (a + b) * 0.9995;
    // An arm never gets quite straight: near its full length the elbow would open and close with a snap.
    const soft = leg ? 0 : ease, over = wanted - (max - soft);
    const reached = soft && over > 0 ? max - soft * Math.exp(-over / soft) : wanted;
    const d = THREE.MathUtils.clamp(reached, Math.abs(a - b) + 0.02, max);
    if (wanted > max && weight > 0.9) this.overreach[name] = wanted - max;
    dir.normalize();

    const bendDir = pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const cos = THREE.MathUtils.clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1);
    const joint = from.clone().addScaledVector(dir, a * cos).addScaledVector(bendDir, a * Math.sqrt(1 - cos * cos));
    const tip = from.clone().addScaledVector(dir, d);
    const axis = dir.clone().negate().cross(bendDir).multiplyScalar(hinge).normalize();

    const aim = (start, stop) => {
      const up = start.clone().sub(stop).normalize();
      const forward = axis.clone().cross(up);
      return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(axis, up, forward));
    };
    const upperWorld = aim(from, joint);
    const lowerWorld = aim(joint, tip);
    upper.quaternion.slerp(parent.invert().multiply(upperWorld), weight);
    lower.quaternion.slerp(upperWorld.clone().invert().multiply(lowerWorld), weight);
    if (endWorld) end.quaternion.slerp(lowerWorld.clone().invert().multiply(endWorld), weight);
  }
}

// A hanging limb: `swing` forward, `out` to its side, `twist` inwards around its own axis.
function limb(side, { swing = 0, out = 0, twist = 0 }) {
  return mul(about(X, -swing), about(Z, side * out), about(Y, -side * twist));
}
