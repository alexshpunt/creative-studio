// Motion that follows from mass: flight, rolling, and boxes that touch.
// Flights and rolls are solved once, when a file loads. The result is a function of time, so a clip can still be scrubbed.
import * as THREE from 'three';

export const G = 9.81;
const STEP = 1 / 240;
const { degToRad: rad, radToDeg: deg, clamp } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const X = V(1), Y = V(0, 1), Z = V(0, 0, 1);
const about = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis, angle);

/** Total mass 1. Eight points per box, placed so that they have exactly the inertia of the box. */
export function massPoints(rig) {
  const total = rig.parts.reduce((sum, p) => sum + p.mass, 0);
  return rig.parts.flatMap((p) => corners(p, 1 / Math.sqrt(3)).map((at) => ({ at, mass: p.mass / total / 8 })));
}

export function corners({ mesh, half }, scale = 1) {
  const list = [];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    list.push(V(x * half.x, y * half.y, z * half.z).multiplyScalar(scale).applyMatrix4(mesh.matrixWorld));
  }
  return list;
}

export function centerOfMass(points) {
  return points.reduce((sum, { at, mass }) => sum.addScaledVector(at, mass), V());
}

function table(from, to, count, rows) {
  return (t) => {
    const f = clamp((t - from) / (to - from), 0, 1) * count;
    const i = Math.min(count - 1, Math.floor(f));
    return rows[i].map((a, k) => a + (rows[i + 1][k] - a) * (f - i));
  };
}

/**
 * The body in the air. The script gives both ends: the placements at `from` and `to` fix where the flight starts
 * and lands and how far it turns (the change of `pitch`). In between the centre of mass follows a parabola, and the
 * angular momentum stays constant: a tuck turns faster than a straight body, and swinging arms turn the body back.
 * `twist(t)` turns the body around its long axis, in degrees; it tilts the body as far as such a twist needs, up to `tilt`.
 * `pace(t)` breaks the physics for style: 0 stops the turn, 1 is the free turn. The rest of the flight turns faster to make up for it.
 * `turn` gives the turn in degrees when the pitch cannot: after a half twist the body lands with another yaw.
 *
 * shape(t) → mass points in the space of the actor; placed(t) → { position, yaw, pitch }.
 */
export function flight({ from, to, turn, twist = () => 0, tilt = 18, pace = () => 1 }, shape, placed) {
  const n = Math.ceil((to - from) / STEP), dt = (to - from) / n;
  const start = placed(from), stop = placed(to);
  const total = rad(turn ?? stop.pitch - start.pitch);
  const samples = Array.from({ length: n + 1 }, (_, i) => {
    const t = from + i * dt;
    const points = shape(t), com = centerOfMass(points);
    points.forEach((p) => p.at.sub(com));
    const spin = rad(twist(Math.min(to, t + 0.03)) - twist(Math.max(from, t - 0.03))) / 0.06;
    return { points, com, twist: rad(twist(t)), spin, long: points.reduce((s, { at, mass }) => s + mass * (at.x ** 2 + at.z ** 2), 0) };
  });

  let momentum = 0, rows, needed = 0, fastest = 0;
  for (let pass = 0; pass < 4; pass++) {
    needed = 0;
    const frames = samples.map((s) => {
      const need = momentum ? Math.asin(clamp((s.long * s.spin) / momentum, -1, 1)) : 0;
      needed = Math.max(needed, Math.abs(deg(need)));
      const lean = -clamp(need, -rad(tilt), rad(tilt));
      const q = about(Z, lean).multiply(about(Y, s.twist));
      return { lean, points: s.points.map(({ at, mass }) => ({ at: at.clone().applyQuaternion(q), mass })) };
    });
    const inertia = frames.map((f) => f.points.reduce((s, { at, mass }) => s + mass * (at.y ** 2 + at.z ** 2), 0));
    // The momentum of the limbs moving inside the body.
    const inner = frames.slice(1).map((f, i) => f.points.reduce((s, { at, mass }, k) => {
      const a = frames[i].points[k].at;
      return s + (mass * (a.y * at.z - a.z * at.y)) / dt;
    }, 0));
    const mean = inner.map((_, i) => (inertia[i] + inertia[i + 1]) / 2);
    const free = mean.map((m, i) => (pace(from + (i + 0.5) * dt) * dt) / m);
    momentum = (total + inner.reduce((s, h, i) => s + h * free[i], 0)) / free.reduce((s, x) => s + x, 0);
    let angle = 0;
    fastest = 0;
    rows = [[0, frames[0].lean]];
    inner.forEach((h, i) => {
      const rate = ((momentum - h) * free[i]) / dt;
      fastest = Math.max(fastest, Math.abs(rate));
      angle += rate * dt;
      rows.push([angle, frames[i + 1].lean]);
    });
  }

  const T = to - from;
  const heading = about(Y, rad(start.yaw));
  const base = rad(start.pitch);
  const orient = (angle, lean, turn) => heading.clone().multiply(about(X, base + angle)).multiply(about(Z, lean)).multiply(about(Y, turn));
  const a = samples[0].com.clone().applyQuaternion(orient(0, 0, 0)).add(start.position);
  const b = samples[n].com.clone().applyQuaternion(about(Y, rad(stop.yaw)).multiply(about(X, rad(stop.pitch)))).add(stop.position);
  const velocity = b.clone().sub(a).divideScalar(T);
  velocity.y += (G * T) / 2;
  const at = table(from, to, n, rows);
  return {
    place(t, com) {
      const [angle, lean] = at(t), s = t - from;
      const quaternion = orient(angle, lean, rad(twist(t)));
      const position = a.clone().addScaledVector(velocity, s);
      position.y -= (G * s * s) / 2;
      return { quaternion, position: position.sub(com.clone().applyQuaternion(quaternion)) };
    },
    angle: (t) => deg(at(t)[0]),
    info: {
      kind: 'flight', from, to, velocity, landing: velocity.clone().setY(velocity.y - G * T),
      rise: velocity.y > 0 ? velocity.y ** 2 / (2 * G) : 0, turns: total / (2 * Math.PI), fastest: fastest / (2 * Math.PI), tiltNeeded: needed,
    },
  };
}

/**
 * The body rolling over the ground. The script gives the turn (`pitch` over time) and both ends. The body rests on its
 * lowest point and travels as far as it rolls, without slipping. The rest of the way to the scripted end is a
 * slide where the body would stall, and is reported. Arms do not carry: give the hands contacts.
 * A roll can begin above the ground, on the hands: over `ease` the body comes down and its own speed `carry` [x, z]
 * turns into the speed of the roll.
 */
export function roll({ from, to, ease = 0.08, carry }, hull, placed) {
  const [into, out] = [ease].flat().length > 1 ? ease : [ease, ease];
  const n = Math.ceil((to - from) / STEP), dt = (to - from) / n;
  const frames = Array.from({ length: n + 1 }, (_, i) => {
    const p = placed(from + i * dt);
    const points = hull(from + i * dt).map((c) => c.applyQuaternion(p.quaternion));
    return { p, points, low: Math.min(...points.map((c) => c.y)) };
  });
  const rows = [[0, 0, 0]], speeds = [];
  let x = 0, z = 0;
  for (let i = 0; i < n; i++) {
    const { points, low } = frames[i];
    let sum = 0, dx = 0, dz = 0;
    points.forEach((c, k) => {
      const w = Math.exp((low - c.y) / 0.008), next = frames[i + 1].points[k];
      sum += w; dx += w * (next.x - c.x); dz += w * (next.z - c.z);
    });
    dx /= sum; dz /= sum;
    if (carry) {
      const k = THREE.MathUtils.smoothstep((i * dt) / into, 0, 1), size = points.length;
      const shift = (axis) => points.reduce((s, c, j) => s + frames[i + 1].points[j][axis] - c[axis], 0) / size;
      dx = dx * k + (shift('x') - carry[0] * dt) * (1 - k);
      dz = dz * k + (shift('z') - carry[1] * dt) * (1 - k);
    }
    x -= dx; z -= dz;
    const mean = (axis) => points.reduce((s, c, j) => s + frames[i + 1].points[j][axis] - c[axis], 0) / points.length;
    speeds.push([mean('x') - dx, mean('z') - dz]);
    rows.push([x, 0, z]);
  }
  const start = frames[0].p.position, stop = frames[n].p.position;
  const missing = [stop.x - start.x - x, stop.z - start.z - z];
  // The body slides where it would stall: the way that is missing fills up the slow moments to one even speed.
  const far = Math.hypot(...missing) || 1, along = speeds.map(([a, b]) => (a * missing[0] + b * missing[1]) / far);
  let [low, high] = [Math.min(...along), Math.max(...along) + far];
  for (let i = 0; i < 40; i++) {
    const level = (low + high) / 2;
    if (along.reduce((s, v) => s + Math.max(0, level - v), 0) > far) high = level; else low = level;
  }
  const slid = [0];
  for (const v of along) slid.push(slid.at(-1) + Math.max(0, high - v) / far);
  rows.forEach((row, i) => {
    const u = slid[i] / (slid[n] || 1);
    row[0] += start.x + missing[0] * u;
    row[2] += start.z + missing[1] * u;
    const s = i * dt, left = (n - i) * dt;
    const above = ({ p, low }, w) => (p.position.y + low) * Math.max(0, w) ** 2;
    row[1] = above(frames[0], 1 - s / into) + above(frames[n], 1 - left / out) - frames[i].low;
  });
  const at = table(from, to, n, rows);
  return {
    place: (t) => ({ position: V(...at(t)), quaternion: placed(t).quaternion }),
    info: { kind: 'roll', from, to, travel: Math.hypot(x, z), slip: Math.hypot(...missing) },
  };
}

/** A box for `overlap`: the centre, the three axes and the half sizes. */
export function boxOf({ mesh, half }, center = V()) {
  const e = mesh.matrixWorld.elements;
  return {
    center: center.clone().applyMatrix4(mesh.matrixWorld), half: [half.x, half.y, half.z], radius: half.length(),
    axes: [V(e[0], e[1], e[2]), V(e[4], e[5], e[6]), V(e[8], e[9], e[10])],
  };
}

/** Separating axes: how deep box `a` is in box `b`, and the shortest way out for `a`. Null when they are apart. */
export function overlap(a, b) {
  const d = a.center.clone().sub(b.center);
  if (d.length() > a.radius + b.radius) return null;
  let best = null;
  const spread = (box, axis) => box.half.reduce((s, h, i) => s + h * Math.abs(box.axes[i].dot(axis)), 0);
  const test = (axis) => {
    const length = axis.length();
    if (length < 1e-4) return true;
    axis.divideScalar(length);
    const gap = d.dot(axis);
    const depth = spread(a, axis) + spread(b, axis) - Math.abs(gap);
    if (depth <= 0) return false;
    if (!best || depth < best.depth - 1e-5) best = { depth, normal: axis.multiplyScalar(gap < 0 ? -1 : 1) };
    return true;
  };
  for (const axis of [...b.axes, ...a.axes]) if (!test(axis.clone())) return null;
  for (const p of a.axes) for (const q of b.axes) if (!test(p.clone().cross(q))) return null;
  return best;
}
