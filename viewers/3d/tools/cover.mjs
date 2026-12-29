// Lays the light cages of a scene on the scans of its parts, and saves them as numbers for the scene.
//   node tools/cover.mjs scenes/figure/covers.js assets/figure/scan [PART …]
// The recipe exports `out`, a folder, and `parts`: { name: { scan: 'shoe.npz', cage: (scan) => Quads, place, …options of `wrapped` } }: see tools/scan.mjs.
// `cage` also gets `read(NAME)`, which opens another JSON file of FOLDER_OF_SCANS, such as the landmarks of tools/marks.py. `notes`: (scan, read) => numbers that
// the scene needs beside the surface; they are saved in the same file. `place` turns and moves the scan to the cage. Each part becomes OUT/NAME.json, for `Quads.measured`, laid flat by `unwrap` with the options `flat`;
// FOLDER_OF_SCANS/NAME.surface.json is its smooth form in the place of the scan, for tools/bake.py, with `paint`: the pictures that bake.py takes.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { unwrap } from 'llm-3d';
import { counted, distance, Scan, wrapped } from './scan.mjs';
import './project.mjs'; // a recipe imports the engine by name

/** The way back from `place`, a turn and a move: (point) => point, and (direction, 0) => direction. */
function returned(place) {
  const from = place([0, 0, 0]), axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((way) => place(way).map((n, k) => n - from[k]));
  axes.forEach((a, i) => axes.forEach((b, j) => { if (Math.abs(a.reduce((sum, n, k) => sum + n * b[k], 0) - (i === j ? 1 : 0)) > 1e-6) throw new Error('place may only turn and move the scan'); }));
  return (p, moved = 1) => axes.map((axis) => axis.reduce((sum, n, k) => sum + n * (p[k] - from[k] * moved), 0));
}

/** What the recipe says about places, as a number for each point: `relief`, and `where` of each view. */
function shared({ views = {}, relief, trust }, surface, short) {
  const shares = (rule) => short(counted(surface, rule));
  return { ...(relief && { relief: shares(relief) }), ...(trust && { trust: shares(trust) }), views: Object.fromEntries(Object.entries(views).map(([view, of]) => [view, { ...(of.file ? of : { file: of }), ...(of.where && { where: shares(of.where) }) }])) };
}

const [recipe, folder, ...names] = process.argv.slice(2);
if (!folder) throw new Error('node tools/cover.mjs RECIPE.js FOLDER_OF_SCANS [PART …]');
const { out, parts } = await import(pathToFileURL(resolve(recipe)));
const unknown = names.filter((name) => !parts[name]);
if (unknown.length) throw new Error(`No part ${unknown.join(', ')}. There are: ${Object.keys(parts).join(', ')}`);
mkdirSync(out, { recursive: true });
const read = (name) => JSON.parse(readFileSync(join(folder, name), 'utf8'));
for (const name of names.length ? names : Object.keys(parts)) {
  const { scan: file, cage, place = (p) => p, flat, paint: painted, notes = null, ...options } = parts[name], paint = typeof painted === 'function' ? painted(read) : painted, scan = Scan.open(join(folder, file), place);
  const made = unwrap(wrapped(cage(scan, read), scan, options), flat), smooth = made.smooth(options.levels ?? 1), { median, most, missed } = distance(smooth, scan);
  writeFileSync(join(out, `${name}.json`), JSON.stringify({ ...made.numbers(), ...(notes && { notes: notes(scan, read) }) }));
  const { index, uv } = smooth.triangles(), back = returned(place), short = (list) => list.flat().map((n) => Number(n.toFixed(6)));
  writeFileSync(join(folder, `${name}.surface.json`), JSON.stringify({ points: short(smooth.points.map((p) => back(p))), normals: short(smooth.normals().map((n) => back(n, 0))), index, uv: short(uv), trust: short(counted(smooth, options.trust ?? (() => 1))), paint: paint && { scan: file, ...paint, ...shared(paint, smooth, short) } }));
  console.log(`${name}: ${made.faces.length} faces, ${(median * 1000).toFixed(2)} mm from the scan, 95 % less than ${(most * 1000).toFixed(2)} mm, ${(missed * 100).toFixed(1)} % without a scan near it`);
}
