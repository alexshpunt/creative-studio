// The two folders that a tool works with: the engine, which is this repository, and the project, which has the works.
import { existsSync, readFileSync } from 'node:fs';
import { findPackageJSON, registerHooks } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const KIND = '3d';
export const engine = join(import.meta.dirname, '..');
/** The folder with `shared/`, which all viewers use. A copy of the engine on another machine has its own, see shot.mjs. */
export const studio = existsSync(join(engine, 'shared')) ? engine : join(engine, '../..');
/** The nearest folder, from the current one upwards, whose package.json has `"creativeStudio": { "kind": "3d" }`. */
export const project = projectOf(process.cwd());

/** The folder with the node_modules that has a library. It is the engine or a folder above it. */
export const homeOf = (library) => join(dirname(findPackageJSON(library, import.meta.url)), '../..');

function projectOf(start) {
  for (let folder = start; ; folder = dirname(folder)) {
    if (kindOf(folder) === KIND) return folder;
    if (folder === dirname(folder)) throw new Error(`${start} is not in a project of this tool. The package.json of a project has "creativeStudio": { "kind": "${KIND}" }`);
  }
}
function kindOf(folder) {
  let text;
  try { text = readFileSync(join(folder, 'package.json'), 'utf8'); } catch { return; } // most folders have none
  return JSON.parse(text).creativeStudio?.kind;
}

// A work imports the engine and its libraries by name. They come from here, so a project needs no install, and a work and the engine
// share one copy of each library. What the engine does not have comes from the project.
const own = pathToFileURL(join(engine, 'package.json')).href, works = pathToFileURL(join(project, '/')).href;
registerHooks({
  resolve(name, context, next) {
    if (/^[./#]|:/.test(name) || !context.parentURL?.startsWith(works)) return next(name, context);
    try {
      return next(name, { ...context, parentURL: own });
    } catch (error) {
      if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error;
      return next(name, context);
    }
  },
});
