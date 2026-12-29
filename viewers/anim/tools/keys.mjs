// Takes poses out of a script as key frames for Kimodo: node tools/keys.mjs CLIP OUTPUT.json --prompt TEXT [--at 0,0.8,1.1]
// With --length SECONDS the poses are the start of a new motion: the first one is moved to the origin, looking at +Z, at frame 0.
// Without --at it uses the `times` that the clip exports. The rotations are global, for the SOMA skeleton, whose T-pose is the identity.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import { Rig, SIZE } from '../core/rig.js';
import { clips } from './clips.mjs';

const { values: o, positionals: [name, output] } = parseArgs({ allowPositionals: true, options: { prompt: { type: 'string' }, at: { type: 'string' }, length: { type: 'string' } } });
const { default: clip, times } = await clips.load(name);
const script = clip.pose ? (t) => clip.pose(t) : (t) => clip.actors.hero.pose(t); // of a scene: only while the actor has no way of his own
const at = o.at ? o.at.split(',').map(Number) : times;
const FPS = 30, SCALE = 0.994, ANKLE = 0.072; // the leg of SOMA to ours, and the height of its ankle on the floor

const rig = new Rig();
if (o.length) { // a body that lies on its back looks to its feet: the hips tell the direction, not the chest
  rig.apply(script(at[0]));
  const middle = rig.bones.hips.getWorldPosition(new THREE.Vector3()), left = new THREE.Vector3(1, 0, 0).applyQuaternion(rig.bones.hips.getWorldQuaternion(new THREE.Quaternion()));
  const yaw = Math.atan2(-left.z, left.x);
  rig.root.position.set(-middle.x, 0, -middle.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
  rig.root.rotation.set(0, -yaw, 0);
}
const trunk = { Hips: 'hips', Spine1: 'spine1', Spine2: 'spine2', Chest: 'spine3', Neck1: 'neck', Head: 'head' };
const limbs = { Shoulder: 'clavicle', Arm: 'arm', ForeArm: 'forearm', Hand: 'hand', Leg: 'leg', Shin: 'shin', Foot: 'foot', ToeBase: 'toe' };
const keys = at.map((t) => {
  rig.apply(script(t));
  rig.root.updateMatrixWorld(true);
  const q = (bone) => rig.bones[bone].getWorldQuaternion(new THREE.Quaternion());
  const p = (bone) => rig.bones[bone].getWorldPosition(new THREE.Vector3());
  const rotations = Object.fromEntries(Object.entries(trunk).map(([joint, bone]) => [joint, q(bone).toArray()]));
  for (const [s, side, S] of [['L', 1, 'Left'], ['R', -1, 'Right']]) {
    const spread = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -side * Math.PI / 2); // our arms hang, those of SOMA are out
    for (const [joint, bone] of Object.entries(limbs)) {
      const world = q(bone + s);
      rotations[S + joint] = (['Arm', 'ForeArm', 'Hand'].includes(joint) ? world.multiply(spread) : world).toArray();
    }
  }
  const middle = p('legL').add(p('legR')).multiplyScalar(0.5);
  middle.y += ANKLE * SCALE - SIZE.ankle;
  return { frame: Math.round((o.length ? t - at[0] : t) * FPS), middle: middle.divideScalar(SCALE).toArray(), rotations };
});
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify({ prompt: o.prompt ?? '', frames: Math.round((o.length ?? clip.duration) * FPS), keys }));
console.log(`${output}: ${keys.length} poses at frames ${keys.map((k) => k.frame).join(', ')}`);
