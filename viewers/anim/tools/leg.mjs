// Real angles of the left leg over a cycle: node tools/leg.mjs CLIP
import * as THREE from 'three';
import { World } from '../core/world.js';
import { clips } from './clips.mjs';
const { default: clip } = await clips.load(process.argv[2]);
const world = new World(clip), { rig } = Object.values(world.actors)[0];
const at = (b, y = 0, z = 0) => rig.bones[b].localToWorld(new THREE.Vector3(0, y, z));
const deg = (a, b) => (Math.atan2(b.z - a.z, a.y - b.y) * 180) / Math.PI;
for (let i = 0; i < clip.duration * 60; i++) {
  world.update(i / 60);
  const hip = at('legL'), knee = at('shinL'), ankle = at('footL'), ball = at('footL', -0.08, 0.12), heel = at('footL', -0.08, -0.07);
  const thigh = deg(hip, knee), shin = deg(knee, ankle), sole = (Math.atan2(heel.y - ball.y, ball.z - heel.z) * 180) / Math.PI;
  console.log((i / 60).toFixed(3), 'phase', (i / 60 / clip.duration).toFixed(2), '| thigh', thigh.toFixed(0), 'knee', (thigh - shin).toFixed(0), 'ankle stretch', (sole + shin).toFixed(0), '| ball', (ball.y * 100).toFixed(1), '| hip', (hip.y * 100).toFixed(1), 'z', (hip.z * 100).toFixed(1));
}
