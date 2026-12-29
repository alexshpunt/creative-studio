// The helpers for scripts, each one against what it promises. Run: npm test
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { take } from '../core/motion.js';
import { plant, stands } from '../core/plant.js';
import { Rig, SIZE } from '../core/rig.js';
import { follow, solve } from '../core/solve.js';
import { springs } from '../core/springs.js';
import { measure, spot, trails } from '../core/trails.js';
import { warp } from '../core/warp.js';
import { World } from '../core/world.js';
import { clips } from '../tools/clips.mjs';
import slip from './project/takes/slip.js';

const { default: hop } = await clips.load('hop');

const near = (a, b, within, what) => assert.ok(Math.abs(a - b) <= within, `${what}: ${a}, expected ${b} ± ${within}`);
const show = (pose) => { const rig = new Rig(); rig.apply(pose); return rig; };
const at = (rig, bone, point = [0, 0, 0]) => rig.bones[bone].localToWorld(new THREE.Vector3(...point));
const BALL = [0, -SIZE.ankle, SIZE.ball], STAND = { hips: { y: -0.02 } };

test('trails: length and speed of a known motion', () => {
  // A pelvis that swings by 0.3 m: 4 · 0.3 m of way, 2π · 0.3 m/s in the middle.
  const world = new World({ duration: 1, loop: true, pose: (t) => ({ hips: { x: 0.3 * Math.sin(2 * Math.PI * t) } }) });
  const { length, fastest } = measure(trails(world, Object.keys(world.actors)[0], ['hips']).hips);
  near(length, 1.2, 0.02, 'length');
  near(fastest.speed, 2 * Math.PI * 0.3, 0.05, 'fastest');
});

test('solve: the hand gets there, the feet stay, the weight is over them', () => {
  for (const goal of [[-0.3, 1.2, 0.4], [-0.2, 0.3, 0.45], [-0.15, 1.05, 0.8]]) {
    const rig = show(solve(STAND, { handR: goal })), rest = show(STAND);
    near(at(rig, 'handR').distanceTo(new THREE.Vector3(...goal)), 0, 0.01, `hand at ${goal}`);
    for (const foot of ['footL', 'footR']) near(at(rig, foot, BALL).distanceTo(at(rest, foot, BALL)), 0, 0.005, foot);
    const com = spot(rig, 'com');
    assert.ok(com.z > SIZE.heel && com.z < 0.2, `the weight is at ${com.z}`);
  }
});

test('solve: a goal out of reach does not tear the body', () => {
  const rig = show(solve(STAND, { handR: [-0.3, 1.2, 2] })), com = spot(rig, 'com');
  assert.ok(com.z > SIZE.heel && com.z < 0.22, `the weight is at ${com.z}`);
  // The hand pulls with all it has, so the feet give way a little.
  near(at(rig, 'footL', BALL).y, 0, 0.02, 'the ball of the foot');
});

test('follow: the hand is on the moving goal between the solved frames too', () => {
  const goal = (t) => [-0.3 + 0.08 * Math.sin(25 * t), 1.1, 0.4], pose = follow(() => STAND, (t) => ({ handR: goal(t) }), { duration: 1 });
  for (const t of [0, 0.33, 0.77, 1]) near(at(show(pose(t)), 'handR').distanceTo(new THREE.Vector3(...goal(t))), 0, 0.01, `hand at ${t} s`);
});

test('springs: lag behind a turn, settle on the script, do not depend on the order of the calls', () => {
  const script = (t) => ({ hips: { yaw: 60 * Math.min(1, t / 0.3) }, armR: { swing: 5, out: 10, bend: 15 } });
  const options = { duration: 4 }, pose = springs(script, { armR: {} }, options), late = pose(4), turning = pose(0.3);
  const swing = Math.hypot(turning.armR.swing - 5, turning.armR.out - 10);
  assert.ok(swing > 3, `the arm lags by ${swing}°`);
  for (const c of ['swing', 'out', 'bend']) near(late.armR[c], script(4).armR[c], 0.5, c);
  assert.deepEqual(springs(script, { armR: {} }, options)(0.3), turning);
});

test('springs: a loop stays closed', () => {
  const script = (t) => ({ hips: { yaw: 30 * Math.sin(Math.PI * t) }, armL: { swing: 5, out: 10, bend: 15 } });
  const pose = springs(script, { armL: {} }, { duration: 2, loop: true });
  for (const c of ['swing', 'out', 'bend']) near(pose(0).armL[c], pose(2).armL[c], 0.01, c);
});

test('plant: a foot that stands does not slide', () => {
  const duration = 5.9, raw = { pose: take(slip) }, found = stands(raw, { duration }), slide = (list) => list.reduce((s, x) => s + x.slide, 0);
  assert.ok(found.length >= 6 && slide(found) > 0.1, 'the take has stands that slide');
  const world = new World({ duration, actors: { hero: { ...plant(raw, { duration }), collide: false } } });
  for (const { limb, from, to } of found) {
    const spots = [from, (from + to) / 2, to].map((t) => { world.update(t); return at(world.actors.hero.rig, limb, BALL); });
    near(Math.max(...spots.map((s) => s.distanceTo(spots[0]))), 0, 0.005, `${limb} at ${from.toFixed(2)} s`);
  }
});

test('warp: lands on the target, falls with the gravity of the script, keeps the feet on the floor before the take-off', () => {
  const goal = [0.2, 0.3, 0.8], { marks } = hop, pose = warp(hop.pose, { ...marks, at: goal });
  const middle = (t) => { const rig = show(pose(t)); return at(rig, 'footL', BALL).add(at(rig, 'footR', BALL)).multiplyScalar(0.5); };
  const start = middle(marks.from);
  near(middle(marks.off - 0.01).distanceTo(start), 0, 0.01, 'the feet at the take-off');
  const way = middle(hop.duration).sub(start);
  [way.x, way.y, way.z].forEach((v, i) => near(v, goal[i], 0.01, 'xyz'[i]));
  const step = 0.02, t = (marks.off + marks.land) / 2, height = (s) => pose(s).hips.y;
  near((height(t + step) - 2 * height(t) + height(t - step)) / step ** 2, -9.81, 0.05, 'gravity');
  // Without a change of the target the script stays as it is.
  const same = warp(hop.pose, { ...marks, by: [0, 0, 0] });
  for (const s of [0.3, 0.6, 0.9, 1.2]) near(at(show(same(s)), 'footL').distanceTo(at(show(hop.pose(s)), 'footL')), 0, 1e-6, `the foot at ${s} s`);
});
