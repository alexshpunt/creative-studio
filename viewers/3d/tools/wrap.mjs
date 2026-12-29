// Lays a head of quads on the shape that tools/depth.py read from pictures, and saves it as numbers for a scene.
//   node tools/wrap.mjs scenes/NAME/head.js .local/depth
// The recipe is a module that exports `skull` (a rough closed head as Quads, for what no picture shows) and `wrap`, all in metres:
//   square, left, top   the size of the pictures, their left edge on x and their upper edge on y; middle: the x of the middle of the face
//   front   { depth, places: the files with the relief and with the landmarks, scale of the relief, even: how softly the profile corrects it, skin: [[x, y], …] }
//   side    { depth, scale, profile: [low, high] on y, skin: [[z, y], …], anchors: [[z, y, distance from the middle], …] }; `skin` is where the picture shows skin
//   eyes    { radius, lid }, ear { open, thick, outline: [[z, y], …] }, rays { center, back }: where the lines to the skull begin and which way is back
//   out     the file for the result
// The result, assets/…/shape.json, holds for each part its points in 0.01 mm, its faces and their tags; `measured` of the library makes Quads of it.
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Quads } from 'llm-3d';
import { MARKS, MIRROR, face } from 'llm-3d/kit';
import { inside, readNpz, Relief } from './relief.mjs';
import './project.mjs'; // a recipe imports the engine by name

const RINGS = 11; // from the oval of the face to the back of the head
const LEVELS = 2; // about 2 mm between two points of the face
const COARSE = 32; // pixels of the correction of the side view: about 1 cm each
const TRUST = [0.016, 0.008, 0.005]; // metres: a picture that wants to move a point farther shows something else there, in three passes
const EVEN = 40; // times of ironing
const ROUNDS = 6; // corrections of the cage, because a smooth surface is smaller than its cage

const add = (a, b, by = 1) => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const long = Math.hypot(...a) || 1; return a.map((n) => n / long); };
const soft = (from, to, n) => { const t = Math.max(0, Math.min(1, (n - from) / (to - from))); return t * t * (3 - 2 * t); };

const [recipe, folder] = process.argv.slice(2);
if (!folder) throw new Error('node tools/wrap.mjs RECIPE.js FOLDER_OF_DEPTH');
const { skull, wrap } = await import(pathToFileURL(resolve(recipe)));
const { square, left, top, middle, front, side, eyes, ear, out } = wrap;

/** One number of each pixel of a depth file, as metres. */
function open(name) {
  const file = readNpz(join(folder, `${name}.npz`)), pixels = file.mask.shape[0];
  const relief = (frame, pick) => new Relief(pixels, frame, Float32Array.from({ length: pixels ** 2 }, (_, i) => (file.mask.data[i] ? pick(i) : NaN)));
  return { relief, depth: (i) => file.depth.data[i] * square, normal: (axis) => (i) => file.normal.data[3 * i + axis], marks: Array.from({ length: file.face.shape[0] }, (_, i) => [...file.face.data.slice(3 * i, 3 * i + 2)]) };
}

// The front: z over (x, y). The profile in the side view corrects its slope and its height, row by row.
const facing = { size: square, left, top }, across = { size: square, left: square / 2, top, turn: -1 };
const A = open(front.depth), B = open(side.depth);
const profile = B.relief(across, B.depth), outline = (y) => { const py = Math.round(profile.pixel(0, y)[1]), px = profile.data.subarray(py * profile.side, (py + 1) * profile.side).findIndex((n) => !Number.isNaN(n)); return px < 0 ? NaN : profile.place(px, py)[0]; };
const slopes = (from, scale) => { const [x, y, z] = [0, 1, 2].map(from.normal); return (i) => { const deep = Math.max(0.15, z(i)); return [(-x(i) / deep) * scale, (-y(i) / deep) * scale]; }; }; // of the surface, from its normals
const rough = A.relief(facing, (i) => A.depth(i) * front.scale).detail(slopes(A, front.scale)), rows = [];
for (let y = side.profile[0]; y < side.profile[1]; y += 0.001) rows.push([y, outline(y) - rough.at(middle, y)]);
const lift = (y) => { let sum = 0, all = 0; for (const [at, by] of rows) { const w = Math.exp(-(((at - y) / front.even) ** 2)); sum += w * by; all += w; } return sum / all; };
const lifts = Array.from({ length: rough.side }, (_, py) => lift(Math.max(side.profile[0], Math.min(side.profile[1], rough.place(0, py)[1]))));
const shallow = rough.map((z, x, y, i) => (inside(front.skin, x, y) ? z + lifts[Math.floor(i / rough.side)] : NaN));
const [nx, nz] = [0, 2].map((axis) => A.relief(facing, A.normal(axis)));
// One picture from the front makes a face too flat. The landmarks in the side view tell how deep each place really is; the profile stays.
const spot = ([u, v]) => [left + u * square, top - v * square], turned = B.marks.map(([u, v]) => [across.left - u * square, top - v * square]);
// The correction grows from the middle outwards, so it leaves no ridge there: the landmarks give its strength.
const deeper = [], outwards = (x) => Math.hypot(x - middle, 0.012) - 0.012;
A.marks.slice(0, 468).forEach((mark, i) => {
  const [x, y] = spot(mark), away = x - middle, by = (turned[i][0] - shallow.at(x, y)) / outwards(x);
  if (away > 0.015 && nz.at(x, y) > 0.3 && !Number.isNaN(by)) deeper.push([away, y, by, outwards(x)]);
});
const depths = new Relief(128, facing, new Float32Array(128 * 128)).map((_, x, y) => {
  let sum = 0, all = 0;
  for (const [a, b, by, sure] of deeper) { const w = sure / ((a - Math.abs(x - middle)) ** 2 + (b - y) ** 2 + 0.012 ** 2) ** 2; sum += w * by; all += w; }
  return (outwards(x) * sum) / all;
});
const zs = shallow.map((z, x, y) => z + depths.at(x, y));

// The side: the distance from the middle over (z, y). Where the front shows the same skin, it corrects the side, and the correction runs on smoothly.
const flat = B.relief(across, (i) => B.depth(i) * side.scale).detail(slopes(B, side.scale)), skin = (z, y) => inside(side.skin, z, y) && !inside(ear.outline, z, y);
const xs = Object.fromEntries([1, -1].map((sign) => {
  const cells = new Relief(COARSE, across), sums = new Map();
  zs.data.forEach((z, i) => {
    if (!(nz.data[i] > 0.35 && nz.data[i] < 0.8 && nx.data[i] * sign > 0.4)) return;
    const [x, y] = zs.place(i % zs.side, Math.floor(i / zs.side)), [px, py] = cells.pixel(z, y).map(Math.round), away = sign * (x - middle), gap = away - flat.at(z, y);
    if (away < 0.045 || Number.isNaN(gap)) return;
    const cell = sums.get(py * COARSE + px) ?? [0, 0];
    sums.set(py * COARSE + px, [cell[0] + gap, cell[1] + 1]);
  });
  for (const [i, [sum, count]] of sums) cells.data[i] = sum / count;
  for (const [z, y, x] of side.anchors) { const [px, py] = cells.pixel(z, y).map(Math.round); cells.data[py * COARSE + px] = x - flat.at(z, y); }
  const gap = cells.fill(200);
  return [sign, flat.map((x, z, y) => x + gap.at(z, y))];
}));
const bare = Object.fromEntries([1, -1].map((sign) => [sign, xs[sign].map((x, z, y) => (skin(z, y) ? x : NaN))]));

// The cage: the landmarks for the face, rays from the middle of the head to the rough skull for the rest.
const pair = ['left', 'right'], share = (marks, name) => { // the eyeball stands between the corners of the eye, not behind the iris: the gaze turns it
  const rim = MARKS[`${name}Eye`].map((i) => spot(marks[i])[0]), [x, y] = spot(marks[MARKS[`${name}Iris`]]);
  return { x: x + ((Math.max(...rim) + Math.min(...rim)) / 2 - x) * 0.6, y, iris: x };
};
const eyeballs = { radius: eyes.radius, ...Object.fromEntries(pair.map((name) => { const { x, y, iris } = share(A.marks, name), by = iris - x; return [name, [x, y, zs.at(iris, y) - Math.sqrt(eyes.radius ** 2 - by ** 2)]]; })) };
const wanted = A.marks.slice(0, 468).map((mark, i) => {
  const [x, y] = spot(mark), sure = soft(0.08, 0.2, nz.at(x, y) || 0), z = zs.at(x, y), behind = turned[x > middle ? i : MIRROR[i]][0];
  return [x, y, Number.isNaN(z) ? behind : z * sure + behind * (1 - sure)];
});
const lid = ([x, y, z]) => { // keeps the skin in front of the eyeballs
  const ball = eyeballs[x > middle ? 'left' : 'right'], away = (eyes.radius + eyes.lid) ** 2 - (x - ball[0]) ** 2 - (y - ball[1]) ** 2;
  return away > 0 && z > ball[2] - 0.004 ? [x, y, Math.max(z, ball[2] + Math.sqrt(away))] : [x, y, z];
};
const targets = wanted.map(lid), body = skull(), triangles = body.triangles().index;
function hit(from, way) {
  let best = 0;
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => body.points[triangles[t + k]]), [e, f] = [add(b, a, -1), add(c, a, -1)], h = cross(way, f), det = dot(e, h);
    if (Math.abs(det) < 1e-12) continue;
    const s = add(from, a, -1), u = dot(s, h) / det, q = cross(s, e), v = dot(way, q) / det;
    if (u >= 0 && v >= 0 && u + v <= 1) best = Math.max(best, dot(f, q) / det);
  }
  return add(from, way, best);
}
const { center, back } = wrap.rays, pole = unit(back);
const around = Array.from({ length: RINGS }, (_, r) => (p, k) => {
  const from = unit(add(p, center, -1)), angle = Math.acos(dot(from, pole)), t = 1 / (RINGS + 1 - r); // from the ring before
  return hit(center, unit(add(from.map((n) => n * Math.sin((1 - t) * angle)), pole, Math.sin(t * angle))));
});
const complete = (points) => face({ points, eyes: eyeballs }).smooth(1).grow(center, around, { tag: 'skin' }).fill(null, { tag: 'skin' }); // the face gets twice as many points as the rest
let cage = complete(targets), points = targets;
for (let round = 0; round < ROUNDS; round++) {
  const made = cage.smooth(LEVELS).points;
  points = points.map((p, i) => add(p, add(targets[i], made[i], -1), 0.8));
  cage = complete(points);
}

// The finer surface goes to the measured one; what no picture shows follows its neighbours.
let shape = cage.smooth(LEVELS);
const inner = new Set(), links = shape.points.map(() => new Set());
shape.faces.forEach((quad, f) => quad.forEach((i, k) => { if (shape.tags[f] !== 'skin') inner.add(i); links[i].add(quad[(k + 1) % 4]); links[i].add(quad[(k + 3) % 4]); }));
const beside = links.map((set) => [...set]);
shape.faces.forEach((quad, f) => { if (shape.tags[f] === 'skin') quad.forEach((i) => inner.delete(i)); });
let known = [];
for (const reach of TRUST) {
  const near = (way, times = 1) => (Number.isNaN(way) ? 0 : 1 - soft(reach * times * 0.6, reach * times, Math.abs(way)));
  const normals = shape.normals(), moves = shape.points.map(([x, y, z], i) => {
    if (inner.has(i)) return { by: [0, 0, 0], sure: 0 };
    const [mx, , mz] = normals[i], sign = x > middle ? 1 : -1, forward = zs.at(x, y) - z, sideways = middle + sign * bare[sign].at(z, y) - x;
    const wf = soft(0.15, 0.5, mz) * near(forward), ws = soft(0.2, 0.5, mx * sign) * (1 - soft(0.15, 0.5, mz)) * soft(0.045, 0.06, Math.abs(x - middle)) * near(sideways, 2), sum = wf + ws;
    return sum < 0.02 ? { by: [0, 0, 0], sure: 0 } : { by: [ws ? (ws * sideways) / sum : 0, 0, wf ? (wf * forward) / sum : 0], sure: soft(0, 0.6, sum) };
  });
  known = moves.map(({ sure }) => sure);
  const grown = moves.map(({ by }) => by);
  for (let step = 0; step < 300; step++) moves.forEach(({ by, sure }, i) => {
    if (sure === 1) return;
    const around = beside[i], mean = [0, 0, 0];
    for (const j of around) { mean[0] += grown[j][0]; mean[1] += grown[j][1]; mean[2] += grown[j][2]; }
    grown[i] = by.map((n, k) => n * sure + (mean[k] / around.length) * (1 - sure));
  });
  shape = new Quads(shape.points.map((p, i) => (inner.has(i) ? add(p, grown[i]) : lid(add(p, grown[i])))), shape.faces, shape.tags);
}
// Only the front view is sharp enough for small forms: the rest is ironed, forwards and back, so it keeps its size.
const iron = shape.normals().map(([, , mz], i) => (inner.has(i) || shape.points[i][2] > 0.075 ? 0 : 1 - soft(0.45, 0.8, mz) * known[i]));
for (let round = 0; round < EVEN; round++) for (const by of [0.5, -0.52]) shape = new Quads(shape.points.map((p, i) => {
  if (!iron[i]) return p;
  const around = beside[i], mean = around.reduce((sum, j) => add(sum, shape.points[j], 1 / around.length), [0, 0, 0]);
  return add(p, add(mean, p, -1), by * iron[i] * (by < 0 ? known[i] : 1)); // an unknown place only gets flatter
}), shape.faces, shape.tags);

// The clay drawing gives the relief, the photo gives the places: the landmarks of both tell how to move the first onto the second.
if (front.places) {
  const other = open(front.places).marks.map(spot), apart = A.marks.slice(0, 468).map((mark, i) => { const [x, y] = spot(mark); return [other[i][0] - x, other[i][1] - y, 0]; });
  const moved = cage.points.map((p) => {
    let sum = [0, 0, 0], all = 0.05;
    apart.forEach((way, j) => { const w = Math.exp(-(Math.hypot(...add(p, targets[j], -1)) ** 2) / 0.006 ** 2); sum = add(sum, way, w); all += w; });
    return sum.map((n) => n / all);
  });
  const by = new Quads(moved, cage.faces, cage.tags).smooth(LEVELS).points;
  shape = shape.move(((i) => (p) => add(p, by[i++]))(0));
  const marks = open(front.places).marks;
  eyeballs.gaze = {};
  for (const name of pair) { const { x, y, iris } = share(marks, name); eyeballs[name] = [x, y, eyeballs[name][2]]; eyeballs.gaze[name] = (Math.asin((iris - x) / eyes.radius) * 180) / Math.PI; }
}

// The ear: rings of points inside its outline, pulled out by the relief of the side view.
function lobe() {
  const count = 48, rings = 16, { outline: line, thick } = ear, mid = line.reduce((sum, p) => [sum[0] + p[0] / line.length, sum[1] + p[1] / line.length], [0, 0]);
  const long = line.map((p, i) => Math.hypot(p[0] - line.at(i - 1)[0], p[1] - line.at(i - 1)[1])), all = long.reduce((a, b) => a + b);
  const edge = Array.from({ length: count }, (_, k) => { let way = (k / count) * all, i = 0; while (way > long[i]) way -= long[i++]; const [a, b] = [line.at(i - 1), line[i]], t = way / long[i]; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; });
  const under = bare[1].fill(60), raw = xs[1];
  const at = ([z, y], scale) => [mid[0] + (z - mid[0]) * scale, mid[1] + (y - mid[1]) * scale];
  const root = Math.max(...line.map(([z]) => z)), high = (z, y) => { const away = root - z, sunk = soft(0.002, 0.012, away); return 0.0015 * sunk + 0.002 * Math.log(1 + Math.exp((raw.at(z, y) - under.at(z, y)) / 0.002)) + away * ear.open - 0.002 * (1 - sunk); }; // it opens like a door
  const front = Array.from({ length: rings }, (_, r) => edge.map((p) => { const scale = 0.965 * (1 - r / rings), [z, y] = at(p, scale); return [middle + under.at(z, y) + high(z, y), y, z]; }));
  const behind = [[1, 0.35], [0.94, 0.8], [0.8, 1]].map(([scale, t], n) => edge.map((p, k) => { const [z, y] = at(p, scale), [x] = front[0][k], root = middle + under.at(z, y) - 0.004; return [n < 2 ? Math.max(root, x - thick * t) : root, y, z]; }));
  const loops = [...behind.toReversed(), ...front], points = loops.flat(), faces = [];
  for (let r = 0; r + 1 < loops.length; r++) for (let k = 0; k < count; k++) faces.push([r * count + k, r * count + ((k + 1) % count), (r + 1) * count + ((k + 1) % count), (r + 1) * count + k]);
  const open = new Quads(points, faces, faces.map(() => 'skin')), whole = open.fill(null, { tag: 'skin' });
  const out = whole.normals().reduce((sum, n, i) => sum + (whole.points[i][0] > middle + under.at(...mid) + 0.004 ? n[0] : 0), 0);
  return out > 0 ? whole : new Quads(whole.points, whole.faces.map((quad) => quad.toReversed()), whole.tags);
}
const leaf = lobe(), parts = { head: shape, leftEar: leaf, rightEar: leaf.reflect().move(([x, y, z]) => [x + 2 * middle, y, z]) };

const saved = Object.fromEntries(Object.entries(parts).map(([name, quads]) => [name, quads.numbers()]));
writeFileSync(resolve(out), JSON.stringify({ eyes: eyeballs, parts: saved }));
const off = targets.map((p, i) => { const q = shape.points[i]; return Math.hypot(...add(p, q, -1)) * 1000; }).sort((a, b) => a - b);
console.log(`${out}: ${Object.entries(parts).map(([name, { faces }]) => `${name} ${faces.length} faces`).join(', ')}; the landmarks are off by ${off[234].toFixed(2)} mm, 95 % by less than ${off[444].toFixed(2)} mm`);
console.log('eyes', JSON.stringify(eyeballs));
