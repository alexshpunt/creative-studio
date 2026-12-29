// A physical pass over a script: node tools/weigh.mjs CLIP [--actor hero] [--from 0] [--to 4] [--friction 1] [--name physical-CLIP]
// The network of NVIDIA (core/tracker.js) drives a body with a real mass to follow the script. It stays close where the script is possible,
// and leaves it where the script asks for more than muscles, balance and friction give. The report is the list of these places,
// the motion itself goes to takes/physical-CLIP.js.
//
// With forces: node tools/weigh.mjs NAME [--only RUN] takes simulations/NAME.js, { clip, from, to, runs: { RUN: { forces, muscle } } }.
// Every run does the script while its forces push him (core/forces.js), and goes to takes/NAME-RUN.js.
import * as THREE from 'three';
import loadMujoco from '@mujoco/mujoco';
import { existsSync } from 'node:fs';
import { hinges, read } from '../core/body.js';
import { impulse } from '../core/forces.js';
import { Rig } from '../core/rig.js';
import { spot } from '../core/trails.js';
import { Tracker } from '../core/tracker.js';
import { World } from '../core/world.js';
import { clips } from './clips.mjs';
import { lift, lowest, recording } from './recording.mjs';
import { project } from './project.mjs';

const args = process.argv.slice(2), title = args[0];
const option = (name, fallback) => { const i = args.indexOf('--' + name); return i < 0 ? fallback : args[i + 1]; };
const FPS = 60, D = 1 / 240, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const FAR = 0.12; // m: the network follows a recorded human within this distance, more is the script
const AIR = 0.02; // m: the script flies when its lowest point is higher than this

const plan = existsSync(`simulations/${title}.js`) ? (await import(`${project}/simulations/${title}.js`)).default : {};
if (existsSync(`simulations/${title}.js`) && !plan.runs) throw new Error(`simulations/${title}.js has no \`runs\`: use tools/simulate.mjs`);
const clip = plan.clip ?? title, { default: file } = await clips.load(clip);
const world = new World(file), who = option('actor', plan.actor ?? Object.keys(world.actors)[0]), { rig } = world.actors[who];
const { duration, speed = 0, loop } = file, cycle = loop && speed;
const from = Number(option('from', plan.from ?? 0)), to = Number(option('to', plan.to ?? (cycle ? Math.max(4, 2 * duration) : duration)));
const mujoco = await loadMujoco(), s = (t) => t.toFixed(2);

// The script in the world. A cycle runs on, over the ground that moves under it in the viewer.
const script = (t) => {
  const time = Math.max(0, t);
  world.update(cycle ? time % duration : Math.min(duration, time));
  return { z: speed * time };
};
script(from);
const props = Object.values(world.props).map(({ mesh, half }) => ({ half, quaternion: mesh.quaternion.clone(), position: mesh.localToWorld(V(0, half.y, 0)) }));

if (plan.runs) {
  for (const [key, run] of Object.entries(plan.runs)) {
    if (option('only', key) !== key) continue;
    const { fell, seconds, hips, back, drift } = await go(`${title}-${key}`, run);
    const pushes = run.forces.filter((f) => Array.isArray(f.push)).map((f) => { const { impulse: j, speed: v } = impulse(f); return `${f.on} ${j.toFixed(0)} N·s = ${s(v)} m/s`; });
    console.log(`takes/${title}-${key}.js (${pushes.join(', ') || 'no single push'}): ${fell === null ? 'he stays on his feet' : `HE FALLS at ${s(fell)} s`}, `
      + `the pelvis goes ${Math.round(hips.size * 100)} cm ${where(hips.way)} at ${s(hips.at)} s${fell !== null ? '' : back === null ? `, at ${s(seconds)} s still ${Math.round(drift * 100)} cm away` : `, back in the script at ${s(back)} s`}`);
  }
} else {
  const name = option('name', 'physical-' + clip), { fell, seconds, off, flights } = await go(name, {});
  console.log(`takes/${name}.js: ${s(seconds)} s${fell === null ? ', he stays on his feet' : `, HE FALLS at ${s(fell)} s`}`);
  const air = (w) => w.filter((x) => x.to - x.from > 0.03).slice(0, 8).map((x) => `${s(x.from)}–${s(x.to)}`).join(', ') || 'never';
  if (!props.length) console.log(`in the air, script: ${air(flights.script)}\nin the air, body:   ${air(flights.body)}`);
  const found = Object.entries(off).flatMap(([n, w]) => w.map((x) => ({ n, ...x })))
    // A cycle repeats itself.
    .filter((x) => x.to - x.from > 0.03 && (!cycle || x.from - from < 2 * duration)).sort((a, b) => a.from - b.from);
  console.log(found.length ? `farther than ${FAR * 100} cm from the script (the pelvis in the world, the rest from the pelvis):` : `within ${FAR * 100} cm of the script everywhere`);
  for (const x of found) console.log(`  ${s(x.from)}–${s(x.to)} s ${x.n}: ${Math.round(x.size * 100)} cm ${where(x.way)} at ${s(x.at)} s`);
}

function where(v) {
  const i = [0, 1, 2].reduce((a, b) => (Math.abs(v.getComponent(b)) > Math.abs(v.getComponent(a)) ? b : a));
  return [['to the left', 'to the right'], ['higher', 'lower'], ['ahead', 'behind']][i][v.getComponent(i) > 0 ? 0 : 1];
}

/** The body does the script once and writes the take. */
async function go(name, { forces = [], muscle, give }) {
  const tracker = await Tracker.load(mujoco, { props, friction: Number(option('friction', 1)), forces, muscle });
  let past;
  const shift = V(); // how far the script moved after him
  const goal = (t) => { const { z } = script(t); past = tracker.from(rig, past); return past.with(0, past[0] + z + shift.z).with(1, past[1] + shift.x); }; // forward is its first axis, left the second
  const start = goal(from);
  tracker.start(start, tracker.speed(start, goal(from + D), D));

  const body = new Rig(), list = hinges(body), frames = [], off = {}, flights = { script: [], body: [] };
  const NAMES = ['hips', 'head', 'handL', 'handR', 'footL', 'footR'];
  const mark = (windows, on, t, size = 0) => {
    const last = windows.at(-1);
    if (!on) return;
    if (last && t - last.to < 0.1) { last.to = t; if (size > last.size) Object.assign(last, { size, at: t }); } else windows.push({ from: t, to: t, size, at: t });
  };
  let fell = null, hips = { size: 0, at: from, way: V() }, back = null, drift = V();
  for (let f = 0; f <= Math.round((to - from) * FPS); f++) {
    const t = from + f / FPS;
    tracker.to(body);
    body.root.updateMatrixWorld(true);
    frames.push({
      angles: read(body, list), position: body.bones.hips.getWorldPosition(V()), spin: body.bones.hips.getWorldQuaternion(new THREE.Quaternion()),
      deep: Math.max(0, -lowest(body, /^(foot|toe|shin)/)),
    });
    const { z } = script(t), place = Object.fromEntries(NAMES.map((n) => [n, [spot(rig, n).add(V(0, 0, z)), spot(body, n)]]));
    if (fell === null && place.head[0].y - place.head[1].y > 0.5) fell = t;
    drift = place.hips[1].clone().sub(place.hips[0]);
    if (drift.length() > hips.size) hips = { size: drift.length(), at: t, way: drift };
    if (drift.length() > FAR) back = null; else back ??= t;
    if (fell === null) for (const n of NAMES) {
      // The pelvis in the world, everything else from the pelvis.
      const way = place[n][1].clone().sub(place[n][0]).sub(n === 'hips' ? V() : drift);
      mark((off[n] ??= []), way.length() > FAR, t, way.length());
      const w = off[n].at(-1);
      if (w?.at === t) w.way = way;
    }
    mark(flights.script, lowest(rig) > AIR && !props.length, t);
    mark(flights.body, !tracker.touching().length, t);
    if (fell !== null && t > fell + 1 && !forces.length) break;
    if (give && t > forces[0].from) { // the script goes after him, so he may step away instead of fighting for the old place
      shift.add(drift.clone().setY(0).sub(shift).multiplyScalar(0.4));
      tracker.cache.clear();
    }
    await tracker.frame(t, goal);
  }
  lift(frames);
  const take = recording(list);
  take.put(frames);
  await take.save(name, FPS, `Generated by tools/weigh.mjs from ${plan.runs ? `simulations/${title}.js` : `the clip ${clip}`} (${who}): the script as a body with a real mass does it.`);
  return { fell, seconds: frames.length / FPS, off, flights, hips, back, drift: drift.length() };
}
