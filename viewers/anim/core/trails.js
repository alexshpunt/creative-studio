// The path of a hand, a foot, the head or the centre of mass, with its speed. A contact sheet shows poses, a trail shows the motion:
// an even arc, a kink, a stop. An actor asks for it with `trails: ['handR', 'com']`, a contact sheet with `--trail handR,com`.
import * as THREE from 'three';
import { centerOfMass, massPoints } from './physics.js';
import { SIZE } from './rig.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const RATE = 120, DOT = 1 / 30; // moments in a second, and the time between two dots

// Where on a bone the trail runs, in the space of the bone. Other bones use their joint.
const POINTS = { hand: V(0, -0.09, 0), foot: V(0, -SIZE.ankle, SIZE.ball), head: V(0, 0.11, 0) };

/** Where a bone, or the centre of mass (`com`), is in the world now. */
export function spot(rig, name) {
  if (name === 'com') return centerOfMass(massPoints(rig));
  if (!rig.bones[name]) throw new Error(`a trail of an unknown bone "${name}"`);
  return rig.bones[name].localToWorld((POINTS[name.replace(/[LR]$/, '')] ?? V()).clone());
}

/** The trails of an actor over the whole file: { handR: [{ t, at, speed }, ...] }, speeds in m/s. */
export function trails(world, actor, names) {
  const { rig } = world.actors[actor], count = Math.round(world.file.duration * RATE);
  const paths = Object.fromEntries(names.map((name) => [name, []]));
  for (let i = 0; i <= count; i++) {
    const t = Math.min(i / RATE, world.file.duration * 0.99999);
    world.update(t);
    for (const name of names) paths[name].push({ t, at: spot(rig, name) });
  }
  for (const path of Object.values(paths)) {
    path.forEach((p, i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(count, i + 1)];
      p.speed = b.at.distanceTo(a.at) / (b.t - a.t);
    });
  }
  return paths;
}

/** A trail in numbers: its length, the top speed, and the hardest change of the speed (in g) with their times. */
export function measure(path) {
  let length = 0, fastest = path[0], hardest = { g: 0, t: 0 };
  path.forEach((p, i) => {
    if (i) length += p.at.distanceTo(path[i - 1].at);
    if (p.speed > fastest.speed) fastest = p;
    if (i < 2 || i > path.length - 3) return;
    const before = p.at.clone().sub(path[i - 2].at), after = path[i + 2].at.clone().sub(p.at);
    const g = after.sub(before).length() / (2 / RATE) ** 2 / 9.81;
    if (g > hardest.g) hardest = { g, t: p.t };
  });
  return { length, fastest: { speed: fastest.speed, t: fastest.t }, hardest };
}

/** The trails that the actors of a world ask for, as lines with a dot every 1/30 s: blue is slow, red is the fastest moment. */
export function drawTrails(world, wanted) {
  const group = new THREE.Group();
  for (const { name, item } of Object.values(world.actors)) {
    const paths = trails(world, name, wanted ?? item.trails ?? []);
    for (const path of Object.values(paths)) group.add(...[line(path), dots(path)].map((trail) => Object.assign(trail, { name: 'trail', userData: { actor: name } })));
  }
  return group;
}

const colorOf = (path) => {
  const { fastest } = measure(path);
  return ({ speed }) => new THREE.Color().setHSL(0.62 * (1 - speed / Math.max(fastest.speed, 0.01)), 0.9, 0.5);
};

function line(path) {
  const color = colorOf(path), geometry = new THREE.BufferGeometry().setFromPoints(path.map((p) => p.at));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(path.flatMap((p) => color(p).toArray()), 3));
  return new THREE.Line(geometry, new THREE.LineBasicMaterial({ vertexColors: true }));
}

function dots(path) {
  const color = colorOf(path), shown = path.filter((_, i) => i % Math.round(DOT * RATE) === 0);
  const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.015, 8, 6), new THREE.MeshBasicMaterial(), shown.length);
  shown.forEach((p, i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().setPosition(p.at));
    mesh.setColorAt(i, color(p));
  });
  return mesh;
}
