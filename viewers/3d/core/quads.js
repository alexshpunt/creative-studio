// Quads: surfaces of four-sided faces, for bodies, clothes and everything that is soft. A coarse cage, built from numbers, is changed
// with the methods below and made smooth at the end. Each method returns a new surface. Triangles appear only when a part is drawn.
//
// A face has a tag, such as 'sole': the submesh. `part(quads, { sole: rubber, upper: leather })` gives each tag its material.
// `select` in the methods is a tag, or a function of { center, normal, tag }. `near` is a point: the open rim closest to it is taken.
import { Vector3 } from 'three/webgpu';

const CELL = 0.02; // metres
const KEY = 2 ** 26, SHARP = 99; // a rim stays sharp on every level
const AXES = { x: [0, 1, 2], y: [1, 2, 0], z: [2, 0, 1] };

const add = (a, b, by = 1) => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const mixed = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);
const far = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const unit = (a) => { const long = Math.hypot(...a) || 1; return [a[0] / long, a[1] / long, a[2] / long]; };
const edge = (a, b) => (a < b ? a * KEY + b : b * KEY + a);
const ends = (key) => [Math.floor(key / KEY), key % KEY];

function middle(points) {
  const sum = [0, 0, 0];
  for (const p of points) { sum[0] += p[0]; sum[1] += p[1]; sum[2] += p[2]; }
  return [sum[0] / points.length, sum[1] / points.length, sum[2] / points.length];
}

/** Points around an axis, for `loft`. `size` is the full size in x, y, z; the one along the axis does not count. `square` is 2 for an
 * ellipse and 4 for a rounded box. The first point: axis y at the front (+z) and on to +x; axis x at the top and on to +z; axis z at +x and on to
 * +y. `along` tilts the ring: a vector instead of the axis. */
export function ring({ at = [0, 0, 0], size, axis = 'y', square = 2, count = 16, along = null }) {
  const [, u, v] = AXES[axis], power = 2 / square;
  const round = (n) => Math.sign(n) * Math.abs(n) ** power;
  const turn = along && ((p) => {
    const from = new Vector3().setComponent(AXES[axis][0], 1), to = new Vector3(...along).normalize();
    const pivot = from.clone().cross(to), angle = from.angleTo(to);
    return pivot.lengthSq() < 1e-12 ? p : new Vector3(...p).applyAxisAngle(pivot.normalize(), angle).toArray();
  });
  return Array.from({ length: count }, (_, i) => {
    const a = (Math.PI * 2 * i) / count, p = [0, 0, 0];
    p[u] = (round(Math.cos(a)) * size[u]) / 2;
    p[v] = (round(Math.sin(a)) * size[v]) / 2;
    return add(turn ? turn(p) : p, at);
  });
}

/** A level ring around a body, measured as on a picture: `x` is [right, left] or the half of the width, `z` is [back, front], and `y` one height or
 * [back, side, front] for a slanted ring. The first point is at the front, the next ones go to +x. */
export function hoop({ x, y, z: [back, front], square = 2, count = 24 }) {
  const [right, left] = Array.isArray(x) ? x : [-x, x], [behind, side, before] = Array.isArray(y) ? y : [y, y, y];
  const at = [(left + right) / 2, 0, (front + back) / 2];
  return ring({ at, size: [left - right, 0, front - back], square, count }).map(([px, , pz]) => {
    const t = (2 * (pz - at[2])) / (front - back);
    return [px, side + ((t > 0 ? before : behind) - side) * t * t, pz];
  });
}

/** A ring in the form of a flat bar along x, with `across` points on the wide sides (z) and `deep` ones on the narrow sides (y): a palm whose end can
 * be pulled out to fingers. `y` is [low, high], `z` is [back, front]; `thin` makes the edges thinner than the middle, from 0 to 1. */
export function bar({ x, y: [low, high], z: [back, front], across = 8, deep = 2, thin = 0.4 }) {
  const middleOf = (low + high) / 2, half = (high - low) / 2, line = (count, make) => Array.from({ length: count }, (_, i) => make(1 - (2 * i) / count));
  const round = (v) => 1 - thin * v ** 4, spot = (u, v) => [x, middleOf + half * u * round(v), (back + front) / 2 + (v * (front - back)) / 2];
  return [...line(across, (v) => spot(1, -v)), ...line(deep, (u) => spot(u, 1)), ...line(across, (v) => spot(-1, v)), ...line(deep, (u) => spot(-u, -1))];
}

/** Turns a point around a center, for the `turn` of `push`, or for `move` with a fixed center: `spin('y', 30)`. */
export function spin(axis, degrees, pivot = null) {
  const [, u, v] = AXES[axis], sin = Math.sin((degrees * Math.PI) / 180), cos = Math.cos((degrees * Math.PI) / 180);
  return (p, center) => {
    const around = pivot ?? center, turned = [...p], [a, b] = [p[u] - around[u], p[v] - around[v]];
    turned[u] = around[u] + a * cos - b * sin;
    turned[v] = around[v] + a * sin + b * cos;
    return turned;
  };
}

/** Rings with the same number of points, joined to a tube, in the direction of their axis. `tag` is a name or (row, column) => name. `caps` closes
 * the ends: 'both', 'start', 'end' or null; `rows` as for `fill`. */
export function skin(rings, { tag = 'skin', caps = null, rows = null } = {}) {
  const count = rings[0].length, faces = [], tags = [];
  if (rings.some((of) => of.length !== count)) throw new Error('All rings of a skin need the same number of points');
  for (let row = 0; row + 1 < rings.length; row++) for (let column = 0; column < count; column++) {
    const next = (column + 1) % count;
    faces.push([row * count + column, row * count + next, (row + 1) * count + next, (row + 1) * count + column]);
    tags.push(typeof tag === 'function' ? tag(row, column) : tag);
  }
  let made = new Quads(rings.flat(), faces, tags);
  if (caps === 'both' || caps === 'start') made = made.fill(middle(rings[0]), { rows });
  if (caps === 'both' || caps === 'end') made = made.fill(middle(rings.at(-1)), { rows });
  return made;
}

/** Smooth numbers between the rows of a table: `track([[y, width, depth], …])` gives (y) => [width, depth]. It never swings beyond the rows. */
export function track(rows) {
  const at = rows.map(([key]) => key), wide = rows[0].length - 1;
  if (at.some((key, i) => i && key <= at[i - 1])) throw new Error('The first numbers of a track must grow');
  const slopes = Array.from({ length: wide }, (_, k) => {
    const steps = at.slice(1).map((key, i) => (rows[i + 1][k + 1] - rows[i][k + 1]) / (key - at[i]));
    return at.map((_, i) => {
      if (i === 0 || i === at.length - 1) return steps[i ? i - 1 : 0] ?? 0;
      const [before, after] = [steps[i - 1], steps[i]];
      return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
    });
  });
  return (key) => {
    const i = Math.max(0, Math.min(at.length - 2, at.findLastIndex((from) => from <= key))), long = at[i + 1] - at[i];
    const t = Math.max(0, Math.min(1, (key - at[i]) / long)), [t2, t3] = [t * t, t * t * t];
    return slopes.map((slope, k) => rows[i][k + 1] * (2 * t3 - 3 * t2 + 1) + slope[i] * long * (t3 - 2 * t2 + t) + rows[i + 1][k + 1] * (3 * t2 - 2 * t3) + slope[i + 1] * long * (t3 - t2));
  };
}

export class Quads {
  /** `sharp` holds hard edges and `main` the edges of the cage after `smooth`, both by their key; `uv` is what `unwrap` found, or null. */
  constructor(points, faces, tags, sharp = new Map(), main = null, uv = null) {
    Object.assign(this, { points, faces, tags, sharp, main, uv });
  }

  /** A surface that a tool measured and saved with `numbers`. */
  static measured({ points, faces, names, tags, sharp = [], uv = null }) {
    const cut = (list, size) => Array.from({ length: list.length / size }, (_, i) => list.slice(i * size, (i + 1) * size));
    return new Quads(cut(points.map((n) => n / 1e5), 3), cut(faces, 4), tags.map((tag) => names[tag]), new Map(cut(sharp, 3).map(([a, b, amount]) => [edge(a, b), amount])),
      null, uv && cut(cut(uv.map((n) => n / 1e5), 2), 4));
  }

  /** The surface as whole numbers for a file: { points: [x, y, z, …] in 0.01 mm, faces: [a, b, c, d, …], names, tags: number of a name for each face,
   * sharp: [a, b, amount, …], uv: [u, v, …] in 1/100000 for each corner of each face, when there is one }. */
  numbers() {
    const names = [...new Set(this.tags)];
    return { points: this.points.flat().map((n) => Math.round(n * 1e5)), faces: this.faces.flat(), names, tags: this.tags.map((tag) => names.indexOf(tag)), sharp: [...this.sharp].flatMap(([key, amount]) => [...ends(key), amount]), ...(this.uv && { uv: this.uv.flat(2).map((n) => Math.round(n * 1e5)) }) };
  }

  /** Two surfaces in one, not connected. */
  join(...others) {
    return others.flat().reduce((one, other) => {
      const from = one.points.length, moved = (key) => { const [a, b] = ends(key); return edge(a + from, b + from); };
      const main = one.main || other.main ? new Set([...(one.main ?? one.edges().keys()), ...[...(other.main ?? other.edges().keys())].map(moved)]) : null;
      return new Quads([...one.points, ...other.points], [...one.faces, ...other.faces.map((face) => face.map((i) => i + from))], [...one.tags, ...other.tags],
        new Map([...one.sharp, ...[...other.sharp].map(([key, value]) => [moved(key), value])]), main, one.uv && other.uv && [...one.uv, ...other.uv]);
    }, this);
  }

  /** The other side of a body: the same surface with x turned around. */
  reflect() {
    return new Quads(this.points.map(([x, y, z]) => [-x, y, z]), this.faces.map((face) => face.toReversed()), this.tags, this.sharp, this.main, this.uv?.map((face) => face.toReversed()));
  }

  /** Moves every point: (point, normal, tag) => new point. The tag is of one of the faces that touch the point. */
  move(place) {
    const normals = this.normals(), tags = [];
    this.faces.forEach((face, f) => { for (const i of face) tags[i] ??= this.tags[f]; });
    return this.#with({ points: this.points.map((p, i) => place(p, normals[i], tags[i])) });
  }

  /** Moves every point along its normal: (point, normal, tag) => metres. For folds, ribs and thickness. */
  offset(height) {
    return this.move((p, normal, tag) => add(p, normal, height(p, normal, tag)));
  }

  /** Soft brushes, as in a sculpting program. A stroke is { at, radius, push, mirror }: `radius` in metres, one or [x, y, z]; `push` in metres along the
   * normal, or [x, y, z]; `mirror` repeats it on the other side of x; `flat` from 0 to 1 widens the full strength in the middle. */
  sculpt(strokes) {
    const all = strokes.flatMap((stroke) => (stroke.mirror ? [stroke, { ...stroke, at: [-stroke.at[0], stroke.at[1], stroke.at[2]], push: Array.isArray(stroke.push) ? [-stroke.push[0], stroke.push[1], stroke.push[2]] : stroke.push }] : [stroke]));
    return all.reduce((surface, { at, radius, push, flat = 0 }) => {
      const [rx, ry, rz] = Array.isArray(radius) ? radius : [radius, radius, radius];
      const reach = ([x, y, z]) => Math.hypot((x - at[0]) / rx, (y - at[1]) / ry, (z - at[2]) / rz);
      const normals = Array.isArray(push) ? null : surface.normals();
      return surface.#with({ points: surface.points.map((p, i) => {
        const away = Math.max(0, (reach(p) - flat) / (1 - flat));
        if (away >= 1) return p;
        const strength = (1 - away * away) ** 2;
        return normals ? add(p, normals[i], push * strength) : add(p, push, strength);
      }) });
    }, this);
  }

  /** Folds of cloth. A stroke is { path, width, height, mirror }: `path` are rough points, and the fold itself runs on the surface near them; `width` is
   * half of the ridge in metres; a ridge has a shallow valley on both sides and fades out at its ends; a negative `height` is a seam or a dent. */
  fold(strokes) {
    const all = strokes.flatMap((stroke) => (stroke.mirror ? [stroke, { ...stroke, path: stroke.path.map(([x, y, z]) => [-x, y, z]) }] : [stroke])), normals = this.normals(), heights = this.points.map(() => 0);
    for (const { path, width, height } of all) {
      const line = this.trace(path), reach = (width * 1.8) ** 2;
      const [low, high] = [0, 1, 2].reduce(([a, b], k) => [[...a, Math.min(...line.map((p) => p[k])) - width * 1.8], [...b, Math.max(...line.map((p) => p[k])) + width * 1.8]], [[], []]);
      this.points.forEach((p, i) => {
        if (p.some((n, k) => n < low[k] || n > high[k])) return;
        let best = Infinity, where = 0;
        for (let s = 0; s + 1 < line.length; s++) {
          const [a, b] = [line[s], line[s + 1]], way = add(b, a, -1), long = far(a, b) || 1;
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * way[0] + (p[1] - a[1]) * way[1] + (p[2] - a[2]) * way[2]) / long)), away = far(p, add(a, way, t));
          if (away < best) [best, where] = [away, (s + t) / (line.length - 1)];
        }
        if (best >= reach) return;
        const t = Math.sqrt(best) / width, ends = Math.min(1, 4 * where * (1 - where) * 1.4);
        heights[i] += height * ends * (t < 1 ? Math.cos((t * Math.PI) / 2) ** 2 - 0.18 * t * t : -0.18 * (1 - (t - 1) / 0.8) ** 2);
      });
    }
    return this.#with({ points: this.points.map((p, i) => add(p, normals[i], heights[i])) });
  }

  /** A line through rough points, laid on the surface: the way of a zip, a seam or a lace, for `tube` and `sweep`. */
  trace(path, steps = 6) {
    const rough = path.slice(1).flatMap((to, i) => Array.from({ length: steps }, (_, k) => mixed(path[i], to, k / steps)));
    const normals = this.normals();
    const onto = (p) => { const i = this.#nearest(p), [q, n] = [this.points[i], normals[i]]; return add(p, n, -((p[0] - q[0]) * n[0] + (p[1] - q[1]) * n[1] + (p[2] - q[2]) * n[2])); };
    const laid = [...rough, path.at(-1)].map((p) => onto(onto(p))); // between the points of the surface too, so the line stays even
    return laid.map((p, i) => (i && i + 1 < laid.length ? middle([laid[i - 1], p, laid[i + 1]]) : p));
  }

  /** The number of the point closest to a place. Cubes of CELL metres keep the search short. */
  #nearest(place) {
    const cell = (p, k) => Math.floor(p[k] / CELL), key = (x, y, z) => ((x + 512) * 1024 + y + 512) * 1024 + z + 512;
    if (!this.cells) {
      this.cells = new Map();
      this.points.forEach((p, i) => { const at = key(cell(p, 0), cell(p, 1), cell(p, 2)), list = this.cells.get(at); if (list) list.push(i); else this.cells.set(at, [i]); });
    }
    let best = -1, away = Infinity;
    const look = (i) => { const now = far(this.points[i], place); if (now < away) [best, away] = [i, now]; };
    const [x, y, z] = [0, 1, 2].map((k) => cell(place, k));
    for (let reach = 1; reach <= 4; reach *= 2) {
      for (let a = -reach; a <= reach; a++) for (let b = -reach; b <= reach; b++) for (let c = -reach; c <= reach; c++) this.cells.get(key(x + a, y + b, z + c))?.forEach(look);
      if (away <= (reach * CELL) ** 2) return best;
    }
    this.points.forEach((_, i) => look(i));
    return best;
  }

  /** Gives faces another tag. */
  tag(select, name) {
    const chosen = this.#chosen(select);
    return this.#with({ tags: this.tags.map((tag, f) => (chosen[f] ? name : tag)) });
  }

  /** Takes faces away and leaves a hole. */
  drop(select) {
    const chosen = this.#chosen(select), rest = this.faces.filter((_, f) => !chosen[f]), numbers = new Map();
    for (const i of rest.flat()) if (!numbers.has(i)) numbers.set(i, numbers.size);
    const points = [];
    for (const [i, to] of numbers) points[to] = this.points[i];
    const kept = (keys) => [...keys].filter((key) => ends(key).every((i) => numbers.has(i))).map((key) => [key, edge(...ends(key).map((i) => numbers.get(i)))]);
    return new Quads(points, rest.map((face) => face.map((i) => numbers.get(i))), this.tags.filter((_, f) => !chosen[f]),
      new Map(kept(this.sharp.keys()).map(([key, to]) => [to, this.sharp.get(key)])), this.main && new Set(kept(this.main).map(([, to]) => to)), this.uv?.filter((_, f) => !chosen[f]));
  }

  /** Pulls faces out as one piece, in steps, with new walls behind them: fingers, a sole, a pocket. A step is { by: [x, y, z], out, scale, turn: (point,
   * center) => point }, in this order: `scale` around the center, one number or [x, y, z]; `by` a way in metres; `out` metres along the mean normal. */
  push(select, steps, { tag = null } = {}) {
    const chosen = this.#chosen(select);
    let surface = this;
    for (const step of [steps].flat()) surface = surface.#pushed(chosen, step, tag);
    return surface;
  }

  /** Pulls faces out along a path, with a round ring at each station: fingers, sleeves, horns. A station is { at: [x, y, z], wide, deep }: the full size across
   * and along `up`, or { at, edge }: distances from `at` around the path, the first across, the next ones towards `up`. The rings stand across the
   * path; the faces need the same number of rows and columns to become round. */
  pull(select, stations, { up = [0, 1, 0], tag = null } = {}) {
    const chosen = this.#chosen(select), region = this.faces.filter((_, f) => chosen[f]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    if (!region.length) throw new Error('pull: no faces are selected');
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const frame = (way) => { const side = unit(cross(up, way)); return [side, unit(cross(way, side))]; };
    const inside = [...new Set(region.flat())], first = frame(unit(region.map((face) => this.#facing(face)).reduce((a, b) => add(a, b))));
    const flat = first.map((axis) => { const all = inside.map((i) => dot(this.points[i], axis)), low = Math.min(...all), high = Math.max(...all); return new Map(inside.map((i, k) => [i, (2 * (all[k] - low)) / (high - low) - 1])); });
    const start = middle(inside.map((i) => this.points[i]));
    let surface = this, numbers = inside; // the points of the last ring, in the order of the first
    stations.forEach(({ at, wide, deep, edge }, s) => {
      const [side, high] = frame(unit(add(stations[s + 1]?.at ?? at, stations[s - 1]?.at ?? start, -1))), places = new Map(numbers.map((i, k) => {
        const [u, v] = flat.map((map) => map.get(inside[k])), round = [u * Math.sqrt(1 - v * v / 2), v * Math.sqrt(1 - u * u / 2)];
        if (!edge) return [i, add(add(at, side, (round[0] * wide) / 2), high, (round[1] * deep) / 2)];
        const count = edge.length, turn = ((Math.atan2(round[1], round[0]) / (2 * Math.PI)) * count + count) % count, from = Math.floor(turn), size = edge[from % count] + (edge[(from + 1) % count] - edge[from % count]) * (turn - from);
        return [i, add(add(at, side, round[0] * size), high, round[1] * size)];
      }));
      const before = surface, from = surface.faces;
      surface = surface.#pushed(chosen, {}, tag);
      const moved = new Map(from.flatMap((face, f) => (chosen[f] ? face.map((i, k) => [i, surface.faces[f][k]]) : [])));
      const points = [...surface.points];
      for (const [i, to] of moved) points[to] = places.get(i);
      surface = new Quads(points, surface.faces, surface.tags, before.sharp, null);
      numbers = numbers.map((i) => moved.get(i));
    });
    return surface;
  }

  #pushed(chosen, { by = [0, 0, 0], out = 0, scale = 1, turn = null }, tag) {
    const region = this.faces.filter((_, f) => chosen[f]), inside = [...new Set(region.flat())];
    if (!region.length) throw new Error('push: no faces are selected');
    const center = middle(inside.map((i) => this.points[i])), normal = unit(region.map((face) => this.#facing(face)).reduce((a, b) => add(a, b)));
    const sizes = Array.isArray(scale) ? scale : [scale, scale, scale], moved = new Map(), points = [...this.points];
    for (const i of inside) {
      const p = add(add(this.points[i].map((n, k) => center[k] + (n - center[k]) * sizes[k]), by), normal, out);
      moved.set(i, points.push(turn ? turn(p, center) : p) - 1);
    }
    const halves = new Set(region.flatMap((face) => face.map((i, k) => i * KEY + face[(k + 1) % face.length])));
    const faces = this.faces.map((face, f) => (chosen[f] ? face.map((i) => moved.get(i)) : face)), tags = [...this.tags];
    this.faces.forEach((face, f) => {
      if (chosen[f]) face.forEach((i, k) => {
        const j = face[(k + 1) % face.length];
        if (halves.has(j * KEY + i)) return;
        faces.push([i, j, moved.get(j), moved.get(i)]);
        tags.push(tag ?? this.tags[f]);
      });
    });
    return new Quads(points, faces, tags, this.sharp, null);
  }

  /** The open rims, as lists of point numbers in the direction of their faces. */
  rims() {
    const next = new Map(), known = new Set(this.faces.flatMap((face) => face.map((i, k) => i * KEY + face[(k + 1) % face.length])));
    for (const key of known) { const [a, b] = ends(key); if (!known.has(b * KEY + a)) next.set(a, b); }
    const loops = [];
    while (next.size) {
      const loop = [];
      for (let i = next.keys().next().value; next.has(i);) { const to = next.get(i); next.delete(i); loop.push(i); i = to; }
      loops.push(loop);
    }
    return loops;
  }

  #rim(near) {
    const rims = this.rims();
    if (!rims.length) throw new Error('The surface has no open rim');
    const away = (loop) => far(middle(loop.map((i) => this.points[i])), near);
    return rims.reduce((best, loop) => (away(loop) < away(best) ? loop : best));
  }

  /** Joins two open rims with the same number of points, with `rings` new rings between them. */
  bridge(near, other, { rings = 0, tag = null } = {}) {
    const from = this.#rim(near), to = this.#rim(other).toReversed(), count = from.length;
    if (from === to || to.length !== count) throw new Error(`bridge: the rims have ${count} and ${to.length} points`);
    const cost = (shift) => from.reduce((sum, i, k) => sum + far(this.points[i], this.points[to[(k + shift) % count]]), 0);
    const shift = from.map((_, k) => cost(k)).reduce((best, value, k, all) => (value < all[best] ? k : best), 0), end = from.map((_, k) => to[(k + shift) % count]);
    const points = [...this.points], loops = [from];
    for (let r = 1; r <= rings; r++) loops.push(from.map((i, k) => points.push(mixed(this.points[i], this.points[end[k]], r / (rings + 1))) - 1));
    loops.push(end);
    const faces = loops.slice(1).flatMap((loop, r) => loop.map((_, k) => [loops[r][(k + 1) % count], loops[r][k], loop[k], loop[(k + 1) % count]]));
    return this.#grown(points, faces, tag ?? this.#tagAt(from));
  }

  /** Splits an open rim in two by a line of `count` new points between two places of it, trousers into legs: a rim of 24 with a line of 3 gives two of 16.
   * `step` moves a point to the next ring, below the fork: (point, index, center of the new rim). `sag` bends the line. */
  fork(near, from, to, step, { count = 3, sag = [0, 0, 0], tag = null } = {}) {
    const rim = this.#rim(near), at = (place) => rim.reduce((best, i, k) => (far(this.points[i], place) < far(this.points[rim[best]], place) ? k : best), 0);
    const start = at(from), turned = [...rim.slice(start), ...rim.slice(0, start)], end = turned.indexOf(rim[at(to)]);
    const [a, b] = [this.points[turned[0]], this.points[turned[end]]], points = [...this.points];
    const line = Array.from({ length: count }, (_, k) => { const t = (k + 1) / (count + 1); return points.push(add(mixed(a, b, t), sag, 4 * t * (1 - t))) - 1; });
    const own = tag ?? this.#tagAt(rim), surface = this.#with({ points });
    return surface.#extended([...turned.slice(0, end + 1), ...line.toReversed()], [step], own).#extended([...turned.slice(end), turned[0], ...line], [step], own);
  }

  /** Goes on from an open rim with rings: a collar, a hem, the inside of a sleeve. A step is (point, index, center of the rim) => the point of the next ring. */
  grow(near, steps, { tag = null } = {}) {
    const rim = this.#rim(near);
    return this.#extended(rim, [steps].flat(), tag ?? this.#tagAt(rim));
  }

  #extended(rim, steps, tag) {
    const points = [...this.points], faces = [], count = rim.length;
    let loop = rim;
    for (const step of steps) {
      const center = middle(loop.map((i) => points[i])), next = loop.map((i, k) => points.push(step(points[i], k, center)) - 1);
      loop.forEach((i, k) => faces.push([loop[(k + 1) % count], i, next[k], next[(k + 1) % count]]));
      loop = next;
    }
    return this.#grown(points, faces, tag);
  }

  /** Closes the open rim near a point, or all of them, with a grid of faces. The rim needs an even number of points. `rows` is the number of faces
   * on the short side of the grid, a square by default: the `deep` of a `bar`. */
  fill(near = null, { tag = null, rows = null } = {}) {
    if (!near) return this.rims().reduce((surface, loop) => surface.fill(middle(loop.map((i) => this.points[i])), { tag, rows }), this);
    const rim = this.#rim(near), count = rim.length;
    if (count % 2) throw new Error(`fill: a rim of ${count} points cannot be closed with quads`);
    const short = rows ?? Math.max(1, Math.floor(count / 4)), long = count / 2 - short, at = (k) => rim[((k % count) + count) % count], place = (k) => this.points[at(k)];
    const center = middle(rim.map((i) => this.points[i])), corners = (k) => [k, k + long, k + long + short, k + 2 * long + short];
    const spread = rim.map((_, k) => corners(k).reduce((sum, c) => sum + Math.sqrt(far(place(c), center)), 0));
    const start = spread.reduce((best, value, k) => (value > spread[best] * 1.0001 ? k : best), 0);
    const points = [...this.points], [p00, p10, p11, p01] = corners(start).map(place);
    const grid = Array.from({ length: short + 1 }, (_, v) => Array.from({ length: long + 1 }, (_, u) => {
      if (v === 0) return at(start + u);
      if (u === long) return at(start + long + v);
      if (v === short) return at(start + 2 * long + short - u);
      if (u === 0) return at(start - v);
      const [s, t] = [u / long, v / short];
      const across = mixed(place(start + u), place(start + 2 * long + short - u), t), down = mixed(place(start - v), place(start + long + v), s);
      return points.push(add(add(across, down), mixed(mixed(p00, p10, s), mixed(p01, p11, s), t), -1)) - 1;
    }));
    const faces = [];
    for (let v = 0; v < short; v++) for (let u = 0; u < long; u++) faces.push([grid[v][u + 1], grid[v][u], grid[v + 1][u], grid[v + 1][u + 1]]);
    return this.#grown(points, faces, tag ?? this.#tagAt(rim));
  }

  /** Joins points that lie in one place. */
  weld(gap = 1e-5) {
    const cells = new Map(), numbers = [], points = [];
    this.points.forEach((p, i) => {
      const key = p.map((n) => Math.round(n / gap)).join();
      if (!cells.has(key)) cells.set(key, points.push(p) - 1);
      numbers[i] = cells.get(key);
    });
    const moved = (key) => edge(...ends(key).map((i) => numbers[i]));
    return new Quads(points, this.faces.map((face) => face.map((i) => numbers[i])), this.tags, new Map([...this.sharp].map(([key, value]) => [moved(key), value])), this.main && new Set([...this.main].map(moved)), this.uv);
  }

  /** Makes edges hard for so many levels of `smooth`: 1 is a tight bend, 2 a crisp one, 99 stays hard. `select` is a function of the two ends of the edge and
   * the tags of its faces, or 'tags' for all edges between two submeshes. */
  crease(select, amount = 2) {
    const sharp = new Map(this.sharp), chosen = select === 'tags' ? (a, b, [one, two]) => two !== undefined && one !== two : select;
    for (const [key, faces] of this.edges()) {
      const [a, b] = ends(key);
      if (chosen(this.points[a], this.points[b], faces.map((f) => this.tags[f]))) sharp.set(key, amount);
    }
    return this.#with({ sharp });
  }

  /** Splits each face into four and rounds the surface (Catmull-Clark). Two levels are enough for most things. */
  smooth(levels = 1) {
    let surface = this;
    for (let i = 0; i < levels; i++) surface = surface.#finer();
    return surface;
  }

  #finer() {
    const { points, faces } = this, edges = this.edges(), base = points.length;
    const centers = faces.map((face) => middle(face.map((i) => points[i]))), made = [...points, ...centers], halves = new Map(), sharp = new Map(), main = new Set();
    const around = points.map(() => ({ centers: [0, 0, 0], faces: 0, mids: [0, 0, 0], edges: 0, hard: [], hardness: 0 }));
    faces.forEach((face, f) => { for (const i of face) { around[i].centers = add(around[i].centers, centers[f]); around[i].faces++; } });
    for (const [key, sides] of edges) {
      const [a, b] = ends(key), mid = mixed(points[a], points[b], 0.5), hardness = sides.length < 2 ? SHARP : this.sharp.get(key) ?? 0;
      const soft = sides.length < 2 ? mid : middle([points[a], points[b], ...sides.map((f) => centers[f])]);
      const half = made.push(mixed(soft, mid, Math.min(1, hardness))) - 1;
      halves.set(key, half);
      for (const [i, other] of [[a, b], [b, a]]) {
        const of = around[i];
        of.mids = add(of.mids, mid);
        of.edges++;
        if (hardness > 0) { of.hard.push(points[other]); of.hardness += hardness; }
        if (hardness > 1) sharp.set(edge(i, half), hardness >= SHARP ? SHARP : hardness - 1);
        if (!this.main || this.main.has(key)) main.add(edge(i, half));
      }
    }
    for (let i = 0; i < base; i++) {
      const p = points[i], { centers: sum, faces: count, mids, edges: spokes, hard, hardness } = around[i];
      if (!count) continue;
      const soft = p.map((n, k) => (sum[k] / count + (2 * mids[k]) / spokes + (count - 3) * n) / count);
      const firm = hard.length === 2 ? p.map((n, k) => (6 * n + hard[0][k] + hard[1][k]) / 8) : hard.length > 2 ? p : soft;
      made[i] = mixed(soft, firm, Math.min(1, hard.length ? hardness / hard.length : 0));
    }
    const split = faces.flatMap((face, f) => face.map((i, k) => [i, halves.get(edge(i, face[(k + 1) % face.length])), base + f, halves.get(edge(face[(k + face.length - 1) % face.length], i))]));
    const uv = this.uv?.flatMap((face) => { const mids = face.map((a, k) => mixed(a, face[(k + 1) % 4], 0.5)), center = mixed(mids[0], mids[2], 0.5); return face.map((a, k) => [a, mids[k], center, mids[(k + 3) % 4]]); });
    return new Quads(made, split, faces.flatMap((face, f) => face.map(() => this.tags[f])), sharp, main, uv ?? null);
  }

  /** The faces at each edge. */
  edges() {
    const edges = new Map();
    this.faces.forEach((face, f) => face.forEach((i, k) => {
      const key = edge(i, face[(k + 1) % face.length]), sides = edges.get(key);
      if (sides) sides.push(f);
      else edges.set(key, [f]);
    }));
    return edges;
  }

  /** The ends of all edges, for a drawing of the quads: `main` are those of the cage. */
  lines() {
    const lines = { main: [], fine: [] };
    for (const key of this.edges().keys()) lines[!this.main || this.main.has(key) ? 'main' : 'fine'].push(...ends(key).flatMap((i) => this.points[i]));
    return lines;
  }

  /** The direction outwards at each point. A surface never changes, so it is counted once. */
  normals() {
    if (this.known) return this.known;
    const normals = this.points.map(() => [0, 0, 0]);
    for (const face of this.faces) { const [x, y, z] = this.#facing(face); for (const i of face) { const n = normals[i]; n[0] += x; n[1] += y; n[2] += z; } }
    this.known = normals.map(unit);
    return this.known;
  }

  /** The triangles for the graphics card and for Manifold, cut along the shorter diagonal, sorted by tag. `uv` holds the places of their corners after
   * `unwrap`, else null. */
  triangles() {
    const names = [...new Set(this.tags)], runs = names.map(() => []);
    this.faces.forEach((face, f) => {
      const run = runs[names.indexOf(this.tags[f])], p = face.map((i) => this.points[i]), first = face.length === 4 && far(p[1], p[3]) < far(p[0], p[2]) ? 1 : 0;
      for (let k = 1; k + 1 < face.length; k++) for (const corner of [0, k, k + 1]) run.push([f, (first + corner) % face.length]);
    });
    const corners = runs.flat();
    return { index: corners.map(([f, k]) => this.faces[f][k]), uv: this.uv && corners.map(([f, k]) => this.uv[f][k]), names, counts: runs.map((run) => run.length) };
  }

  #facing(face) {
    const n = [0, 0, 0];
    face.forEach((i, k) => {
      const [a, b] = [this.points[i], this.points[face[(k + 1) % face.length]]];
      n[0] += (a[1] - b[1]) * (a[2] + b[2]) / 2; n[1] += (a[2] - b[2]) * (a[0] + b[0]) / 2; n[2] += (a[0] - b[0]) * (a[1] + b[1]) / 2;
    });
    return n;
  }

  #chosen(select) {
    if (typeof select === 'string') return this.tags.map((tag) => tag === select);
    return this.faces.map((face, f) => Boolean(select({ center: middle(face.map((i) => this.points[i])), normal: unit(this.#facing(face)), tag: this.tags[f] })));
  }

  #tagAt(rim) {
    const inside = new Set(rim);
    return this.tags[this.faces.findIndex((face) => face.filter((i) => inside.has(i)).length > 1)];
  }

  #grown(points, faces, tag) {
    return new Quads(points, [...this.faces, ...faces], [...this.tags, ...(Array.isArray(tag) ? tag : faces.map(() => tag))], this.sharp, null);
  }

  #with(change) {
    return new Quads(change.points ?? this.points, this.faces, change.tags ?? this.tags, change.sharp ?? this.sharp, this.main, this.uv);
  }
}
