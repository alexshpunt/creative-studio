// Measures a scene without a browser: every part with its size and place, and parts that touch nothing.
//   node tools/check.mjs lamp
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Box3, Group, Matrix4, Vector3 } from 'three/webgpu';
import { solidOf } from 'llm-3d';
import { project } from './project.mjs';

const GAP = 0.0005; // metres: parts closer than this touch
const FLOOR = 0.001;

export async function check(name) {
  const { default: file } = await import(pathToFileURL(join(project, 'scenes', `${name}.js`)));
  const start = performance.now(), root = await file.build() ?? new Group();
  console.log(`Built in ${Math.round(performance.now() - start)} ms`);
  file.update?.(0, root);
  root.updateMatrixWorld(true);

  const pieces = [], problems = [];
  root.traverse((object) => {
    if (!object.isMesh) return;
    const label = pathOf(object) || '(no name)', { quads, tags } = object.userData;
    let { solid } = object.userData;
    if (!object.name) problems.push('a part has no name');
    const matrices = object.isInstancedMesh
      ? Array.from({ length: object.count }, (_, i) => { const m = new Matrix4(); object.getMatrixAt(i, m); return m.premultiply(object.matrixWorld); })
      : [object.matrixWorld];
    const triangles = (object.geometry.index ?? object.geometry.attributes.position).count / 3 * matrices.length;
    const box = new Box3().setFromObject(object, true), size = box.getSize(new Vector3());
    if (![...box.min, ...box.max].every(Number.isFinite)) problems.push(`${label} has points that are not numbers`);
    console.log(`${label.padEnd(36)} ${[...size].map((n) => n.toFixed(3)).join(' × ')} m  y ${box.min.y.toFixed(3)} to ${box.max.y.toFixed(3)}  ${quads ? `${quads.faces.length} faces, ${Math.round((100 * quads.faces.filter((face) => face.length === 4).length) / quads.faces.length)} % quads: ${tags.join(', ')}` : `${triangles} triangles`}${object.isInstancedMesh ? `  ${object.count} copies` : ''}`);
    try { solid ??= quads && solidOf(quads); } catch (error) { problems.push(`${label} is not closed: ${error.message}`); }
    if (solid) matrices.forEach((m, i) => {
      const placed = solid.transform(m.elements), { min, max } = placed.boundingBox();
      pieces.push({ label: object.isInstancedMesh ? `${label} #${i}` : label, placed, box: new Box3(new Vector3(...min), new Vector3(...max)).expandByScalar(GAP / 2) });
    });
  });

  const whole = new Box3().setFromObject(root, true), { size: wanted } = file.reference ?? {}, sides = (of) => [...of].map((n) => n.toFixed(3)).join(' × ');
  if (whole.isEmpty()) console.log('No parts yet');
  if (wanted) console.log(`The reference is ${sides(wanted)} m${whole.isEmpty() ? '' : `, the model is ${sides(whole.getSize(new Vector3()))} m`}`);

  for (const alone of floating(pieces)) problems.push(`${alone.join(', ')} ${alone.length > 1 ? 'float together' : 'floats'}: nothing connects to the floor`);
  for (const problem of new Set(problems)) console.log(`PROBLEM: ${problem}`);
  if (!problems.length) console.log('PASSED');
  return problems;
}

/** Groups of pieces that hang in the air. */
function floating(pieces) {
  const held = new Set(pieces.filter(({ box }) => box.min.y <= FLOOR)), queue = [...held];
  const touches = (a, b) => a.box.intersectsBox(b.box) && a.placed.minGap(b.placed, GAP * 2) < GAP;
  const spread = (from, into) => {
    while (from.length) {
      const next = from.pop();
      for (const other of pieces) if (!held.has(other) && touches(next, other)) { held.add(other); from.push(other); into?.push(other.label); }
    }
  };
  spread(queue);
  const groups = [];
  for (const piece of pieces) if (!held.has(piece)) {
    const own = [piece.label];
    held.add(piece);
    spread([piece], own);
    groups.push(own);
  }
  return groups;
}

function pathOf(object) {
  const names = [];
  for (let o = object; o; o = o.parent) if (o.name) names.unshift(o.name);
  return names.join('/');
}

if (process.argv[1] === import.meta.filename) {
  if (!process.argv[2]) throw new Error('Which scene? node tools/check.mjs NAME');
  if ((await check(process.argv[2])).length) process.exitCode = 1;
}
