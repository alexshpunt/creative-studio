// Turns a take into a script that can be edited: node tools/script.mjs TAKE NAME [--from S] [--to S] [--detail 1]
// The feet become steps on the floor, and every part of the body keeps only the keys that the motion needs.
// --detail 2 keeps twice as close to the take, 0.5 gives fewer keys.
// --fk keeps the legs as angles, for a body that flies or falls. A take from simulations/ gets its scene back.
import { access, writeFile } from 'node:fs/promises';
import { dirname, relative } from 'node:path';
import { parseArgs } from 'node:util';
import * as THREE from 'three';
import { keys, parts, take } from '../core/motion.js';
import { Rig, SIZE } from '../core/rig.js';
import { clips } from './clips.mjs';
import { project } from './project.mjs';

const { values: o, positionals: [source, name] } = parseArgs({ allowPositionals: true, options: {
  from: { type: 'string', default: '0' }, to: { type: 'string' }, detail: { type: 'string', default: '1' }, force: { type: 'boolean' }, fk: { type: 'boolean' },
} });
const place = await clips.find(name), file = `animations/${place ?? `${name}.js`}`; // a new clip starts outside the folders
if (!o.force && place) throw new Error(`${file} exists. --force writes over it, with all edits.`);
const { default: data } = await import(`${project}/takes/${source}.js`);
const { fps } = data;
const from = Math.round(+o.from * fps), to = Math.min(data.channels.hips.x.length - 1, o.to ? Math.round(+o.to * fps) : Infinity);
const count = to - from + 1;
const raw = take(data, { from: from / fps });
const deg = THREE.MathUtils.radToDeg, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const range = (n) => Array.from({ length: n }, (_, i) => i);
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

// How far the script may leave the take: degrees, and metres for positions.
const TOLERANCE = { hips: 2.5, spine: 3, head: 4, clavicle: 5, arm: 6, leg: 4, hand: 10, foot: 6 };
const METRES = { hips: 0.012, foot: 0.02 };
const CLEAR = 0.025; // a foot in the air does not scrape the floor, metres

const rig = new Rig(), probe = new Rig();
const tracks = {};
const put = (part, channel, f, value) => { ((tracks[part] ??= {})[channel] ??= [])[f] = value; };

// The angles of the trunk and the arms stay as they are. The feet are read from the world, as `foot` with IK wants them.
for (const f of range(count)) {
  const pose = raw(f / fps);
  rig.apply(pose);
  for (const [part, values] of Object.entries(pose)) {
    if (o.fk || !/^(leg|foot)/.test(part)) for (const [channel, value] of Object.entries(values)) if (channel !== 'ik') put(part, channel, f, value);
  }
  if (!o.fk) for (const [s, side] of [['L', 1], ['R', -1]]) {
    const part = 'foot' + s, bone = rig.bones[part];
    const e = new THREE.Euler().setFromQuaternion(bone.getWorldQuaternion(new THREE.Quaternion()), 'YXZ');
    const pivot = V(0, -SIZE.ankle, e.x > 0 ? SIZE.ball : SIZE.heel);
    const point = bone.localToWorld(pivot.clone()).sub(pivot.clone().applyAxisAngle(V(0, 1, 0), e.y));
    const foot = { x: point.x - side * SIZE.stance, y: point.y - SIZE.ankle, z: point.z, turn: side * deg(e.y), pitch: deg(e.x), roll: deg(e.z) }; // the toes bend by themselves near the floor
    // `knee`: try the angles and keep the one that puts the knee next to that of the take.
    const knee = rig.bones['shin' + s].getWorldPosition(V());
    const miss = (angle) => { probe.apply({ hips: pose.hips, [part]: { ...foot, knee: angle } }); return probe.bones['shin' + s].getWorldPosition(V()).distanceTo(knee); };
    const last = tracks[part]?.knee?.[f - 1] ?? 0;
    const cost = (angle) => miss(angle) + 0.0004 * Math.abs(angle - last); // a straight leg has no direction of the knee
    let best = last;
    for (const step of [15, 4, 1]) for (const i of range(9)) { const angle = best + (i - 4) * step; if (Math.abs(angle) < 100 && cost(angle) < cost(best)) best = angle; }
    for (const [channel, value] of Object.entries({ ...foot, knee: best })) put(part, channel, f, value);
  }
}

// The model shakes a little: a soft filter, about 0.1 s wide.
const soft = (list) => list.map((_, f) => {
  let sum = 0, all = 0;
  for (const d of [-2, -1, 0, 1, 2]) if (list[f + d] !== undefined) { const w = [0.4, 0.25, 0.05][Math.abs(d)]; sum += w * list[f + d]; all += w; }
  return sum / all;
});
if (!o.fk) for (const set of Object.values(tracks)) for (const channel of Object.keys(set)) set[channel] = soft(set[channel]);

// A foot that is low and slow stands: one place and one direction from the first frame to the last one.
const stands = {};
for (const part of o.fk ? [] : ['footL', 'footR']) {
  const { x, y, z, turn, roll } = tracks[part];
  const still = range(count).map((f) => {
    const a = Math.max(0, f - 1), b = Math.min(count - 1, f + 1);
    return y[f] < 0.045 && Math.hypot(x[b] - x[a], y[b] - y[a], z[b] - z[a]) * fps / (b - a) < 0.35;
  });
  stands[part] = [];
  for (let f = 0; f < count; f++) {
    if (!still[f]) continue;
    let end = f;
    while (end + 1 < count && (still[end + 1] || still[end + 2])) end++;
    if (end - f >= 2) {
      stands[part].push([f, end]);
    }
    f = end;
  }
  const moving = { x, y, z, turn, roll };
  const place = stands[part].map(([a, b]) => ({ x: median(x.slice(a, b + 1)), y: 0, z: median(z.slice(a, b + 1)), turn: median(turn.slice(a, b + 1)), roll: 0 }));
  // In the air the foot starts from the old place and comes down on the new one: the difference fades over 0.15 s.
  const was = Object.fromEntries(Object.entries(moving).map(([channel, list]) => [channel, [...list]]));
  for (let i = 0; i <= place.length; i++) {
    const a = i ? stands[part][i - 1][1] : -1, b = i < place.length ? stands[part][i][0] : count;
    const length = Math.min(0.15 * fps, Math.max(1, (b - a) / 2));
    for (let f = a + 1; f < b; f++) {
      for (const [channel, list] of Object.entries(moving)) {
        if (i) list[f] += (place[i - 1][channel] - was[channel][a]) * (1 - THREE.MathUtils.smoothstep((f - a) / length, 0, 1));
        if (i < place.length) list[f] += (place[i][channel] - was[channel][b]) * (1 - THREE.MathUtils.smoothstep((b - f) / length, 0, 1));
      }
      if (i && i < place.length) y[f] = Math.max(y[f], CLEAR * Math.min(1, 0.35 + Math.min(f - a, b - f) / 6));
    }
  }
  stands[part].forEach(([a, b], i) => { for (const [channel, list] of Object.entries(moving)) list.fill(place[i][channel], a, b + 1); });
}

// A step that is a little too long for the leg takes the hips down.
for (let pass = 0; pass < (o.fk ? 0 : 4); pass++) {
  const low = range(count).map((f) => {
    probe.apply(Object.fromEntries(['hips', 'footL', 'footR'].map((part) => [part, Object.fromEntries(Object.entries(tracks[part]).map(([channel, list]) => [channel, list[f]]))])));
    const by = Math.max(0, ...Object.values(probe.overreach));
    return by ? by + 0.004 : 0;
  });
  const wide = low.map((_, f) => Math.max(...low.slice(Math.max(0, f - 2), f + 3)));
  soft(wide).forEach((by, f) => { tracks.hips.y[f] -= by; });
}

// The fewest keys from which `keys` draws all channels of a group within the tolerance.
const GROUPS = [['hips'], ['spine1', 'spine2', 'spine3'], ['neck', 'head'], ['clavicleL', 'armL'], ['handL'], ['clavicleR', 'armR'], ['handR'], ...(o.fk ? [['legL', 'footL'], ['legR', 'footR']] : [['footL'], ['footR']])];
const metres = (channel) => 'xyz'.includes(channel);
const limit = (part, channel) => {
  const kind = part.replace(/[LR0-9]+$/, '').replace('neck', 'head');
  return (channel === 'y' ? 0.006 : metres(channel) ? METRES[kind] : TOLERANCE[kind] * (channel === 'knee' ? 2 : 1)) / +o.detail;
};
const script = {};
for (const group of GROUPS) {
  const lists = group.flatMap((part) => Object.entries(tracks[part]).filter(([, l]) => Array.isArray(l)).map(([channel, list]) => ({ list, limit: limit(part, channel) })));
  // The frame in which a foot leaves the floor or comes down on it is a straight line: an eased one scrapes.
  const edges = (stands[group[0]] ?? []).flatMap(([a, b]) => [[a - 1, a], [b, b + 1]]).filter(([a, b]) => a >= 0 && b < count);
  const quick = new Set(edges.map(([a]) => a));
  const errors = (at) => {
    const worst = new Array(count).fill(0);
    for (const { list, limit: most } of lists) {
      const curve = keys(at.map((f) => [f, list[f], quick.has(f) ? 'linear' : undefined]));
      for (let f = at[0]; f < count; f++) worst[f] = Math.max(worst[f], Math.abs(curve(f) - list[f]) / most);
    }
    return worst;
  };
  const fixed = [0, count - 1, ...(stands[group[0]] ?? []).flat(), ...edges.flat()];
  let at = [...new Set(fixed)].sort((a, b) => a - b);
  for (;;) {
    const worst = errors(at), f = worst.indexOf(Math.max(...worst));
    if (worst[f] <= 1 || at.includes(f)) break;
    at = [...at, f].sort((a, b) => a - b);
  }
  for (const f of [...at]) {
    if (fixed.includes(f)) continue;
    const less = at.filter((k) => k !== f);
    if (Math.max(...errors(less)) <= 1) at = less;
  }
  for (const part of group) {
    script[part] = at.map((f) => [+(f / fps).toFixed(3), Object.fromEntries(Object.entries(tracks[part]).map(([channel, list]) => [channel, +list[f].toFixed(metres(channel) ? 3 : 0) + 0])), ...(quick.has(f) ? ['linear'] : [])]);
    // A channel that never leaves zero says nothing.
    for (const channel of Object.keys(tracks[part])) if (script[part].every(([, v]) => Math.abs(v[channel]) < (metres(channel) ? 0.005 : 1.5))) for (const [, v] of script[part]) delete v[channel];
  }
}

if (o.fk) for (const foot of ['footL', 'footR']) script[foot][0][1].ik = 0;
const scene = o.fk && await access(`simulations/${source}.js`).then(() => true, () => false);

const say = (values) => `{ ${Object.entries(values).map(([k, v]) => `${k}: ${v}`).join(', ')} }`;
const note = (part) => (stands[part] ? ` // on the floor: ${stands[part].map(([a, b]) => `${(a / fps).toFixed(2)}-${(b / fps).toFixed(2)}`).join(', ')}` : '');
const total = Object.values(script).reduce((sum, list) => sum + list.length, 0);
const body = Object.entries(script).map(([part, list]) => `  ${part}: [${note(part)}\n${list.map(([t, v, ease]) => `    [${t}, ${say(v)}${ease ? `, '${ease}'` : ''}],\n`).join('')}  ],`).join('\n');
const up = relative(dirname(file), '.');
await writeFile(file, `import { parts } from 'llm-anim';
${scene ? `import { stage } from '${up}/simulations/${source}.js';\n` : ''}
// Made by tools/script.mjs from takes/${source}.js, then free to edit.${scene ? ' The seconds count from where the recording starts.' : ''}
const pose = parts({
${body}
});

export default ${scene ? 'stage(pose)' : `{ duration: ${+((count - 1) / fps).toFixed(2)}, loop: true, pose }`};
`);

// Compare the joints of the script with those of the take.
const pose = parts(script);
const miss = Object.fromEntries(['hips', 'head', 'handL', 'handR', 'footL', 'footR'].map((bone) => [bone, []]));
for (const f of range(count)) {
  rig.apply(raw(f / fps));
  probe.apply(pose(f / fps));
  for (const bone of Object.keys(miss)) miss[bone].push(100 * rig.bones[bone].getWorldPosition(V()).distanceTo(probe.bones[bone].getWorldPosition(V())));
}
const numbers = Object.values(data.channels).reduce((sum, set) => sum + Object.values(set).filter(Array.isArray).length * count, 0);
console.log(`${file}: ${total} keys, ${Object.values(script).flat().reduce((sum, [, v]) => sum + Object.keys(v).length, 0)} numbers instead of ${numbers}`);
console.log('distance to the take in cm, median and worst: ' + Object.entries(miss).map(([bone, list]) => `${bone} ${median(list).toFixed(1)} / ${Math.max(...list).toFixed(1)}`).join(', '));
