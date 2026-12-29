// A place on a flat picture for every face of a surface, for paint and relief that tools/bake.py makes.
import { Quads } from './quads.js';

const ROUNDS = 150; // of the relaxation, at most
const HOLE = 0.02; // the weight of the triangles that close a hole
const CRUMB = 0.004; // of the whole area: a smaller chart goes to a neighbour
const sum = (a, b, by = 1) => a.map((n, k) => n + b[k] * by);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const long = Math.hypot(...a) || 1; return a.map((n) => n / long); };
const away = (a, b) => Math.hypot(...a.map((n, k) => n - b[k]));

/** The same quads with `uv`: four places from 0 to 1 for each face, which `smooth`, `reflect` and the other changes that keep the faces carry along.
 * The surface falls into charts whose faces look the same way within `cone` degrees; each is laid flat with its sizes kept as well as it can be, no face is
 * turned over, and a chart that would lie on itself falls into smaller ones. `gap` is the space between charts, as a share of the picture. `seams` keeps two tags apart. */
export function unwrap(quads, { cone = 65, gap = 0.008, seams = false } = {}) {
  const across = quads.faces.map((face) => { const [a, b, c, d] = face.map((i) => quads.points[i]); return cross(sum(c, a, -1), sum(d, b, -1)); }); // twice the area
  const flat = (faces) => { const chart = laid(quads, faces); return chart.laps ? halves(quads, faces, chart.laps).flatMap(flat) : [chart]; };
  const charts = grown(quads, across, Math.cos((cone * Math.PI) / 180), seams).flatMap(flat);
  const { places, side } = packed(charts, gap), uv = [];
  charts.forEach(({ faces, corners, points }, c) => faces.forEach((f, k) => { uv[f] = corners[k].map((i) => points[i].map((n, axis) => (n + places[c][axis]) / side)); }));
  return new Quads(quads.points, quads.faces, quads.tags, quads.sharp, quads.main, uv);
}

/** The faces in two lists: those that are nearer to the first of two faces, and those nearer to the second. */
function halves(quads, faces, two) {
  const beside = new Map(faces.map((f) => [f, []])), half = new Map(two.map((f, k) => [f, k])), queue = [...two];
  for (const [a, b] of quads.edges().values()) if (beside.has(a) && beside.has(b)) { beside.get(a).push(b); beside.get(b).push(a); }
  for (const f of queue) for (const other of beside.get(f)) if (!half.has(other)) { half.set(other, half.get(f)); queue.push(other); }
  return [0, 1].map((k) => faces.filter((f) => half.get(f) === k));
}

/** Lists of faces: from the largest face that is left on to its neighbours, those that look most the same way first. */
function grown(quads, across, alike, seams) {
  const beside = quads.faces.map(() => []), chart = quads.faces.map(() => -1), ways = across.map(unit), charts = [];
  for (const sides of quads.edges().values()) if (sides.length === 2 && !(seams && quads.tags[sides[0]] !== quads.tags[sides[1]])) { beside[sides[0]].push(sides[1]); beside[sides[1]].push(sides[0]); }
  const seeds = quads.faces.map((_, f) => f).sort((a, b) => Math.hypot(...across[b]) - Math.hypot(...across[a]) || a - b);
  for (const seed of seeds) {
    if (chart[seed] >= 0) continue;
    const faces = [seed], edge = new Set(beside[seed].filter((f) => chart[f] < 0)), number = charts.push(faces) - 1;
    let all = across[seed];
    chart[seed] = number;
    while (edge.size) {
      const way = unit(all);
      let best = -1, most = alike;
      for (const f of edge) { const same = dot(ways[f], way); if (same > most) { most = same; best = f; } }
      if (best < 0) break;
      edge.delete(best);
      chart[best] = number;
      faces.push(best);
      all = sum(all, across[best]);
      for (const f of beside[best]) if (chart[f] < 0) edge.add(f);
    }
  }
  // The smallest crumbs first: each goes to the neighbour that it touches most.
  const size = (faces) => faces.reduce((all, f) => all + Math.hypot(...across[f]), 0), least = CRUMB * size(quads.faces.map((_, f) => f));
  for (const [number, faces] of [...charts.entries()].sort(([, a], [, b]) => size(a) - size(b))) {
    if (size(faces) > least) continue;
    const near = new Map();
    for (const f of faces) for (const other of beside[f]) if (chart[other] !== number) near.set(chart[other], (near.get(chart[other]) ?? 0) + 1);
    if (!near.size) continue;
    const [to] = [...near].reduce((a, b) => (b[1] > a[1] ? b : a));
    for (const f of faces) chart[f] = to;
    charts[to].push(...faces.splice(0));
  }
  return charts.filter((faces) => faces.length);
}

/** The way to solve many systems with one symmetric positive matrix, `cells` in rows of `count` numbers (Cholesky). */
function solver(cells, count) {
  for (let j = 0; j < count; j++) for (let i = j; i < count; i++) {
    let left = cells[i * count + j];
    for (let k = 0, a = i * count, b = j * count; k < j; k++) left -= cells[a + k] * cells[b + k];
    cells[i * count + j] = i === j ? Math.sqrt(Math.max(left, 1e-18)) : left / cells[j * count + j];
  }
  return (right) => {
    const x = Float64Array.from(right);
    for (let i = 0; i < count; i++) { for (let k = 0; k < i; k++) x[i] -= cells[i * count + k] * x[k]; x[i] /= cells[i * count + i]; }
    for (let i = count - 1; i >= 0; i--) { x[i] /= cells[i * count + i]; for (let k = 0; k < i; k++) x[k] -= cells[i * count + k] * x[i]; }
    return x;
  };
}

/** The points of a chart: two faces share one only through a side, so that a chart which meets itself at a corner stays open there: { corners, from }. */
function cornersOf(quads, faces) {
  const head = faces.flatMap((_, k) => [0, 1, 2, 3].map((c) => k * 4 + c)), root = (i) => { while (head[i] !== i) i = head[i] = head[head[i]]; return i; }, sides = new Map();
  faces.forEach((f, k) => quads.faces[f].forEach((a, c) => {
    const b = quads.faces[f][(c + 1) % 4], other = sides.get(`${b},${a}`), [i, j] = [k * 4 + c, k * 4 + ((c + 1) % 4)];
    if (other) { head[root(i)] = root(other[1]); head[root(j)] = root(other[0]); } else sides.set(`${a},${b}`, [i, j]);
  }));
  const numbers = new Map(), from = [], corners = faces.map((f, k) => [0, 1, 2, 3].map((c) => {
    const i = root(k * 4 + c);
    if (!numbers.has(i)) { numbers.set(i, from.length); from.push(quads.faces[f][c]); }
    return numbers.get(i);
  }));
  return { corners, from };
}

/** The open rims of a chart, as rings of its points. */
function rimsOf(corners) {
  const next = new Map(), sides = new Set(corners.flatMap((face) => face.map((a, c) => `${a},${face[(c + 1) % 4]}`))), rims = [];
  for (const face of corners) face.forEach((a, c) => { const b = face[(c + 1) % 4]; if (!sides.has(`${b},${a}`)) next.set(a, b); });
  while (next.size) { const rim = []; let [i] = next.keys(); while (next.has(i)) { rim.push(i); const to = next.get(i); next.delete(i); i = to; } rims.push(rim); }
  return rims;
}

/** A chart laid flat. It begins with its longest rim on a circle and each other point in the middle of its neighbours, where no face can be turned over (Tutte);
 * then the triangles move towards their true sizes, never through zero. A hole has triangles too, so that it cannot turn
 * inside out and lie on the faces around it: { faces, corners, points, size, laps }, `laps` are two faces where the outer rim crosses itself. */
function laid(quads, faces) {
  const { corners, from } = cornersOf(quads, faces), at = from.map((i) => quads.points[i]), rims = rimsOf(corners), count = at.length;
  if (!rims.length) { // closed: it opens between two faces that lie far apart
    const middles = corners.map((face) => face.reduce((all, i) => sum(all, at[i], 0.25), [0, 0, 0])), far = middles.reduce((best, p, k) => (away(p, middles[0]) > away(middles[best], middles[0]) ? k : best), 0);
    return { laps: [faces[0], faces[far]] };
  }
  const long = (rim) => rim.reduce((all, i, k) => all + away(at[i], at[rim.at(k - 1)]), 0), outer = rims.reduce((a, b) => (long(b) > long(a) ? b : a));
  const sides = corners.flatMap(([a, b, c, d]) => [[a, b], [b, c], [c, d], [d, a], [a, c]]), holes = rims.filter((rim) => rim !== outer), all = count + holes.length;
  holes.forEach((rim, h) => rim.forEach((i) => sides.push([i, count + h]))); // a hole closes over a point of its own
  const spots = [...at, ...holes.map((rim) => rim.reduce((all, i) => sum(all, at[i], 1 / rim.length), [0, 0, 0]))], solid = corners.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);
  const triangles = [...solid, ...holes.flatMap((rim, h) => rim.map((i, k) => [i, rim.at(k - 1), count + h]))].map((three, k) => { // lying flat: [x of the second], [x, y of the third]
    const [p, q, s] = three.map((i) => spots[i]), one = sum(q, p, -1), two = sum(s, p, -1), x = Math.max(Math.hypot(...one), 1e-7), u = dot(one, two) / x;
    return { three, x, u, v: Math.max(Math.hypot(...cross(one, two)) / x, x * 0.05), by: k < solid.length ? 1 : HOLE };
  });
  const area = triangles.reduce((sum, { x, v, by }) => sum + (by * x * v) / 2, 0), radius = Math.sqrt(area / Math.PI), points = new Float64Array(all * 2), fixed = new Set(outer);
  const table = (weight, grip) => { const cells = new Float64Array(all * all); for (const [i, j] of sides) { const w = weight(i, j); cells[i * all + i] += w; cells[j * all + j] += w; cells[i * all + j] -= w; cells[j * all + i] -= w; } for (let i = 0; i < all; i++) cells[i * all + i] += grip(i); return cells; };
  let way = 0;
  const round = long(outer), right = [new Float64Array(all), new Float64Array(all)], HOLD = 1e9;
  outer.forEach((i, k) => { way += away(at[i], at[outer.at(k - 1)]); const angle = (way / round) * 2 * Math.PI; right[0][i] = HOLD * radius * Math.cos(angle); right[1][i] = HOLD * radius * Math.sin(angle); });
  const start = solver(table(() => 1, (i) => (fixed.has(i) ? HOLD : 0)), all), [xs, ys] = right.map(start);
  for (let i = 0; i < all; i++) { points[i * 2] = xs[i]; points[i * 2 + 1] = ys[i]; }

  // Symmetric Dirichlet energy: 4 for each unit of area that keeps its size, without a limit towards zero.
  const energy = (p, slope) => {
    let total = 0;
    for (const { three: [a, b, c], x, u, v, by } of triangles) {
      const e = (p[b * 2] - p[a * 2]) / x, f = (p[b * 2 + 1] - p[a * 2 + 1]) / x, g = (p[c * 2] - p[a * 2] - e * u) / v, h = (p[c * 2 + 1] - p[a * 2 + 1] - f * u) / v;
      const turn = e * h - f * g, size = (by * x * v) / 2, square = e * e + f * f + g * g + h * h;
      if (!(turn > 1e-9)) return Infinity;
      total += size * square * (1 + 1 / turn ** 2);
      if (!slope) continue;
      const near = 2 * size * (1 + 1 / turn ** 2), far = (2 * size * square) / turn ** 3, [de, df, dg, dh] = [near * e - far * h, near * f + far * g, near * g + far * f, near * h - far * e];
      const [px, py, qx, qy] = [(de - (dg * u) / v) / x, (df - (dh * u) / v) / x, dg / v, dh / v];
      slope[b * 2] += px; slope[b * 2 + 1] += py; slope[c * 2] += qx; slope[c * 2 + 1] += qy; slope[a * 2] -= px + qx; slope[a * 2 + 1] -= py + qy;
    }
    return total;
  };
  const eased = solver(table(() => 1, () => 1e-4), all), ease = (slope) => { const [x, y] = [0, 1].map((k) => eased(Float64Array.from({ length: all }, (_, i) => slope[i * 2 + k]))); return Float64Array.from(slope, (_, i) => (i % 2 ? y : x)[i >> 1]); };
  const times = (a, b) => a.reduce((sum, n, i) => sum + n * b[i], 0), past = [];
  let place = points, slope = new Float64Array(all * 2), now = energy(place, slope);
  for (let k = 0; k < ROUNDS; k++) { // L-BFGS
    const q = Float64Array.from(slope), shares = [];
    for (const { step, change, by } of past.toReversed()) { const share = by * times(step, q); shares.push(share); change.forEach((n, i) => { q[i] -= share * n; }); }
    const go = ease(q);
    for (const { step, change, by } of past) { const back = shares.pop() - by * times(change, go); step.forEach((n, i) => { go[i] += back * n; }); }
    const down = -times(go, slope);
    let far = 1, next, then;
    for (; far > 1e-12; far /= 2) { next = place.map((n, i) => n - far * go[i]); then = energy(next); if (then < now + 1e-4 * far * down) break; }
    if (!(far > 1e-12)) break;
    const fresh = new Float64Array(all * 2), gain = now - then;
    energy(next, fresh);
    const step = next.map((n, i) => n - place[i]), change = fresh.map((n, i) => n - slope[i]), along = times(step, change);
    if (along > 0) past.push({ step, change, by: 1 / along });
    if (past.length > 8) past.shift();
    [place, slope, now] = [next, fresh, then];
    if (gain < 1e-5 * now) break;
  }

  // The turn with the smallest box, higher than wide.
  const flat = at.map((_, i) => [place[i * 2], place[i * 2 + 1]]), turned = ([x, y], angle) => [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)];
  const boxes = Array.from({ length: 36 }, (_, k) => {
    const angle = (k * Math.PI) / 36, spots = flat.map((p) => turned(p, angle)), low = [0, 1].map((c) => Math.min(...spots.map((p) => p[c])));
    return { angle, low, size: [0, 1].map((c) => Math.max(...spots.map((p) => p[c])) - low[c]) };
  }).filter(({ size }) => size[1] >= size[0]);
  const { angle, low, size } = boxes.reduce((a, b) => (b.size[0] * b.size[1] < a.size[0] * a.size[1] ? b : a));
  const owner = new Map(corners.flatMap((face, k) => face.map((a, c) => [`${a},${face[(c + 1) % 4]}`, faces[k]])));
  const line = outer.map((i, k) => ({ ends: [flat[outer.at(k - 1)], flat[i]], face: owner.get(`${outer.at(k - 1)},${i}`) })), side = ([a, b], p) => Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  const apart = (one, two) => side(one, two[0]) * side(one, two[1]) < 0;
  let laps = null;
  line.forEach((one, k) => { const two = laps ? null : line.slice(k + 2).find(({ ends, face }) => face !== one.face && apart(one.ends, ends) && apart(ends, one.ends)); if (two) laps = [one.face, two.face]; });
  return { faces, corners, points: flat.map((p) => sum(turned(p, angle), low, -1)), size, laps };
}

/** Places for the charts in a square, as small as they fit, on shelves: the highest first. */
function packed(charts, gap) {
  const order = charts.map((_, c) => c).sort((a, b) => charts[b].size[1] - charts[a].size[1]), places = [];
  const fits = (side) => {
    const free = side * gap;
    let x = free, y = free, tall = 0;
    for (const c of order) {
      const [w, h] = charts[c].size;
      if (x + w + free > side) { x = free; y += tall + free; tall = 0; }
      if (x + w + free > side || y + h + free > side) return false;
      places[c] = [x, y];
      x += w + free;
      tall = Math.max(tall, h);
    }
    return true;
  };
  let side = Math.sqrt(charts.reduce((all, { size }) => all + size[0] * size[1], 0));
  while (!fits(side)) side *= 1.01;
  return { places, side };
}
