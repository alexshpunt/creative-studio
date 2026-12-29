// Turns the frames of a simulated body into a take: a file with the channels of a clip.
import { mkdir, writeFile } from 'node:fs/promises';
import * as THREE from 'three';
import { SIZE } from '../core/rig.js';

const deg = THREE.MathUtils.radToDeg, V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** The angle of a that is next to b: whole turns do not count. */
export const near = (a, b) => a - 2 * Math.PI * Math.round((a - b) / (2 * Math.PI));

/** `list` are the hinges of the rig (core/body.js). */
export function recording(list) {
  const channels = {}, last = { hips: [0, 0, 0] };

  /** One frame: the angles of the hinges, the place and the rotation of the pelvis. */
  function store(angles, position, spin) {
    const put = (part, channel, value) => ((channels[part] ??= {})[channel] ??= []).push(value);
    // Two sets of Euler angles give one rotation: take the one next to the last frame.
    const e = new THREE.Euler().setFromQuaternion(spin, 'YXZ'), a = [e.y, e.x, e.z].map(deg);
    const sets = [a, [a[0] + 180, 180 - a[1], a[2] + 180]].map((set) => set.map((v, i) => v - 360 * Math.round((v - last.hips[i]) / 360)));
    const cost = (set) => set.reduce((sum, v, i) => sum + Math.abs(v - last.hips[i]), 0);
    last.hips = cost(sets[0]) <= cost(sets[1]) ? sets[0] : sets[1];
    ['yaw', 'pitch', 'roll'].forEach((c, i) => put('hips', c, last.hips[i]));
    put('hips', 'x', position.x); put('hips', 'y', position.y - SIZE.hips); put('hips', 'z', position.z);
    list.forEach((h, i) => { last[i] = near(angles[i], last[i] ?? angles[i]); put(h.part, h.name, deg(last[i])); });
  }

  /** The frames of a network: { angles, position, spin }. Its joints turn freely, so a joint with three hinges can flip as well. */
  function put(frames) {
    const bones = Object.values(Object.groupBy(list.map((h, i) => ({ bone: h.bone, i })), (h) => h.bone)).map((own) => own.map((h) => h.i)).filter((own) => own.length === 3);
    frames.forEach(({ angles, position, spin }) => {
      for (const own of bones) {
        const one = own.map((i) => angles[i]), two = [one[0] + Math.PI, Math.PI - one[1], one[2] + Math.PI];
        const cost = (set) => set.reduce((sum, v, k) => sum + Math.abs(near(v, last[own[k]]) - last[own[k]]), 0);
        if (cost(two) < cost(one)) own.forEach((i, k) => { angles[i] = two[k]; });
      }
      store(angles, position, spin);
    });
  }

  /** Writes takes/NAME.js and returns the number of frames. */
  async function save(name, fps, title) {
    channels.footL.ik = channels.footR.ik = 0;
    const lines = Object.entries(channels).map(([part, set]) => `    ${part}: {\n${Object.entries(set).map(([channel, values]) =>
      `      ${channel}: ${Array.isArray(values) ? `[${values.map((v) => +v.toFixed('xyz'.includes(channel) ? 4 : 1)).join(', ')}]` : values},\n`).join('')}    },`);
    await mkdir('takes', { recursive: true });
    await writeFile(`takes/${name}.js`, `// ${title}\nexport default {\n  fps: ${fps},\n  channels: {\n${lines.join('\n')}\n  },\n};\n`);
    return channels.hips.x.length;
  }

  return { store, put, save };
}

const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => V(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1));
/** The height of the lowest point of the body, or of the parts whose names match. */
export const lowest = (body, only = /./) =>
  Math.min(...body.parts.filter((p) => only.test(p.name)).flatMap((p) => CORNERS.map((c) => p.mesh.localToWorld(p.half.clone().multiply(c)).y)));

/** The feet of the network are thinner than ours: lifts the body smoothly out of the floor. `deep` of a frame is how deep it is. */
export function lift(frames) {
  const by = frames.map((_, f) => [-3, -2, -1, 0, 1, 2, 3].reduce((sum, k, i) => sum + frames[Math.min(frames.length - 1, Math.max(0, f + k))].deep * [1, 2, 3, 4, 3, 2, 1][i], 0) / 16);
  frames.forEach((s, f) => { s.position.y += by[f]; });
}
