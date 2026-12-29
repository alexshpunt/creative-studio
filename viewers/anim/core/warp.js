// A jump that reaches another place. The script says how he jumps, `warp` changes where he comes down: farther, higher or lower.
// In the air the change is an even speed on top of the flight, so the body still falls with the same gravity.
import * as THREE from 'three';
import { Rig } from './rig.js';

const LEAN = 0.1; // m: how far the body may lean out over the feet at the take-off, and hang behind them at the landing
const smooth = (u) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };
const LEG = 0.85, SOFT = 0.8; // m: the longest way from the hip joint to the ankle, and where a leg in the air begins to resist
/** How much too long a leg is: it gets to its full length ever slower and never locks. */
const excess = (d) => (d < SOFT ? 0 : d - LEG + (LEG - SOFT) * Math.exp((SOFT - d) / (LEG - SOFT)));
/** From a to b over the time T, with the speeds va and vb at the ends. */
const hermite = (a, va, b, vb, T, t) => {
  const u = t / T, h = u * u * (3 - 2 * u);
  return a * (1 - h) + b * h + T * (va * u * (1 - u) ** 2 - vb * u * u * (1 - u));
};

/**
 * warp(script, { from, off, land, to, at: [x, y, z] }) → (t) => pose. The push starts at `from`, the feet leave the floor at `off`
 * and are back at `land`, the body has settled at `to`. `at` is the place of the middle between the soles at the landing;
 * `by: [x, y, z]` instead of it is a shift of the landing of the script. Everything is in the space of the actor, like the pose.
 * After the landing he stays there: the shift goes on to the end of the script.
 */
export function warp(script, { from, off, land, to, at, by }) {
  if (!(from < off && off < land && land < to)) throw new Error('warp: from < off < land < to');
  const middle = ({ footL: l = {}, footR: r = {} }) => [((l.out ?? 0) - (r.out ?? 0) + (l.x ?? 0) + (r.x ?? 0)) / 2, ((l.y ?? 0) + (r.y ?? 0)) / 2, ((l.z ?? 0) + (r.z ?? 0)) / 2];
  const there = by ?? middle(script(land)).map((v, i) => at[i] - v);
  const push = off - from, air = land - off, settle = to - land;

  // Per axis: the speed in the air, the lean at the take-off and what is left at the landing.
  const far = Math.hypot(there[0], there[2]), even = far / (air + (push + settle) / 2);
  const lean = Math.min(LEAN, (even * push) / 2), rest = Math.min(LEAN, (even * settle) / 2);
  const flat = (way) => (far ? { speed: ((far - lean - rest) / air) * (way / far), lean: lean * (way / far), rest: rest * (way / far), way } : { speed: 0, lean: 0, rest: 0, way: 0 });
  // Up and down he does not lean: he sinks a little deeper before the push, and the legs have their length at the take-off and at the landing.
  const axes = [flat(there[0]), { speed: there[1] / air, lean: 0, rest: 0, way: there[1] }, flat(there[2])];

  const body = (t) => axes.map(({ speed, lean: a, rest: b, way }) => {
    if (t <= from) return 0;
    if (t < off) return hermite(0, 0, a, speed, push, t - from);
    if (t < land) return a + speed * (t - off);
    return t < to ? hermite(way - b, speed, way, 0, settle, t - land) : way;
  });
  const feet = (t) => {
    const u = (t - off) / air, w = smooth(u);
    // Onto a box the feet come up early, down from one they sink late: they pass over the edge.
    return [there[0] * w, there[1] * (there[1] > 0 ? smooth(u / 0.7) : u <= 0 ? 0 : u < 1 ? hermite(0, 0, 1, 1, 1, u) : 1), there[2] * w];
  };
  const shift = (part, by) => ({ ...part, x: (part.x ?? 0) + by[0], y: (part.y ?? 0) + by[1], z: (part.z ?? 0) + by[2] });

  const rig = new Rig();
  /** The way from the ankle to the hip joint, longer than the leg when the foot is out of reach. */
  const legs = (pose) => {
    rig.apply(pose);
    return ['L', 'R'].map((s) => {
      const ankle = rig.bones['foot' + s].getWorldPosition(new THREE.Vector3()), way = rig.bones['leg' + s].getWorldPosition(new THREE.Vector3()).sub(ankle);
      return way.setLength(way.length() + (rig.overreach['foot' + s] ?? 0));
    });
  };

  return (t) => {
    const plain = script(t), pose = { ...plain }, own = body(t), sole = feet(t);
    pose.hips = shift(pose.hips ?? {}, own);
    for (const limb of ['footL', 'footR']) {
      const foot = pose[limb] ?? {};
      // Without a channel of their own the toes lie flat near the floor. The floor of the script counts, not the new height.
      const toe = foot.toe ?? (1 - smooth((foot.y ?? 0) / 0.08)) * Math.min(75, Math.max(0, foot.pitch ?? 0));
      pose[limb] = { ...shift(foot, sole), toe };
    }
    for (const limb of ['armL', 'armR']) if (pose[limb]?.ik) pose[limb] = shift(pose[limb], own);
    if (t > off && t < land) {
      // A foot in the air that is too far away follows the body.
      const before = legs(plain);
      legs(pose).forEach((way, i) => {
        const long = excess(way.length()) - excess(before[i].length()), limb = i ? 'footR' : 'footL';
        if (long > 0) pose[limb] = shift(pose[limb], way.setLength(long).toArray());
      });
    }
    return pose;
  };
}
