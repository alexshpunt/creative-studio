// Finds the pieces. A piece is known by its file name, which is unique over all folders of sounds/.
import { readdir } from 'node:fs/promises';
import { basename, join, relative, sep } from 'node:path';
import { project } from './project.mjs';

export const home = join(project, 'sounds');

export const nameOf = (path) => basename(path, '.js');

/** The paths of all pieces in sounds/, such as `music/steps.js`. */
export async function listPieces() {
  const files = await readdir(home, { recursive: true, withFileTypes: true });
  return files.filter((f) => f.isFile() && f.name.endsWith('.js')).map((f) => relative(home, join(f.parentPath, f.name)).split(sep).join('/')).sort();
}

export async function pathOf(name) {
  const all = await listPieces(), found = all.filter((path) => nameOf(path) === nameOf(name));
  if (found.length > 1) throw new Error(`Several pieces have the name ${name}: ${found.join(', ')}`);
  if (!found.length) throw new Error(`No piece "${name}". There are: ${all.map(nameOf).join(', ')}`);
  return found[0];
}

export const rendersOf = (name) => join(project, '.local', 'renders', name);
