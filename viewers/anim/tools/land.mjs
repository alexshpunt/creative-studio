// Where the left foot is against the head around the landing of a cycle, in cm: node tools/land.mjs CLIP
import * as THREE from 'three';
import { World } from '../core/world.js';
import { clips } from './clips.mjs';
const { default: clip } = await clips.load(process.argv[2]);
const world = new World(clip), { rig } = Object.values(world.actors)[0];
const at = (b, x = 0, y = 0, z = 0) => rig.bones[b].localToWorld(new THREE.Vector3(x, y, z));
for (let i = -8; i <= 2; i++) {
  const t = (clip.duration + i / 60) % clip.duration;
  world.update(t);
  const head = at('head', 0, 0.1), foot = at('footL', 0, -0.08, 0.03);
  console.log((i / 60).toFixed(3), 'foot height', (foot.y * 100).toFixed(1), '| ahead of the head', ((foot.z - head.z) * 100).toFixed(1));
}
