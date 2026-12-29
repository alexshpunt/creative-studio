// The agent's sense of motion: prints what a contact sheet cannot show.
//   node tools/check.mjs hop
import { Vector3 } from 'three';
import { SIZE } from '../core/rig.js';
import { neighbours } from '../core/collide.js';
import { World } from '../core/world.js';
import { boxOf, centerOfMass, massPoints, overlap } from '../core/physics.js';
import { clips } from './clips.mjs';

const DT = 1 / 120;
const cm = (m) => `${(m * 100).toFixed(1)} cm`;
const at = (t) => `${t.toFixed(2)} s`;

export function check(clip) {
  style = clip.style ?? [];
  const world = new World(clip);
  const speed = clip.speed ?? 0;
  const actors = Object.values(world.actors);
  const frames = Math.floor(clip.duration / DT);

  // Collisions without the layer that repairs them, to see what the script itself does.
  const raw = new Map();
  world.on.collisions = false;
  for (let i = 0; i <= frames; i++) {
    world.update(i * DT);
    for (const a of actors) for (const h of a.hits) note(raw, `${a.name}: ${h.part} in ${h.with}`, h.depth, i * DT);
  }
  world.on.collisions = true;

  const left = new Map(), self = new Map(), reach = new Map(), air = new Map(), slide = new Map(), snap = new Map(), jolts = [];
  const last = {};
  for (let i = 0; i <= frames; i++) {
    const t = i * DT;
    world.update(t);
    for (const a of actors) {
      // The own body is tested below, also for an actor without this layer.
      for (const h of a.hits) if (!h.self) note(left, `${a.name}: ${h.part} in ${h.with}`, h.depth, t);
      if (Object.values(a.rig.bones).some((bone) => bone.matrixWorld.elements.some(Number.isNaN))) throw new Error(`${a.name}: the pose at ${t.toFixed(2)} s has a channel that is not a number`);
      for (const [limb, by] of Object.entries(a.rig.overreach)) if (by > 0.002) note(reach, `${a.name}: ${limb}`, by, t);
      const parts = a.rig.parts.map((p) => ({ name: p.name, box: boxOf(p) }));
      if (i % 4 === 0) {
        parts.forEach((p, k) => parts.slice(k + 1).forEach((q) => {
          if (neighbours(p.name, q.name)) return;
          const hit = overlap(p.box, q.box);
          if (hit && hit.depth > 0.02) note(self, `${a.name}: ${p.name} in ${q.name}`, hit.depth, t);
        }));
      }
      const before = (last[a.name] ??= {});
      for (const p of parts) {
        const now = p.box.center.clone().setZ(p.box.center.z + speed * t);
        const old = before[p.name];
        const velocity = old && now.clone().sub(old.at).divideScalar(DT);
        if (old?.velocity) jolts.push({ part: `${a.name}: ${p.name}`, t, g: velocity.distanceTo(old.velocity) / DT / 9.81 });
        before[p.name] = { at: now, velocity };
      }
      // A joint per frame at 60 fps. The eye sees a pop when it turns too far in one frame or stops at once.
      if (i % 2 === 0) for (const [name, bone] of Object.entries(a.rig.bones)) {
        const old = before['joint' + name], turn = name === 'hips' ? bone.getWorldQuaternion(bone.quaternion.clone()) : bone.quaternion.clone();
        const step = old ? (turn.angleTo(old.turn) * 180) / Math.PI : 0;
        if (step > 25) note(snap, `${a.name}: ${name} turns too far`, step, t);
        if (old && old.step - step > 12) note(snap, `${a.name}: ${name} stops at once`, old.step - step, t);
        before['joint' + name] = { turn, step };
      }
      for (const s of ['L', 'R']) {
        const foot = a.rig.bones['foot' + s];
        const ball = foot.localToWorld(new Vector3(0, -SIZE.ankle, SIZE.ball)), heel = foot.localToWorld(new Vector3(0, -SIZE.ankle, SIZE.heel));
        const kind = Math.abs(ball.y - heel.y) < 0.002 ? 'flat' : ball.y < heel.y ? 'ball' : 'heel';
        const point = kind === 'heel' ? heel : ball;
        const tops = Object.values(world.props).filter((p) => over(p, ball) || over(p, heel)).map((p) => boxOf(p, new Vector3(0, p.half.y, 0))).map((b) => b.center.y + b.half[1]);
        // In flight and in a roll no foot stands, also not in the frame that leaves the floor.
        const ground = !world.active.has('physics') && [0, ...tops].some((y) => Math.abs(point.y - y) < 0.004);
        if (!ground && !world.active.has('physics') && Math.abs(point.y - a.rig.root.position.y) < 0.004) note(air, `${a.name}: foot${s} stands on nothing`, 1, t);
        point.z += speed * t;
        const old = before['sole' + s];
        // One frame at 120 fps is the foot that leaves the floor, two in a row are a slide.
        const slip = ground && old?.ground && old.kind === kind ? Math.hypot(point.x - old.point.x, point.z - old.point.z) / DT : 0;
        if (slip) note(slide, `${a.name}: foot${s}`, Math.min(slip, old.slip), t);
        before['sole' + s] = { ground, point, kind, slip };
      }
    }
  }

  for (const a of actors) {
    for (const { info } of a.motions) {
      const speeds = (t) => {
        const com = (time) => { world.update(time); return centerOfMass(massPoints(a.rig)); };
        return com(t + DT).sub(com(t)).divideScalar(DT);
      };
      const show = (v) => `(${v.toArray().map((x) => x.toFixed(2)).join(', ')})`;
      if (info.kind === 'flight') {
        console.log(`${a.name}: flight ${at(info.from)} to ${at(info.to)}, rises ${cm(info.rise)}, ${info.turns.toFixed(2)} turns, fastest ${info.fastest.toFixed(2)} turns/s, the twist needs a tilt of ${info.tiltNeeded.toFixed(0)}°`);
        console.log(`  take-off: flight ${show(info.velocity)} m/s, script before it ${show(speeds(info.from - 1.5 * DT))}`);
        console.log(`  landing: flight ${show(info.landing)} m/s, script after it ${show(speeds(info.to + 0.5 * DT))}`);
      } else {
        console.log(`${a.name}: roll ${at(info.from)} to ${at(info.to)}, rolls ${info.travel.toFixed(2)} m, slips ${cm(info.slip)}`);
        evenness(world, a, info);
      }
    }
  }
  if (actors.some((a) => a.motions.length)) console.log('Seams between script and physics, jumps in one frame (a hard landing is one, a take-off must have none):');
  for (const a of actors) seams(world, a);
  print('Collisions in the script', raw, cm);
  print('Collisions left after the repair', left, cm);
  print('Body parts inside each other', self, cm);
  print('Limbs that miss their target', reach, cm);
  print('Feet', air, () => '');
  print('Feet that slide', slide, (x) => `${x.toFixed(2)} m/s`, 0.05);
  print('Joints that snap', snap, (x) => `${x.toFixed(0)}° in a frame`);
  const strongest = [];
  for (const j of jolts.sort((a, b) => b.g - a.g)) {
    if (j.g < 12 || strongest.length === 8) break;
    if (!strongest.some((k) => Math.abs(k.t - j.t) < 0.06)) strongest.push(j);
  }
  if (strongest.length) console.log('Jolts (a landing is one, a pop in the script is another):');
  for (const { part, t, g } of strongest) console.log(`  ${part} ${g.toFixed(0)} g at ${at(t)}`);
  for (const line of allowed) console.log(`Style, not a mistake: ${line}`);
  console.log(failures ? `FAILED: ${failures} mistakes` : 'PASSED');
  return failures === 0;
}

// Where the script hands over to the physics or back, nothing may jump: every part goes on as it moved in the frame before.
// Prints how far each part is from there one frame later: joints and the trunk in degrees, the mass centre and the pelvis in cm.
function seams(world, a) {
  const D = 1 / 60, deg = 180 / Math.PI;
  const look = (t) => {
    world.update(t);
    const turns = Object.entries(a.rig.bones).map(([name, b]) => [name, name === 'hips' ? b.getWorldQuaternion(b.quaternion.clone()) : b.quaternion.clone()]);
    return { turns: new Map(turns), com: centerOfMass(massPoints(a.rig)), hips: a.rig.bones.hips.getWorldPosition(new Vector3()) };
  };
  for (const { info } of a.motions) for (const [kind, t] of [['begins', info.from], ['ends', info.to]]) {
    // A landing is an impact: the speed of the body may change at once, only the joints must not pop.
    const impact = kind === 'ends' ? info.kind === 'flight' : info.kind === 'roll', most = impact ? 25 : 8;
    const [x, y, z] = [t - D, t - 0.0005, t + D].map(look), found = [];
    for (const [name, q] of y.turns) {
      const guess = q.clone().multiply(x.turns.get(name).clone().invert()).multiply(q);
      const off = guess.angleTo(z.turns.get(name)) * deg;
      if (off > most) found.push([off / most, `${name === 'hips' ? 'trunk' : name} ${off.toFixed(0)}°`]);
    }
    for (const part of ['com', 'hips']) {
      const off = y[part].clone().multiplyScalar(2).sub(x[part]).distanceTo(z[part]);
      if (off > 0.02 && !impact) found.push([off / 0.02, `${part === 'com' ? 'mass centre' : 'pelvis'} ${cm(off)}`]);
    }
    failures += found.length;
    if (found.length) console.log(`  ${a.name}: ${info.kind} ${kind} at ${at(t)}: ${found.sort((p, q) => q[0] - p[0]).slice(0, 8).map((f) => f[1]).join(', ')}`);
  }
}

// The way of the pelvis from the back into the next move: one even speed carries the eye, a stall and a leap look like a tear.
function evenness(world, a, { from, to }) {
  const get = (t) => { world.update(t); return a.rig.bones.hips.getWorldPosition(new Vector3()); };
  const speeds = [];
  for (let t = from + 0.1; t < to + 0.5; t += 1 / 60) speeds.push({ t, v: get(t + 1 / 60).sub(get(t)).setY(0).length() * 60 });
  const all = speeds.map((s) => s.v);
  let most = { by: 0 };
  for (let i = 3; i < speeds.length; i++) if (Math.abs(all[i] - all[i - 3]) > Math.abs(most.by)) most = { by: all[i] - all[i - 3], t: speeds[i].t };
  console.log(`  the pelvis out of the roll: ${Math.min(...all).toFixed(1)} to ${Math.max(...all).toFixed(1)} m/s, the hardest change ${most.by.toFixed(1)} m/s in 0.05 s at ${at(most.t)}`);
}

function over({ mesh, half }, point) {
  const p = mesh.worldToLocal(point.clone());
  return Math.abs(p.x) <= half.x + 0.01 && Math.abs(p.z) <= half.z + 0.01;
}

// Mistakes found, and the ones that the user wants: `style: [{ check, why, from?, to? }]` in the clip. Only his word puts one there.
let failures = 0, style = [];
const allowed = new Set();
function styled(key, { first, last }) {
  const s = style.find(({ check: name, from = 0, to = Infinity }) => name.test(key) && first >= from && last <= to);
  if (s) allowed.add(`${key}: ${s.why}`);
  return !!s;
}

function note(map, key, amount, t) {
  const e = map.get(key);
  if (!e) map.set(key, { amount, t, first: t, last: t });
  else {
    e.last = t;
    if (amount > e.amount) Object.assign(e, { amount, t });
  }
}

function print(title, map, unit, least = 0) {
  const list = [...map].filter(([key, e]) => e.amount > least && !styled(key, e)).sort((a, b) => b[1].amount - a[1].amount);
  if (list.length) console.log(`${title}:`);
  if (!/in the script$/.test(title)) failures += list.length;
  for (const [key, e] of list.slice(0, 10)) console.log(`  ${key} ${unit(e.amount)} at ${at(e.t)}${e.last - e.first > DT ? ` (between ${at(e.first)} and ${at(e.last)})` : ''}`);
}

if (process.argv[1] === import.meta.filename) process.exitCode = check((await clips.load(process.argv[2])).default) ? 0 : 1;
