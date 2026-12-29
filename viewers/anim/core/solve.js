// IK for the whole body. A script says where a hand, a foot or the head has to be, and the solver finds the pelvis, the spine,
// the knees and the free arm: the skeleton follows the hand that is pulled, the feet stay, and the weight stays over them.
// The hands and the feet get to their places by the IK of the rig, so the search has only the few channels in between.
import * as THREE from 'three';
import { hinges, read } from './body.js';
import { poses } from './motion.js';
import { corners } from './physics.js';
import { Rig, SIZE } from './rig.js';
import { spot } from './trails.js';

const { clamp, degToRad, radToDeg } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const SIDE = { L: 1, R: -1 };

// How far a channel goes from the base pose for the same cost, in its own unit (metres or degrees). A large number is a willing joint.
const WILLING = {
  hips: { x: 0.12, y: 0.16, z: 0.12, pitch: 22, yaw: 16, roll: 9 },
  spine1: { pitch: 11, yaw: 6, roll: 6 }, spine2: { pitch: 11, yaw: 8, roll: 6 }, spine3: { pitch: 9, yaw: 9, roll: 5 },
  neck: { pitch: 14, yaw: 18, roll: 6 }, head: { pitch: 16, yaw: 20, roll: 6 },
  clavicle: { lift: 12, forward: 14 }, arm: { swing: 20, out: 16 }, elbow: { elbow: 30 }, foot: { pitch: 14 },
};
const FAR = 0.47; // an arm is at ease up to this distance from the shoulder to the wrist, its full length is 0.53
const LEG = 0.844; // the longest leg that does not lock the knee
const HOPELESS = 0.1; // a hand that misses by more pulls ever less: the body does not twist itself for what it cannot reach
const MARGIN = 0.02; // the centre of mass stays this far inside the support
const WEIGHT = { pin: 200, reach: 25, leg: 400, balance: 400, limit: 0.12, look: 3 }; // residual per metre, per degree over a limit, per unit

const rig = new Rig(), list = hinges(rig);
const joints = [...new Set(list.map((h) => h.bone))].map((bone) => list.flatMap((h, i) => (h.bone === bone ? [i] : [])));

/**
 * A pose with parts of the body in given places: solve(pose, { handR: [x, y, z], look: [x, y, z] }) → pose.
 *
 * Goals, all in the space of the actor:
 * - `handL/R`: the wrist. `footL/R`: the sole, also with `lifted: true` in `{ at, lifted }`: it carries no weight.
 * - `head`, `hips`, `spine1` … any other bone, and `com`, the centre of mass: they get as near as the body can.
 * - `look`: a point for the eyes.
 * - `balance`: the centre of mass stays over the feet that stand. true by default, false in the air.
 * What is not named stays near `pose`, and the feet stay exactly where they are in it. `start` is a pose to begin the search with.
 */
export function solve(pose, goals, { start } = {}) {
  const { look, balance = true, ...pins } = goals;
  const reached = search(withPins(pose, pins), channels(withPins(pose, pins), pins), pins, balance, start);
  // Only the neck and the head turn to a point: the body does not duck to see it better.
  return look ? search(reached, all(['neck', 'head']), { look }, false, start) : reached;
}

function search(base, free, { look, ...pins }, balance, start) {
  const rest = free.map(({ part, name }) => base[part]?.[name] ?? 0);
  const compose = (x) => {
    const next = { ...base };
    free.forEach(({ part, name, willing }, i) => { next[part] = next[part] === base[part] ? { ...base[part] } : next[part]; next[part][name] = rest[i] + x[i] * willing; });
    return next;
  };

  rig.apply(base);
  const limits = list.map((h) => [h.from, h.to]);
  // What the base pose does already is allowed.
  angles(limits).forEach((over, j) => over.forEach((by, k) => { limits[joints[j][k]][by > 0 ? 1 : 0] += by; }));
  const cost = (strict) => (x) => {
    rig.apply(compose(x));
    return [...x, ...errors(pins, look, balance ? standing(base, pins) : [], limits).map((e) => e * strict)];
  };

  const first = free.map(({ part, name, willing }, i) => (start?.[part]?.[name] === undefined ? 0 : (start[part][name] - rest[i]) / willing));
  // First a loose search, so that the body finds the way, then a strict one that puts everything in its place.
  return compose(leastSquares(cost(1), start ? first : leastSquares(cost(0.12), first)));
}

/**
 * A script whose pins move: follow(script, (t) => goals, { duration }) → (t) => pose. It is solved 10 times a second when the file loads,
 * each pose from the one before, and smooth in between. For a few key poses use `solve` and give them to `poses`.
 */
export function follow(script, goals, { duration, rate = 10 }) {
  const count = Math.ceil(duration * rate), solved = [];
  for (let i = 0; i <= count; i++) {
    const t = (duration * i) / count;
    solved.push([t, solve(script(t), goals(t), { start: solved.at(-1)?.[1] })]);
  }
  const body = poses(solved);
  // The pins themselves are exact at every moment.
  return (t) => { const { look, balance, ...pins } = goals(t); return withPins(body(t), pins); };
}

const placeOf = (goal) => (Array.isArray(goal) ? goal : goal.at);

/** The base pose with the hands and the feet on their goals, by the IK channels of the rig. */
function withPins(pose, pins) {
  const next = { ...pose };
  for (const [part, goal] of Object.entries(pins)) {
    const [x, y, z] = placeOf(goal), s = part.at(-1);
    if (part.startsWith('hand')) next['arm' + s] = { elbow: 20, ...pose['arm' + s], ik: 1, x, y, z };
    if (part.startsWith('foot')) next[part] = { ...pose[part], ik: 1, x: x - SIDE[s] * (SIZE.stance + (pose[part]?.out ?? 0)), y, z };
  }
  return next;
}

const of = (part, set) => Object.entries(set).map(([name, willing]) => ({ part, name, willing }));
const all = (parts) => parts.flatMap((part) => of(part, WILLING[part]));

/** The channels that the body may turn to reach its pins. */
function channels(base, pins) {
  const free = all(['hips', 'spine1', 'spine2', 'spine3', ...(pins.head ? ['neck', 'head'] : [])]);
  const add = (part, set) => free.push(...of(part, set));
  for (const s of 'LR') {
    if (pins['hand' + s]) { add('clavicle' + s, WILLING.clavicle); add('arm' + s, WILLING.elbow); }
    else if (!base['arm' + s]?.ik) add('arm' + s, WILLING.arm);
    if (stands(base['foot' + s], pins['foot' + s])) add('foot' + s, WILLING.foot);
  }
  return free;
}

const stands = (foot = {}, goal) => (foot.ik ?? 1) === 1 && !goal?.lifted;
const standing = (base, pins) => [...'LR'].filter((s) => stands(base['foot' + s], pins['foot' + s]));

/** What is wrong with the pose that the rig has now, in weighted numbers. */
function errors(pins, look, feet, limits) {
  const { bones } = rig, out = [], joint = (name) => bones[name].getWorldPosition(V());
  for (const [part, goal] of Object.entries(pins)) {
    if (part.startsWith('foot')) continue;
    const at = V(...placeOf(goal));
    if (part.startsWith('hand')) {
      const away = joint('arm' + part.at(-1)).distanceTo(at);
      const miss = joint(part).distanceTo(at);
      out.push(WEIGHT.reach * Math.max(0, away - FAR), (WEIGHT.pin * miss) / Math.sqrt(1 + miss / HOPELESS));
    } else out.push(...spot(rig, part).sub(at).multiplyScalar(WEIGHT.pin).toArray());
  }
  for (const s of 'LR') {
    // The distance to the place where the ankle should be, not to the ankle: the IK of the rig stops at the full length of the leg.
    const length = joint('leg' + s).distanceTo(joint('foot' + s)) + (rig.overreach['foot' + s] ?? 0);
    out.push(WEIGHT.leg * Math.max(0, length - LEG));
    out.push(WEIGHT.limit * 3 * Math.max(0, -pitchOf(s)));
  }
  if (feet.length) out.push(...outside(spot(rig, 'com'), footprint(feet)).map((v) => WEIGHT.balance * v));
  if (look) {
    const eyes = bones.head.localToWorld(V(0, 0.13, 0.11)), way = V(...look).sub(eyes).normalize();
    out.push(...V(0, 0, 1).transformDirection(bones.head.matrixWorld).sub(way).multiplyScalar(WEIGHT.look).toArray());
  }
  return [...out, ...angles(limits).flat().map((over) => WEIGHT.limit * over)];
}

/** How far each hinge is outside of its limits, in degrees, joint by joint. */
function angles(limits) {
  const now = read(rig, list).map(radToDeg);
  return joints.map((own) => {
    const over = (set) => own.map((i, k) => {
      const [from, to] = limits[i], middle = (from + to) / 2, a = set[k] - 360 * Math.round((set[k] - middle) / 360);
      return Math.max(0, a - to) + Math.min(0, a - from);
    });
    const one = own.map((i) => now[i]);
    if (own.length < 3) return over(one);
    // Two sets of angles give one rotation of a joint with three hinges: the human one counts.
    const [a, b] = [over(one), over([one[0] + 180, 180 - one[1], one[2] + 180])], sum = (set) => set.reduce((s, v) => s + Math.abs(v), 0);
    return sum(a) <= sum(b) ? a : b;
  });
}

/** How high the heel is, in degrees: a foot that stands may rise on its ball, but never on its heel. */
const pitchOf = (s) => radToDeg(Math.asin(clamp(-V(0, 0, 1).transformDirection(rig.bones['foot' + s].matrixWorld).y, -1, 1)));

/** The outline of the soles on the floor, seen from above: [[x, z], ...]. A foot on its ball carries only there. */
function footprint(feet) {
  return hull(feet.flatMap((s) => {
    const { bones } = rig, ball = bones['foot' + s].localToWorld(V(0, -SIZE.ankle, SIZE.ball));
    return rig.parts.filter((p) => p.name === 'toe' + s || p.name === 'foot' + s).flatMap((p) => corners(p)).map((p) => {
      const carries = 1 - THREE.MathUtils.smoothstep(p.y - ball.y, 0.08, 0.2); // the outline shrinks to the ball while the heel rises
      return [ball.x + (p.x - ball.x) * carries, ball.z + (p.z - ball.z) * carries];
    });
  }));
}

function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (from) => from.reduce((chain, p) => {
    while (chain.length > 1 && cross(chain.at(-2), chain.at(-1), p) <= 1e-9) chain.pop();
    return [...chain, p];
  }, []);
  return [...half(sorted).slice(0, -1), ...half(sorted.reverse()).slice(0, -1)];
}

/** How far a point is outside of an outline, or nearer to its edge than MARGIN: [x, z], zero inside. */
export function outside({ x, z }, outline) {
  let worst = -Infinity, way = [0, 0];
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length], length = Math.hypot(bx - ax, bz - az);
    const normal = [(bz - az) / length, (ax - bx) / length], over = (x - ax) * normal[0] + (z - az) * normal[1] + MARGIN;
    if (over > worst) [worst, way] = [over, normal];
  });
  return worst > 0 ? way.map((v) => v * worst) : [0, 0];
}

/** Levenberg-Marquardt with a numeric Jacobian. */
function leastSquares(cost, start) {
  const STEP = 1e-3, sum = (list) => list.reduce((s, v) => s + v * v, 0);
  let x = start, now = cost(x), damping = 0.01;
  for (let round = 0; round < 40; round++) {
    const slopes = x.map((_, i) => { const moved = cost(x.map((v, k) => (k === i ? v + STEP : v))); return moved.map((v, k) => (v - now[k]) / STEP); });
    const normal = slopes.map((a) => slopes.map((b) => a.reduce((s, v, k) => s + v * b[k], 0)));
    const downhill = slopes.map((a) => -a.reduce((s, v, k) => s + v * now[k], 0));
    let gain = 0;
    while (damping < 1e6) {
      const step = linear(normal.map((row, i) => row.map((v, k) => (i === k ? v * (1 + damping) : v))), downhill);
      const next = x.map((v, i) => v + step[i]), there = cost(next);
      gain = sum(now) - sum(there);
      if (gain > 0) { [x, now] = [next, there]; damping = Math.max(1e-5, damping / 5); break; }
      damping *= 5;
    }
    if (gain < 1e-3 * (1 + sum(now))) break;
  }
  return x;
}

/** Solves a system of linear equations by elimination. */
function linear(matrix, right) {
  const rows = matrix.map((row, i) => [...row, right[i]]), n = rows.length;
  for (let c = 0; c < n; c++) {
    const pivot = rows.slice(c).reduce((best, row, i) => (Math.abs(row[c]) > Math.abs(rows[best][c]) ? c + i : best), c);
    [rows[c], rows[pivot]] = [rows[pivot], rows[c]];
    for (let r = c + 1; r < n; r++) {
      const factor = rows[r][c] / rows[c][c];
      for (let k = c; k <= n; k++) rows[r][k] -= factor * rows[c][k];
    }
  }
  const x = Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) x[r] = (rows[r][n] - rows[r].reduce((s, v, k) => (k > r && k < n ? s + v * x[k] : s), 0)) / rows[r][r];
  return x;
}
