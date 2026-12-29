// Feet that stand still by themselves. A generated or recorded take slides a little on the floor, hovers and sinks.
// `plant` finds when each foot stands, and corrects it: one place on the floor for the whole stand, and in the air the shift
// goes over from one stand to the next one, so that no step snaps.
import * as THREE from 'three';
import { SIZE } from './rig.js';
import { World } from './world.js';

const { clamp, degToRad, radToDeg, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const BALL = V(0, -SIZE.ankle, SIZE.ball), HEEL = V(0, -SIZE.ankle, SIZE.heel);
const RATE = 60;
const NEAR = 0.06; // the sole stands when it is lower than this over the floor, metres
const SLOW = [0.35, 0.6]; // m/s: a stand begins below the first speed and ends above the second one
const SHORT = 0.1, GAP = 0.08; // s: shorter stands do not count, shorter gaps between two stands neither
const FLAT = [8, 20]; // a heel lower than the first angle comes down, one higher than the second one stays as it is
const CLEAR = 0.012; // m: how high a foot in the air passes over the floor at least
const PIVOT = 20; // a foot that turns by more turns on purpose, on its ball

/** When and where the feet of an actor stand: [{ limb, from, to, at: [x, z], yaw, slide }], `slide` in metres: how far the foot goes meanwhile. */
export function stands(actor, { duration, floor = 0 }) {
  return Object.entries(soles(actor, duration)).flatMap(([limb, frames]) => intervals(frames, floor).map(([a, b]) => {
    const own = frames.slice(a, b + 1), mean = (get) => own.reduce((s, f) => s + get(f), 0) / own.length;
    const turns = own.map((f) => radToDeg(Math.atan2(Math.sin(f.yaw - own[0].yaw), Math.cos(f.yaw - own[0].yaw))));
    return {
      limb, from: a / RATE, to: b / RATE, at: [mean((f) => f.ball.x), mean((f) => f.ball.z)],
      yaw: Math.max(...turns) - Math.min(...turns) > PIVOT ? null : Math.atan2(mean((f) => Math.sin(f.yaw)), mean((f) => Math.cos(f.yaw))),
      slide: own.slice(1).reduce((s, f, i) => s + flatDistance(f.ball, own[i].ball), 0),
    };
  }));
}

/** The same actor with feet that stand: `actors: { hero: plant({ at: [1, 0, 0], pose: take(data) }, { duration }) }`. */
export function plant(actor, { duration, floor = 0 }) {
  const found = stands(actor, { duration, floor });
  const pinned = (person) => {
    const frames = soles(person, duration);
    const contacts = Object.keys(frames).map((limb) => correction(limb, frames[limb], found.filter((s) => s.limb === limb), floor));
    return { ...person, contacts: [...(person.contacts ?? []), ...contacts] };
  };
  // Where a leg is too short for its place on the floor, the pelvis comes down.
  const sink = missing(pinned(actor), duration);
  const pose = (t) => { const own = actor.pose(t); return { ...own, hips: { ...own.hips, y: (own.hips?.y ?? 0) - sink(t) } }; };
  return pinned({ ...actor, pose });
}

/** How much the legs are too short, as a smooth function of time that is never less than it. */
function missing(actor, duration) {
  const AROUND = 9, world = new World({ duration, actors: { hero: { ...actor, collide: false } } }), count = Math.round(duration * RATE);
  const short = Array.from({ length: count + 1 }, (_, i) => {
    world.update(Math.min(duration, i / RATE));
    const { footL = 0, footR = 0 } = world.actors.hero.rig.overreach;
    return Math.max(footL, footR) * 1.1;
  });
  const near = (list, i) => list.slice(Math.max(0, i - AROUND), i + AROUND + 1);
  const most = short.map((_, i) => Math.max(...near(short, i))), smooth = most.map((_, i) => near(most, i).reduce((s, v) => s + v, 0) / near(most, i).length);
  return (t) => { const at = clamp(t * RATE, 0, count), i = Math.min(count - 1, Math.floor(at)); return smooth[i] + (smooth[i + 1] - smooth[i]) * (at - i); };
}

const flatDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** The feet of the actor in the world, frame by frame. */
function soles(actor, duration) {
  const world = new World({ duration, actors: { hero: { ...actor, collide: false } } }), { bones } = world.actors.hero.rig;
  const frames = { footL: [], footR: [] };
  for (let i = 0; i <= Math.round(duration * RATE); i++) {
    world.update(Math.min(duration, i / RATE));
    for (const [limb, list] of Object.entries(frames)) {
      const foot = bones[limb], spin = foot.getWorldQuaternion(new THREE.Quaternion()), way = V(0, 0, 1).applyQuaternion(spin);
      list.push({ ankle: foot.getWorldPosition(V()), ball: foot.localToWorld(BALL.clone()), heel: foot.localToWorld(HEEL.clone()), spin, yaw: Math.atan2(way.x, way.z), pitch: radToDeg(Math.asin(clamp(-way.y, -1, 1))) });
    }
  }
  return frames;
}

/** The first and the last frame of each stand. */
function intervals(frames, floor) {
  const speed = frames.map((f, i) => {
    const a = frames[Math.max(0, i - 1)], b = frames[Math.min(frames.length - 1, i + 1)], point = f.ball.y <= f.heel.y ? 'ball' : 'heel';
    return (flatDistance(a[point], b[point]) * RATE) / 2;
  });
  const found = [];
  let start = null;
  frames.forEach((f, i) => {
    const down = Math.min(f.ball.y, f.heel.y) - floor < NEAR && speed[i] < SLOW[start === null ? 0 : 1];
    if (down) start ??= i;
    if (start !== null && (!down || i === frames.length - 1)) { found.push([start, down ? i : i - 1]); start = null; }
  });
  const joined = found.reduce((list, next) => {
    const last = list.at(-1);
    if (last && (next[0] - last[1]) / RATE < GAP && flatDistance(frames[last[1]].ball, frames[next[0]].ball) < NEAR) last[1] = next[1];
    else list.push(next);
    return list;
  }, []);
  return joined.filter(([a, b]) => (b - a) / RATE >= SHORT);
}

/** A contact that shifts and turns the foot, over the whole take. */
function correction(limb, frames, own, floor) {
  const fixes = frames.map(() => null);
  for (const { from, to, at, yaw } of own) {
    for (let i = Math.round(from * RATE); i <= Math.round(to * RATE); i++) {
      const f = frames[i], pitch = f.pitch * smoothstep(Math.abs(f.pitch), ...FLAT);
      const heading = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw ?? f.yaw);
      const spin = heading.clone().multiply(new THREE.Quaternion().setFromAxisAngle(V(1, 0, 0), degToRad(pitch)));
      // The foot rolls over its ball or over its heel. Both have their place on the floor.
      const pivot = pitch >= 0 ? BALL : HEEL, point = V(at[0], floor, at[1]).add(V(0, 0, pivot.z - BALL.z).applyQuaternion(heading));
      const ankle = point.sub(pivot.clone().applyQuaternion(spin));
      fixes[i] = { push: ankle.sub(f.ankle), spin: spin.multiply(f.spin.clone().invert()), toe: Math.max(0, pitch), flat: 1 };
    }
  }
  const known = fixes.flatMap((f, i) => (f ? [i] : []));
  const full = fixes.map((fix, i) => {
    if (fix) return fix;
    const a = known.findLast((k) => k < i), b = known.find((k) => k > i), [p, q] = [fixes[a ?? b], fixes[b ?? a]];
    if (!p) return { push: V(), spin: new THREE.Quaternion(), toe: 0, flat: 0 };
    const w = a === undefined || b === undefined ? 0 : smoothstep((i - a) / (b - a), 0, 1), near = Math.min(i - (a ?? -1e9), (b ?? 1e9) - i) / RATE;
    const push = p.push.clone().lerp(q.push, w), spin = p.spin.clone().slerp(q.spin, w);
    // In the air the foot keeps its own motion, but it does not scrape along the floor. Next to the floor the toes stay flat.
    const turned = spin.clone().multiply(frames[i].spin), pitch = radToDeg(Math.asin(clamp(-V(0, 0, 1).applyQuaternion(turned).y, -1, 1)));
    const low = Math.min(...[BALL, HEEL].map((c) => c.clone().applyQuaternion(turned).y)) + frames[i].ankle.y + push.y - floor, clear = CLEAR * smoothstep(near, 0, 0.06);
    push.y += Math.max(0, clear - low);
    return { push, spin, toe: Math.max(0, pitch), flat: Math.max(1 - smoothstep(near, 0, 0.12), 1 - smoothstep(low, CLEAR, 0.06)) };
  });
  const between = (t) => { const at = clamp(t * RATE, 0, full.length - 1), i = Math.min(full.length - 2, Math.floor(at)); return [full[i], full[i + 1], at - i]; };
  return {
    limb,
    push: (t) => { const [a, b, w] = between(t); return a.push.clone().lerp(b.push, w).toArray(); },
    spin: (t) => { const [a, b, w] = between(t); return a.spin.clone().slerp(b.spin, w); },
    toe: (t) => { const [a, b, w] = between(t); return [a.toe + (b.toe - a.toe) * w, a.flat + (b.flat - a.flat) * w]; },
  };
}
