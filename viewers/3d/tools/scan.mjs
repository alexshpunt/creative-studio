// A light cage of quads laid on a dense scan (tools/scan.py make). The scan is only the measure: the cage keeps its faces, its loops and its tags.
import { Quads } from 'llm-3d';
import { readNpz } from './relief.mjs';

const add = (a, b, by = 1) => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const SAME = 0.35; // cosine: a surface that looks elsewhere is another one, such as the lining behind the cloth

export class Scan {
  /** `points` and `faces` are flat lists of numbers, in metres. */
  constructor(points, faces) {
    const count = points.length / 3, normals = new Float32Array(points.length);
    for (let f = 0; f < faces.length; f += 3) {
      const [a, b, c] = [faces[f] * 3, faces[f + 1] * 3, faces[f + 2] * 3];
      const [ux, uy, uz, vx, vy, vz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2], points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]];
      const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const i of [a, b, c]) { normals[i] += x; normals[i + 1] += y; normals[i + 2] += z; }
    }
    for (let i = 0; i < normals.length; i += 3) { const long = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1; normals[i] /= long; normals[i + 1] /= long; normals[i + 2] /= long; }
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < points.length; i++) { low[i % 3] = Math.min(low[i % 3], points[i]); high[i % 3] = Math.max(high[i % 3], points[i]); }
    // Boxes in a list sorted by box. About 4 points lie in each box that a surface crosses.
    const size = Math.max(...high.map((n, k) => n - low[k])) / Math.max(8, Math.min(200, Math.sqrt(count / 12))), wide = high.map((n, k) => Math.floor((n - low[k]) / size) + 1);
    const box = new Int32Array(count), starts = new Int32Array(wide[0] * wide[1] * wide[2] + 1), order = new Int32Array(count);
    for (let i = 0; i < count; i++) { box[i] = [0, 1, 2].reduce((at, k) => at * wide[k] + Math.floor((points[i * 3 + k] - low[k]) / size), 0); starts[box[i] + 1]++; }
    for (let i = 1; i < starts.length; i++) starts[i] += starts[i - 1];
    const next = starts.slice();
    for (let i = 0; i < count; i++) order[next[box[i]]++] = i;
    Object.assign(this, { points, normals, low, high, size, wide, starts, order });
  }

  /** The scan of a file. `place` moves its points first: ([x, y, z]) => [x, y, z]; it must not mirror them. */
  static open(file, place = null) {
    const { points, faces } = readNpz(file), moved = place ? new Float32Array(points.data.length) : points.data;
    if (place) for (let i = 0; i < moved.length; i += 3) moved.set(place([points.data[i], points.data[i + 1], points.data[i + 2]]), i);
    return new Scan(moved, faces.data);
  }

  /** The section of a limb across `way` near a place: { at, wide, deep, edge }, a station for `pull`. `edge` are `count` distances from `at` around the limb: in
   * each direction the first surface that looks outwards, so that a limb beside this one does not count. `radius` is the most that a limb may reach from its
   * middle, which is searched from the place on in a few steps; `steps: 1` keeps the place. */
  slice(place, way, { radius, up = [0, 1, 0], thick = 0.002, steps = 4, count = 48 }) {
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => a.map((n) => n / Math.hypot(...a));
    const along = unit(way), side = unit(cross(up, along)), high = cross(along, side), { points, normals } = this, close = [];
    for (let i = 0; i < points.length; i += 3) {
      const p = [points[i] - place[0], points[i + 1] - place[1], points[i + 2] - place[2]], n = [normals[i], normals[i + 1], normals[i + 2]];
      if (Math.abs(dot(p, along)) < thick) close.push([dot(p, side), dot(p, high), dot(n, side), dot(n, high)]);
    }
    let mid = [0, 0];
    for (let step = 1; ; step++) {
      const edge = Array(count).fill(Infinity);
      for (const [a, b, nu, nv] of close) {
        const u = a - mid[0], v = b - mid[1], far = Math.hypot(u, v), k = Math.round((Math.atan2(v, u) / (2 * Math.PI)) * count + count) % count;
        if (far < Math.min(radius, edge[k]) && nu * u + nv * v > 0.2 * far) edge[k] = far;
      }
      const known = edge.map((n, k) => k).filter((k) => edge[k] < Infinity);
      if (known.length < 3) throw new Error(`slice: nothing of the scan is near ${place.map((n) => n.toFixed(3))}`);
      const whole = edge.map((n, k) => { // directions without a surface lie between their neighbours
        if (n < Infinity) return n;
        const gap = (sign) => { let j = 1; while (edge[(k + sign * j + count * j) % count] === Infinity) j++; return [j, edge[(k + sign * j + count * j) % count]]; }, [[a, from], [b, to]] = [gap(-1), gap(1)];
        return from + ((to - from) * a) / (a + b);
      });
      const [us, vs] = [Math.cos, Math.sin].map((f) => whole.map((n, k) => n * f((k / count) * 2 * Math.PI))), sizes = [us, vs].map((all) => [Math.min(...all), Math.max(...all)]);
      if (step >= steps) return { at: add(add(place, side, mid[0]), high, mid[1]), wide: sizes[0][1] - sizes[0][0], deep: sizes[1][1] - sizes[1][0], edge: whole };
      mid = mid.map((n, k) => n + (sizes[k][0] + sizes[k][1]) / 2);
    }
  }

  /** How far the scan reaches along `way` in a thin rod around the line through a place: the point of the line there, or null. */
  outermost(place, way, radius = 0.0015) {
    const { points } = this;
    let far = -Infinity;
    for (let i = 0; i < points.length; i += 3) {
      const p = [points[i] - place[0], points[i + 1] - place[1], points[i + 2] - place[2]], along = dot(p, way);
      if (along > far && dot(p, p) - along * along < radius * radius) far = along;
    }
    return far === -Infinity ? null : add(place, way, far);
  }

  /** The closest point of the scan that looks the same way, not farther than `reach`: { away, point, normal }, or null. */
  nearest(from, way, reach) {
    const { points, normals, low, size, wide, starts, order } = this, at = from.map((n, k) => Math.floor((n - low[k]) / size)), most = Math.ceil(reach / size);
    let best = -1, away = reach ** 2;
    for (let ring = 0; ring <= most && (ring - 1) * size < Math.sqrt(away); ring++) {
      for (let x = Math.max(0, at[0] - ring); x <= Math.min(wide[0] - 1, at[0] + ring); x++) for (let y = Math.max(0, at[1] - ring); y <= Math.min(wide[1] - 1, at[1] + ring); y++) {
        const step = Math.abs(x - at[0]) === ring || Math.abs(y - at[1]) === ring || !ring ? 1 : 2 * ring; // only the shell of the cube
        for (let z = at[2] - ring; z <= at[2] + ring; z += step) {
          if (z < 0 || z >= wide[2]) continue;
          const box = (x * wide[1] + y) * wide[2] + z;
          for (let k = starts[box]; k < starts[box + 1]; k++) {
            const i = order[k] * 3, far = (points[i] - from[0]) ** 2 + (points[i + 1] - from[1]) ** 2 + (points[i + 2] - from[2]) ** 2;
            if (far < away && normals[i] * way[0] + normals[i + 1] * way[1] + normals[i + 2] * way[2] > SAME) [best, away] = [i, far];
          }
        }
      }
    }
    return best < 0 ? null : { away: Math.sqrt(away), point: [points[best], points[best + 1], points[best + 2]], normal: [normals[best], normals[best + 1], normals[best + 2]] };
  }
}

/** The way from a point to the surface of the scan, straight along its normal, so that the points of the cage do not run together. */
const onto = (p, { point, normal }) => { const by = dot(add(point, p, -1), normal); return normal.map((n) => n * by); };

/** The points beside each point. */
function beside({ points, faces }) {
  const links = points.map(() => new Set());
  for (const face of faces) face.forEach((i, k) => { links[i].add(face[(k + 1) % face.length]); links[i].add(face.at(k - 1)); });
  return links.map((set) => [...set]);
}

/** Takes back single points that caught a wrong place of the scan: one that stands out from its neighbours more than `limit` times as far as they do from
 * theirs. A hem or an edge stays, because there the points beside it stand out too. `loose` is 0 for a point that must stay. */
export function calmed({ points, faces, tags, sharp, main }, { limit = 1.8, rounds = 6, loose = null } = {}) {
  const links = beside({ points, faces });
  for (let round = 0; round < rounds; round++) {
    const mean = links.map((near) => near.reduce((sum, j) => add(sum, points[j], 1 / near.length), [0, 0, 0])), out = points.map((p, i) => Math.hypot(...add(p, mean[i], -1)));
    const wrong = points.map((_, i) => { const near = links[i].map((j) => out[j]).sort((a, b) => b - a), size = links[i].reduce((sum, j) => sum + Math.hypot(...add(points[j], mean[i], -1)) / links[i].length, 0); return (loose?.[i] ?? 1) && out[i] > 0.25 * size && out[i] > limit * near[1]; });
    if (!wrong.includes(true)) break;
    points = points.map((p, i) => (wrong[i] ? mean[i] : p));
  }
  return new Quads(points, faces, tags, sharp, main);
}

/** `trust` for each point of a surface: (point, normal, tag) => 0 to 1. */
export function counted(surface, trust) {
  const tags = [], normals = surface.normals();
  surface.faces.forEach((face, f) => { for (const i of face) tags[i] ??= surface.tags[f]; });
  return surface.points.map((p, i) => trust(p, normals[i], tags[i]));
}

/** Moves a cage until its smooth form lies on the scan. What the scan does not show follows its neighbours.
 * `reach` are metres, one for each pass: how far the scan may be; the passes get finer. `levels` of smooth are measured. `even`, 0 to 1, slides the points
 * along the surface to faces of even size. `free`: (point, normal, tag) => 0 to 1, how much a point may move; 0 keeps it.
 * `calm` is the `limit` of `calmed` after each round, 0 for none. `trust`: the same as `free` for how much the scan counts there: a point with 0 follows its neighbours, such as the inside of a hem. */
export function wrapped(cage, scan, { reach = [0.03, 0.02, 0.012, 0.008], rounds = 4, levels = 1, even = 0.3, soft = 30, calm = 1.8, free = () => 1, trust = () => 1 } = {}) {
  let made = cage;
  const links = beside(cage), tags = [];
  cage.faces.forEach((face, f) => { for (const i of face) tags[i] ??= cage.tags[f]; });
  const open = new Set(cage.rims().flat()), first = cage.normals(), loose = cage.points.map((p, i) => free(p, first[i], tags[i]));
  const start = cage.smooth(levels), fine = beside(start), trusted = counted(start, trust);
  for (const limit of reach) for (let round = 0; round < rounds; round++) {
    const smooth = made.smooth(levels), normals = smooth.normals();
    const moves = smooth.points.map((p, i) => { const hit = trusted[i] ? scan.nearest(p, normals[i], limit) : null; return hit ? { by: onto(p, hit), sure: trusted[i] * (1 - (hit.away / limit) ** 2) } : { by: [0, 0, 0], sure: 0 }; });
    const spread = moves.map(({ by }) => by);
    for (let step = 0; step < soft; step++) moves.forEach(({ by, sure }, i) => {
      const mean = fine[i].reduce((sum, j) => add(sum, spread[j], 1 / fine[i].length), [0, 0, 0]), own = sure * 0.85; // a little of the neighbours always
      spread[i] = by.map((n, k) => n * own + mean[k] * (1 - own));
    });
    const outwards = made.normals(), points = made.points;
    made = new Quads(points.map((p, i) => {
      if (!loose[i]) return p;
      const mean = links[i].reduce((sum, j) => add(sum, points[j], 1 / links[i].length), [0, 0, 0]), slide = add(mean, p, -1), n = outwards[i];
      return add(add(p, spread[i], loose[i]), open.has(i) ? [0, 0, 0] : add(slide, n, -dot(slide, n)), even * loose[i]); // a smooth keeps the points of the cage at their numbers
    }), cage.faces, cage.tags, cage.sharp, cage.main);
    if (calm) made = calmed(made, { limit: calm, loose });
  }
  return made;
}

/** How far a surface is from the scan, in metres: { median, most (95 %), missed (the share without a scan near it) }. */
export function distance(surface, scan, reach = 0.02) {
  const normals = surface.normals(), all = surface.points.map((p, i) => { const hit = scan.nearest(p, normals[i], reach); return hit ? Math.hypot(...onto(p, hit)) : NaN; });
  const known = all.filter((n) => !Number.isNaN(n)).sort((a, b) => a - b);
  return { median: known[known.length >> 1], most: known[Math.floor(known.length * 0.95)], missed: 1 - known.length / all.length };
}
