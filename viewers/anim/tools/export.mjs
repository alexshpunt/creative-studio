// Writes a clip as an FBX file for Unity, Unreal, Blender or Maya, then reads the file back and compares it with the script.
//   node tools/export.mjs hop [--fps 60]
// Every actor gets a file of its own: exports/CLIP.fbx, or exports/CLIP.ACTOR.fbx when a scene has more than one.
// The file has one skinned mesh, a skeleton with the bone names of Mixamo in a T-pose, and one take with a key on every frame.
// Units are centimetres, Y is up, the character faces +Z. The hips carry the way through the scene.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FBXExporter } from '@comfyorg/fbx-exporter-three';
import { World } from '../core/world.js';
import { clips } from './clips.mjs';
import { project } from './project.mjs';

const CM = 100;
// The exporter names the axis like Blender does, the way into the screen. This gives the usual axes of Maya and Mixamo,
// with the character towards the viewer; its default 'Z' turns him around in every program that reads the axes.
const AWAY = '-Z';
const CENTER = { hips: 'Hips', spine1: 'Spine', spine2: 'Spine1', spine3: 'Spine2', neck: 'Neck', head: 'Head' };
const LIMB = { clavicle: 'Shoulder', arm: 'Arm', forearm: 'ForeArm', hand: 'Hand', leg: 'UpLeg', shin: 'Leg', foot: 'Foot', toe: 'ToeBase' };
const T_POSE = { armL: { out: 90 }, armR: { out: 90 }, footL: { ik: 0 }, footR: { ik: 0 } };

const boneName = (name) => CENTER[name] ?? { L: 'Left', R: 'Right' }[name.at(-1)] + LIMB[name.slice(0, -1)];

function keyTimes(duration, fps) {
  const times = Array.from({ length: Math.floor(duration * fps + 1e-6) + 1 }, (_, i) => i / fps);
  // A cycle must end exactly where it begins, also when its length is not a whole number of frames.
  if (duration - times.at(-1) > 1e-4) times.push(duration);
  return times;
}

/** The cubes of a rig as one skinned mesh over real bones, bound in the T-pose. */
function skinned(rig) {
  rig.root.position.set(0, 0, 0);
  rig.root.quaternion.identity();
  rig.apply(T_POSE);

  const names = Object.keys(rig.bones), bones = {};
  for (const name of names) {
    const source = rig.bones[name], bone = new THREE.Bone();
    bone.name = boneName(name);
    bone.position.copy(source.position).multiplyScalar(CM);
    bone.quaternion.copy(source.quaternion);
    bones[name] = bone;
    bones[source.parent.name]?.add(bone);
  }

  const pieces = [], materials = [];
  rig.root.traverse((cube) => {
    if (!cube.isMesh) return;
    const piece = cube.geometry.clone().applyMatrix4(cube.matrixWorld).scale(CM, CM, CM), count = piece.attributes.position.count;
    const index = names.indexOf(cube.parent.name);
    piece.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Array.from({ length: count }, () => [index, 0, 0, 0]).flat(), 4));
    piece.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
    pieces.push(piece);
    materials.push(new THREE.MeshStandardMaterial({ name: `${boneName(cube.parent.name)}${materials.length}`, color: cube.material.color.clone().convertLinearToSRGB() })); // FBX keeps colours in sRGB
  });

  const mesh = new THREE.SkinnedMesh(mergeGeometries(pieces, true), materials);
  mesh.name = 'Body';
  const scene = new THREE.Scene();
  scene.add(bones.hips, mesh);
  scene.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(names.map((n) => bones[n])));
  return scene;
}

/** Plays the script with all its layers and writes down every bone at every key. */
function bake(world, rig, name, times) {
  const names = Object.keys(rig.bones), turns = Object.fromEntries(names.map((n) => [n, []])), way = [];
  const place = new THREE.Matrix4(), position = new THREE.Vector3(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
  for (const t of times) {
    world.update(t);
    for (const n of names) turns[n].push(...rig.bones[n].quaternion.toArray());
    // The skeleton has no node above the hips, so they take the place of the actor in the scene too.
    place.copy(rig.bones.hips.matrixWorld).decompose(position, rotation, scale);
    way.push(...position.multiplyScalar(CM).toArray());
    turns.hips.splice(-4, 4, ...rotation.toArray());
  }
  return new THREE.AnimationClip(name, times.at(-1), [
    new THREE.VectorKeyframeTrack('Hips.position', times, way),
    ...names.map((n) => new THREE.QuaternionKeyframeTrack(`${boneName(n)}.quaternion`, times, turns[n])),
  ]);
}

// FBX keeps rotations as Euler angles, and every rotation has two sets of them. The exporter always takes the set with Y within
// 90 degrees, so a limb that passes the pole flips by 180 degrees between two keys. This takes the set next to the key before.
function smoothAngles({ animStacks }) {
  const near = (angle, before) => angle - 360 * Math.round((angle - before) / 360);
  const turns = animStacks.flatMap((s) => s.curveNodes).filter((n) => n.attrName === 'R');
  for (const { curves: [x, y, z] } of turns) {
    for (let i = 1; i < x.values.length; i++) {
      const before = [x, y, z].map((c) => c.values[i - 1]), now = [x, y, z].map((c) => c.values[i]);
      const sets = [now, [now[0] + 180, 180 - now[1], now[2] + 180]].map((set) => set.map((angle, k) => near(angle, before[k])));
      const [first, second] = sets.map((set) => Math.hypot(...set.map((angle, k) => angle - before[k])));
      (first <= second ? sets[0] : sets[1]).forEach((angle, k) => { [x, y, z][k].values[i] = angle; });
    }
  }
}

/** The largest distance in mm between a joint of the file and the same joint of the script, on the keys and halfway between them. */
function compare(bytes, world, rig, times) {
  const file = new FBXLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  const mixer = new THREE.AnimationMixer(file), a = new THREE.Vector3(), b = new THREE.Vector3();
  const [take] = file.animations;
  if (!take) throw new Error('The file has no animation');
  const action = mixer.clipAction(take).setLoop(THREE.LoopOnce);
  action.clampWhenFinished = true;
  const worst = (moments) => {
    let max = { mm: 0 };
    for (const t of moments) {
      action.reset().play(); // at its end an action pauses, and `setTime` alone does not wake it
      mixer.setTime(t);
      file.updateMatrixWorld(true);
      world.update(t);
      for (const [name, bone] of Object.entries(rig.bones)) {
        const joint = file.getObjectByName(boneName(name));
        if (!joint) throw new Error(`The file has no bone ${boneName(name)}`);
        const mm = joint.getWorldPosition(a).distanceTo(bone.getWorldPosition(b).multiplyScalar(CM)) * 10;
        if (mm > max.mm) max = { mm, name: boneName(name), t };
      }
    }
    return max.name ? `${max.mm.toFixed(2)} mm (${max.name}, ${max.t.toFixed(3)} s)` : '0 mm';
  };
  return `largest error on the keys ${worst(times)}, between them ${worst(times.slice(1).map((t, i) => (t + times[i]) / 2))}`;
}

const { values: o, positionals: [name] } = parseArgs({ allowPositionals: true, options: { fps: { type: 'string', default: '60' } } });
const fps = Number(o.fps);
const { default: file } = await clips.load(name);
const world = new World(file), actors = Object.values(world.actors), times = keyTimes(file.duration, fps);
await mkdir(`${project}/exports`, { recursive: true });

for (const { name: actor, rig } of actors) {
  const clip = bake(world, rig, name, times);
  const exporter = new FBXExporter();
  exporter.register(smoothAngles);
  const bytes = exporter.parseSync(skinned(rig), { axisUp: 'Y', axisForward: AWAY, unitScale: 1, fps, animations: [clip] });
  const path = `exports/${actors.length > 1 ? `${name}.${actor}` : name}.fbx`;
  await writeFile(`${project}/${path}`, bytes);
  console.log(`${path}: ${clip.duration.toFixed(2)} s, ${times.length} keys, ${Math.round(bytes.length / 1024)} KB; ${compare(bytes, world, rig, times)}`);
}
