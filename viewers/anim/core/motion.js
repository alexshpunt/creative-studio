// Helpers for animation scripts. A script may ignore them all and compute its pose with plain math.

const EASE = {
  linear: (u) => u,
  hold: () => 0,
  in: (u) => u * u, // constant acceleration
  out: (u) => 1 - (1 - u) * (1 - u), // constant deceleration
  inout: (u) => u * u * (3 - 2 * u),
};

/**
 * One channel over time: keys([[time, value, ease?], ...], { loop }) → (t) => value.
 * `ease` shapes the segment that starts at its key. Without it the curve is smooth, passes through
 * every key and never overshoots one. `loop` is the period in seconds. The curve has the times of its keys in `times`,
 * for a track of the layer tree: { name: 'Wave', part: 'armR', keys: curve.times }.
 */
export function keys(list, { loop } = {}) {
  const k = [...list].sort((a, b) => a[0] - b[0]), times = k.map(([time]) => time);
  if (k.length === 1) return Object.assign(() => k[0][1], { times });
  const n = k.length;
  const at = (i) => {
    if (!loop) return k[Math.min(n - 1, Math.max(0, i))];
    const turns = Math.floor(i / n);
    const key = k[i - turns * n];
    return [key[0] + turns * loop, key[1], key[2]];
  };
  const slope = (i) => {
    const [t0, v0] = at(i - 1), [t1, v1] = at(i), [t2, v2] = at(i + 1);
    if (t1 === t0 || t2 === t1) return 0;
    const before = (v1 - v0) / (t1 - t0), after = (v2 - v1) / (t2 - t1);
    if (before * after <= 0) return 0;
    const limit = 3 * Math.min(Math.abs(before), Math.abs(after));
    const mean = (v2 - v0) / (t2 - t0);
    return Math.sign(mean) * Math.min(Math.abs(mean), limit);
  };
  const curve = (time) => {
    let t = time;
    if (loop) t = k[0][0] + ((((time - k[0][0]) % loop) + loop) % loop);
    else if (t <= k[0][0]) return k[0][1];
    else if (t >= k[n - 1][0]) return k[n - 1][1];
    let i = 0;
    while (i < n - 1 && at(i + 1)[0] <= t) i++;
    const [t0, v0, ease] = at(i), [t1, v1] = at(i + 1);
    const h = t1 - t0;
    if (h <= 0) return v1;
    const u = (t - t0) / h;
    if (ease) return v0 + (v1 - v0) * EASE[ease](u);
    const u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * slope(i)
      + (3 * u2 - 2 * u3) * v1 + (u3 - u2) * h * slope(i + 1);
  };
  return Object.assign(curve, { times });
}

// The motions of a set of channels for the layer tree. Channels of a part that share their keys are one motion, and with a name all
// channels of a part are. A channel that keeps its value is none.
function tracksOf(channels, { loop, lag, name }) {
  const tracks = new Map();
  for (const [part, set] of Object.entries(channels)) for (const [channel, list] of Object.entries(set)) {
    if (list.every(([, value]) => value === list[0][1])) continue;
    const times = list.map(([time]) => time + (lag[part] ?? 0)), key = name ? part : `${part} ${times}`;
    if (!tracks.has(key)) tracks.set(key, { part, name, channels: [], keys: [], loop });
    const track = tracks.get(key);
    track.channels.push(channel);
    track.keys = [...new Set([...track.keys, ...times])].sort((a, b) => a - b);
  }
  return [...tracks.values()];
}

/**
 * Pose to pose: poses([[time, pose, ease?], ...], { loop, lag }) → (t) => pose.
 * A key pose lists only the channels it cares about; the other channels pass through it.
 * `lag` delays whole parts for overlap: { head: 0.05, handL: 0.08 } in seconds.
 * The layer tree shows its keys, under `name` if it has one. A pose that calls it passes them on: `tracks: [...wave.tracks]`.
 */
export function poses(list, { loop, lag = {}, name } = {}) {
  const channels = {};
  for (const [time, pose, ease] of list) {
    for (const [part, values] of Object.entries(pose)) {
      for (const [name, value] of Object.entries(values)) {
        ((channels[part] ??= {})[name] ??= []).push([time, value, ease]);
      }
    }
  }
  const curves = Object.entries(channels).map(([part, names]) =>
    [part, Object.entries(names).map(([name, list]) => [name, keys(list, { loop })])]);
  const pose = (t) => Object.fromEntries(curves.map(([part, names]) =>
    [part, Object.fromEntries(names.map(([name, curve]) => [name, curve(t - (lag[part] ?? 0))]))]));
  return Object.assign(pose, { tracks: tracksOf(channels, { loop, lag, name }) });
}

/** The way of an actor or a prop for `move`: moves([[time, { x, yaw }, ease?], ...], { loop, name }) → (t) => offsets. */
export function moves(list, options) {
  const curve = poses(list.map(([time, move, ease]) => [time, { move }, ease]), options);
  return Object.assign((t) => curve(t).move, { tracks: curve.tracks.map((track) => ({ ...track, part: undefined })) });
}

/**
 * Every part of the body on its own keys: parts({ armL: [[time, { swing, bend }, ease?], ...], ... }, { loop, lag }) → (t) => pose.
 * The scripts that tools/script.mjs makes from takes use it.
 */
export function parts(tracks, options) {
  return poses(Object.entries(tracks).flatMap(([part, list]) => list.map(([time, values, ease]) => [time, { [part]: values }, ease])), options);
}

/** A generated or recorded motion from `takes/` as a script: take(data, { from }) → (t) => pose. */
export function take({ fps, channels }, { from = 0 } = {}) {
  const read = (list, t) => {
    if (!Array.isArray(list)) return list;
    const at = Math.min(list.length - 1, Math.max(0, (t + from) * fps)), i = Math.min(list.length - 2, Math.floor(at));
    return list[i] + (list[i + 1] - list[i]) * (at - i);
  };
  return (t) => Object.fromEntries(Object.entries(channels).map(([part, set]) =>
    [part, Object.fromEntries(Object.entries(set).map(([name, list]) => [name, read(list, t)]))]));
}

/**
 * Takes side by side as the actors of a scene, exactly as the model gave them: no collisions, no contacts.
 * With `along: 'z'` they stand in line for a camera from the side, the first one on the left.
 */
export function row(takes, { gap = 1.6, along = 'x' } = {}) {
  return Object.fromEntries(takes.map((data, i) => {
    const way = (i - (takes.length - 1) / 2) * gap;
    return ['take' + (i + 1), { at: along === 'x' ? [way, 0, 0] : [0, 0, -way], collide: false, pose: take(data) }];
  }));
}

/** Swaps left and right. */
export function mirror(pose) {
  const flipped = {};
  for (const [part, values] of Object.entries(pose)) {
    const name = part.replace(/[LR]$/, (s) => (s === 'L' ? 'R' : 'L'));
    flipped[name] = Object.fromEntries(Object.entries(values).map(([key, value]) =>
      [key, ['x', 'yaw', 'roll'].includes(key) ? -value : value]));
  }
  return flipped;
}

/** Sums poses channel by channel, to layer breathing or a gesture over a base. */
export function add(...list) {
  const sum = {};
  for (const pose of list) {
    for (const [part, values] of Object.entries(pose)) {
      const target = (sum[part] ??= {});
      for (const [key, value] of Object.entries(values)) target[key] = (target[key] ?? 0) + value;
    }
  }
  return sum;
}

/** Goes from pose `a` to pose `b` as `w` goes from 0 to 1. */
export function blend(a, b, w) {
  if (w <= 0) return a;
  if (w >= 1) return b;
  const rest = (part, key) => (key === 'ik' && part.startsWith('foot') ? 1 : 0);
  const mixed = {};
  for (const part of new Set([...Object.keys(a), ...Object.keys(b)])) {
    mixed[part] = {};
    for (const key of new Set([...Object.keys(a[part] ?? {}), ...Object.keys(b[part] ?? {})])) {
      const from = a[part]?.[key] ?? rest(part, key), to = b[part]?.[key] ?? rest(part, key);
      mixed[part][key] = from + (to - from) * w;
    }
  }
  return mixed;
}

/** 0 before `from`, 1 after `to`, smooth in between. */
export const ramp = (t, from, to) => EASE.inout(Math.min(1, Math.max(0, (t - from) / (to - from))));

/** Footprints of an actor who stands at x, z with this yaw: { L: [x, z, yaw], R: [x, z, yaw] }. */
export function stance(x, z, yaw, { out = 0.02, turn = 8 } = {}) {
  const a = (yaw * Math.PI) / 180;
  const print = (side) => [x + side * (0.095 + out) * Math.cos(a), z - side * (0.095 + out) * Math.sin(a), yaw + side * turn];
  return { L: print(1), R: print(-1) };
}

/**
 * Steps in the world, as contacts for both feet between `from` and `to`. `start` is a stance; each step is
 * [foot, start time, end time, [x, z, yaw], height?]. A foot stands still between its steps.
 */
export function footsteps({ from, to, ease = 0, y = 0, start, steps }) {
  return ['L', 'R'].map((s) => {
    const own = steps.filter(([foot]) => foot === s);
    const now = (t) => {
      let print = start[s];
      for (const [, t0, t1, next, height = 0.07] of own) {
        if (t >= t1) print = next;
        else if (t > t0) {
          const u = (t - t0) / (t1 - t0), w = EASE.inout(u);
          return { print: print.map((a, i) => a + (next[i] - a) * w), lift: height * 4 * u * (1 - u), pitch: 24 * Math.sin(Math.PI * Math.min(1, u * 1.5)) * (1 - u) };
        } else break;
      }
      return { print, lift: 0, pitch: 0 };
    };
    return {
      limb: 'foot' + s, from, to, ease,
      at: (t) => { const { print, lift } = now(t); return [print[0], y + lift, print[1]]; },
      yaw: (t) => now(t).print[2], pitch: (t) => now(t).pitch, lift: (t) => now(t).lift,
    };
  });
}

/** The toes of a gait: flat on the floor while the heel rises, then they unroll in the air after the push-off at phase `lift`. */
export const toes = (phase, lift, pitch) => Math.max(0, pitch) * (1 - ramp(phase - Math.floor(phase), lift - 0.02, lift + 0.16));

/** The pose of a script at its own time `t`: a clip (looped if it loops), a function of time or a fixed pose. */
export function play(script, t) {
  if (typeof script === 'function') return script(t);
  if (!script.pose) return script;
  return script.pose(script.loop ? ((t % script.duration) + script.duration) % script.duration : Math.min(script.duration, Math.max(0, t)));
}

/**
 * Scripts one after another, with a crossfade: sequence([[time, script, fade?, start?], ...]) → (t) => pose.
 * A script takes over from `time` to `time + fade`; the one before runs on underneath. A clip starts at its own time
 * `start` (0). A function gets the time of the sequence, so that several can share one clock.
 */
export function sequence(list) {
  return (t) => {
    let pose = play(list[0][1], typeof list[0][1] === 'function' ? t : t - list[0][0] + (list[0][3] ?? 0));
    for (const [time, script, fade = 0, start = 0] of list.slice(1)) {
      if (t < time) break;
      const next = play(script, typeof script === 'function' ? t : t - time + start);
      pose = fade ? blend(pose, next, ramp(t, time, time + fade)) : next;
    }
    return pose;
  };
}

/**
 * One gait out of several cycles, by speed: gait({ clips: [walk, run, sprint], speed: (t) => m/s, from, to, phase }).
 * Every clip has a `speed`, the left foot lands at its phase 0 and the right one at 0.5. All of them run on one phase.
 * `phase(t)` is that phase, `way(t)` the way since `from` for `move`, `pose(t)` the mix.
 * The mix of a foot changes only in the air, and the phase follows the foot on the floor: it does not slide.
 */
export function gait({ clips, speed, from = 0, to, phase = 0 }) {
  const RATE = 400, stride = clips.map((c) => c.speed * c.duration), last = clips.length - 1;
  const mix = (v) => {
    let i = 0;
    while (i < last - 1 && v > clips[i + 1].speed) i++;
    return last ? i + Math.min(1, Math.max(0, (v - clips[i].speed) / (clips[i + 1].speed - clips[i].speed))) : 0;
  };
  const between = (m, get) => {
    const i = Math.min(Math.floor(m), Math.max(0, last - 1));
    return m === i ? get(i) : [get(i), get(i + 1), m - i];
  };
  const length = (m) => { const s = between(m, (i) => stride[i]); return Array.isArray(s) ? s[0] + (s[1] - s[0]) * s[2] : s; };
  // The landings, one per half of the phase, with the mix that the foot keeps until it leaves the floor.
  const steps = new Map(), first = Math.floor(phase * 2);
  steps.set(first, mix(speed(from)));
  const table = [[0, phase]];
  for (let i = 0, way = 0, p = phase; i < Math.ceil((to - from) * RATE) || steps.size < 4; i++) {
    const v = speed(Math.min(to, from + (i + 0.5) / RATE)), half = Math.floor(p * 2);
    if (!steps.has(half)) steps.set(half, mix(v));
    way += v / RATE;
    p += v / RATE / length(steps.get(half));
    table.push([way, p]);
  }
  const look = (t, c) => {
    const f = Math.min(table.length - 1.001, Math.max(0, (t - from) * RATE)), i = Math.floor(f);
    return table[i][c] + (table[i + 1][c] - table[i][c]) * (f - i);
  };
  const landing = (half) => steps.get(half) ?? (half < first ? steps.get(first) : [...steps.values()].at(-1));
  const at = (p, m) => {
    const shown = between(m, (i) => play(clips[i], (p - Math.floor(p)) * clips[i].duration));
    return Array.isArray(shown) ? blend(...shown) : shown;
  };
  return {
    way: (t) => look(t, 0),
    phase: (t) => look(t, 1),
    pose(t) {
      const p = look(t, 1), pose = { ...at(p, mix(speed(t))) };
      for (const [foot, shift] of [['footL', 0], ['footR', 0.5]]) {
        const turn = Math.floor(p - shift), u = p - shift - turn, half = 2 * turn + 2 * shift;
        const a = landing(half), b = landing(half + 2);
        pose[foot] = at(p, a + (b - a) * ramp(u, 0.6, 0.98))[foot];
      }
      return pose;
    },
  };
}

/** cos over a cycle: 1 at `peak`, both in cycles (0..1). */
export const wave = (phase, peak = 0) => Math.cos((phase - peak) * Math.PI * 2);
