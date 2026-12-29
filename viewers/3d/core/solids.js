// Solids: closed shapes that can be joined, cut and measured. Every function returns a Manifold object, so its own methods work
// too: translate, rotate (degrees), scale, mirror, warp, refine, hull, trimByPlane, split, volume, boundingBox.
// Metres, Y is up. Solids with a base stand on y = 0, all others are centred.
import Module from 'manifold-3d';
import { BufferGeometry, CatmullRomCurve3, Curve, CurvePath, ExtrudeGeometry, LineCurve3, Path, QuadraticBezierCurve3, Shape, Vector2, Vector3 } from 'three/webgpu';
import { LoftGeometry } from 'three/addons/geometries/LoftGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const wasm = await Module();
wasm.setup();
export const { Manifold, CrossSection } = wasm;

const ROUND = 48; // segments of a full circle
const FILLET = 24; // segments of a full circle in the rounding of an edge
const vector = (p) => (p.isVector3 ? p : new Vector3(...p));
const upright = (solid) => solid.rotate(-90, 0, 0); // Manifold builds along Z

// Flat shapes, in XY. They are CrossSection objects: add, subtract, intersect, offset, translate, rotate, mirror.

/** A rectangle around the origin. `round` is the radius of its corners. */
export function rect(width, height, { round = 0 } = {}) {
  if (!round) return CrossSection.square([width, height], true);
  return CrossSection.square([width - 2 * round, height - 2 * round], true).offset(round, 'Round', 2, FILLET);
}
export const circle = (radius, { segments = ROUND } = {}) => CrossSection.circle(radius, segments);
/** Any closed outline from points [x, y]. */
export const polygon = (points) => CrossSection.evenOdd([points]);
/** Points of a smooth line through `points`, for the profile of a lathe or an outline. */
export const smooth = (points, { count = points.length * 8, closed = false } = {}) =>
  new CatmullRomCurve3(points.map(([x, y]) => new Vector3(x, y, 0)), closed, 'centripetal').getPoints(count).slice(0, closed ? -1 : undefined).map(({ x, y }) => [x, y]);

// Solids

/** A box that stands on y = 0. `bevel` rounds all edges: real things have no sharp ones, and the light needs an edge to catch. */
export function box([width, height, depth], { bevel = 0 } = {}) {
  if (!bevel) return Manifold.cube([width, height, depth], true).translate(0, height / 2, 0);
  if (2 * bevel > Math.min(width, height, depth)) throw new Error(`A bevel of ${bevel} is too large for a box of ${width} × ${height} × ${depth}`);
  const corner = Manifold.sphere(bevel, FILLET), [x, z] = [width / 2 - bevel, depth / 2 - bevel];
  const corners = [bevel, height - bevel].flatMap((y) => [[x, y, z], [-x, y, z], [x, y, -z], [-x, y, -z]]);
  return Manifold.hull(corners.map((at) => corner.translate(at)));
}

/** A cylinder or a cone that stands on y = 0. */
export function cylinder(radius, height, { top = radius, bevel = 0, segments = ROUND } = {}) {
  if (!bevel) return upright(Manifold.cylinder(height, radius, top, segments));
  const outline = polygon([[-radius, 0], [radius, 0], [top, height], [-top, height]]);
  return upright(outline.offset(-bevel, 'Miter', 4).offset(bevel, 'Round', 2, FILLET).revolve(segments));
}

export const sphere = (radius, { segments = ROUND } = {}) => Manifold.sphere(radius, segments);

/** A ring that lies flat around the Y axis. */
export const torus = (radius, thickness, { segments = ROUND, sides = FILLET } = {}) =>
  upright(circle(thickness, { segments: sides }).translate(radius, 0).revolve(segments));

/** Turns a profile [radius, height] around the Y axis. The profile closes itself along the axis. With `wall` it is a hollow shell. */
export function lathe(profile, { wall = 0, segments = ROUND, degrees = 360 } = {}) {
  const inner = wall ? inset(profile, wall).reverse() : [[0, profile.at(-1)[1]], [0, profile[0][1]]];
  return upright(polygon([...profile, ...inner]).revolve(segments, degrees));
}
/** Moves a profile towards the axis by `wall`, along the normal at every point. */
function inset(profile, wall) {
  return profile.map(([r, y], i) => {
    const [r0, y0] = profile[Math.max(0, i - 1)], [r1, y1] = profile[Math.min(profile.length - 1, i + 1)], length = Math.hypot(r1 - r0, y1 - y0);
    return [Math.max(0, r - (wall * (y1 - y0)) / length), y + (wall * (r1 - r0)) / length];
  });
}

/** Gives a flat shape a depth along Z, centred. `bevel` rounds the edges of both faces and keeps the outer size. Keep it smaller
 * than half of the thinnest place of the shape. */
export function extrude(shape, depth, { bevel = 0, twist = 0, steps = twist ? 32 : 0 } = {}) {
  const outline = Array.isArray(shape) ? polygon(shape) : shape;
  if (!bevel) return outline.extrude(depth, steps, twist, 1, true);
  const paths = (points, Type) => new Type(points.map((p) => new Vector2(...p)));
  const shapes = outline.decompose().map((piece) => {
    const [outer, ...holes] = piece.toPolygons(), made = paths(outer, Shape);
    made.holes = holes.map((hole) => paths(hole, Path));
    return made;
  });
  const geometry = new ExtrudeGeometry(shapes, { depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4 });
  return solid(geometry).translate(0, 0, bevel - depth / 2);
}

/** A line of straight pieces with round corners, as a bent wire or a pipe has. For `sweep` and `tube`. */
export function bend(points, radius) {
  const corners = points.map(vector), line = new CurvePath();
  let from = corners[0];
  for (let i = 1; i < corners.length - 1; i++) {
    const at = corners[i], cut = (to) => at.clone().add(to.clone().sub(at).setLength(Math.min(radius, at.distanceTo(to) / 2.01)));
    const [start, end] = [cut(corners[i - 1]), cut(corners[i + 1])];
    line.add(new LineCurve3(from, start));
    line.add(new QuadraticBezierCurve3(start, at, end));
    from = end;
  }
  line.add(new LineCurve3(from, corners.at(-1)));
  return line;
}

/** Pulls an outline (points [x, y] or a flat shape without holes) along a path: points for a smooth line, or a Curve of Three.js.
 * `scale(k)` changes the size on the way, k goes from 0 to 1. */
export function sweep(outline, path, { closed = false, steps = 96, scale = () => 1 } = {}) {
  const curve = path instanceof Curve ? path : new CatmullRomCurve3(path.map(vector), closed, 'centripetal');
  const points = Array.isArray(outline) ? outline : outline.toPolygons()[0];
  const { normals, binormals } = curve.computeFrenetFrames(steps, closed);
  const sections = normals.map((normal, i) => {
    const at = curve.getPointAt(i / steps), size = scale(i / steps);
    return points.map(([x, y]) => at.clone().addScaledVector(normal, x * size).addScaledVector(binormals[i], y * size));
  });
  if (closed) sections[steps] = sections[0].map((p) => p.clone());
  return loft(sections, { closed });
}
export const tube = (path, radius, { sides = 16, ...options } = {}) => sweep(circle(radius, { segments: sides }), path, options);

/** A skin over sections: lists of points [x, y, z] of the same length. `closed` joins the last section to the first one. */
export function loft(sections, { closed = false } = {}) {
  const points = sections.map((section) => section.map(vector));
  const skin = (rings) => solid(new LoftGeometry(rings, { capStart: !closed, capEnd: !closed }));
  try {
    return skin(points);
  } catch (error) {
    if (error.code !== 'NotManifold') throw error;
    return skin(points.map((ring) => ring.toReversed())); // LoftGeometry closes the ends only of sections that turn one way
  }
}

/** A solid from a distance function: `inside([x, y, z])` is positive inside. For organic shapes. `detail` is the length of an edge. */
export const sdf = (inside, { min, max, detail }) => Manifold.levelSet(inside, { min, max }, detail);

/** A solid from any closed geometry of Three.js. */
export function solid(geometry) {
  const bare = new BufferGeometry().copy(geometry); // clone() would run the constructor of the class again
  for (const name of Object.keys(bare.attributes)) if (name !== 'position') bare.deleteAttribute(name);
  const { index, attributes } = mergeVertices(bare, 1e-7);
  const triVerts = Uint32Array.from(index.array), mesh = new wasm.Mesh({ numProp: 3, vertProperties: Float32Array.from(attributes.position.array), triVerts });
  mesh.merge();
  const made = new Manifold(mesh);
  if (made.volume() >= 0) return made;
  for (let i = 0; i < triVerts.length; i += 3) [triVerts[i], triVerts[i + 1]] = [triVerts[i + 1], triVerts[i]];
  return new Manifold(new wasm.Mesh({ numProp: 3, vertProperties: mesh.vertProperties, triVerts }));
}

// Together

export const union = (...solids) => Manifold.union(solids.flat());
export const intersect = (...solids) => Manifold.intersection(solids.flat());
export const hull = (...solids) => Manifold.hull(solids.flat());
/** Cuts all `tools` out of a solid. Let a tool stick out of the surface: faces that lie in one plane leave a skin. */
export const cut = (from, ...tools) => Manifold.difference([from, ...tools.flat()]);

// A solid can carry its material through cuts, so a painted case shows wood in its cuts: cut(paint(body, red), paint(hole, wood)).
export const paints = new Map();
export function paint(shape, material) {
  const own = shape.asOriginal();
  paints.set(own.originalID(), material);
  return own;
}
