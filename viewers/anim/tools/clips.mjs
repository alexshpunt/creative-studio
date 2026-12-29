// The files of animations/. A clip is known by its name, wherever its file is, so names are unique over all folders.
//   node tools/clips.mjs                                prints the path of every clip
//   node tools/clips.mjs move jump.js basics/jump.js    moves or renames a file or a folder and corrects the imports
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rmdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { project } from './project.mjs';

const IMPORTERS = ['animations', 'environments', 'simulations', 'tests']; // who may import a clip
const IMPORT = /(\bfrom\s*|\bimport\s*\(?\s*)(['"])(\.{1,2}\/[^'"]+)\2/g;
const FOLDER = /^[\p{L}\p{N}_][\p{L}\p{N}_ -]*$/u, CLIP = /^\w[\w-]*\.js$/; // the name of a clip is also a word in commands and videos

export const nameOf = (file) => basename(file, '.js');

/** The clips of a project. Paths are relative to animations/, a clip ends with .js, a folder does not. */
export class Clips {
  constructor(root) {
    this.root = resolve(root);
    this.home = join(this.root, 'animations');
  }

  async tree() {
    const entries = (await readdir(this.home, { recursive: true, withFileTypes: true })).filter((e) => !e.name.startsWith('.'));
    const paths = (list) => list.map((e) => relative(this.home, join(e.parentPath, e.name))).sort();
    return { folders: paths(entries.filter((e) => e.isDirectory())), files: paths(entries.filter((e) => e.isFile() && e.name.endsWith('.js'))) };
  }

  /** When every clip was written: { name: ms }. A move does not change it. */
  async written() {
    const { files } = await this.tree();
    return Object.fromEntries(await Promise.all(files.map(async (f) => [nameOf(f), (await stat(join(this.home, f))).mtimeMs])));
  }

  /** The path of a clip in animations/, or null. */
  async find(name) {
    const found = (await this.tree()).files.filter((f) => nameOf(f) === name);
    if (found.length > 1) throw new Error(`Several clips are named ${name}: ${found.join(', ')}`);
    return found[0] ?? null;
  }

  /** The module of a clip. */
  async load(name) {
    const file = await this.find(name);
    if (!file) throw new Error(`No clip is named ${name}`);
    return import(join(this.home, file));
  }

  async createFolder(path) {
    this.#check(path);
    if (existsSync(join(this.home, path))) throw new Error(`${path} already exists`);
    await mkdir(join(this.home, path), { recursive: true });
  }

  async removeFolder(path) {
    this.#check(path);
    if ((await readdir(join(this.home, path))).length) throw new Error(`${path} is not empty`);
    await rmdir(join(this.home, path));
  }

  /** Moves or renames a clip or a folder, and corrects the imports in it and of it. Returns the files with new imports. */
  async move(from, to) {
    this.#check(from);
    this.#check(to);
    const { folders, files } = await this.tree(), isClip = from.endsWith('.js');
    if (isClip !== to.endsWith('.js')) throw new Error('A clip stays a clip, and a folder stays a folder');
    if (!(isClip ? files : folders).includes(from)) throw new Error(`${from} is not there any more`);
    if (to.startsWith(`${from}/`)) throw new Error('A folder cannot go into itself');
    if (existsSync(join(this.home, to))) throw new Error(`${to} already exists`);
    const twin = isClip && files.find((f) => f !== from && nameOf(f) === nameOf(to));
    if (twin) throw new Error(`${nameOf(to)} already exists: ${twin}`);

    const inside = isClip ? [from] : files.filter((f) => f.startsWith(`${from}/`));
    const moved = new Map(inside.map((f) => [join(this.home, f), join(this.home, to + f.slice(from.length))]));
    const edits = await this.#newImports(moved);
    await mkdir(dirname(join(this.home, to)), { recursive: true });
    await rename(join(this.home, from), join(this.home, to));
    const done = [];
    try {
      for (const edit of edits) {
        done.push(edit);
        await writeFile(edit.file, edit.after);
      }
    } catch (error) {
      for (const { file, before } of done) await writeFile(file, before);
      await rename(join(this.home, to), join(this.home, from));
      throw error;
    }
    return edits.map(({ file }) => relative(this.root, file));
  }

  async #newImports(moved) {
    const edits = [];
    for (const dir of IMPORTERS.map((d) => join(this.root, d)).filter(existsSync)) {
      for (const path of await readdir(dir, { recursive: true })) {
        if (!/\.m?js$/.test(path)) continue;
        const old = join(dir, path), file = moved.get(old) ?? old, before = await readFile(old, 'utf8');
        const after = before.replace(IMPORT, (all, start, quote, spec) => {
          const target = resolve(dirname(old), spec);
          if (file === old && !moved.has(target)) return all;
          const way = relative(dirname(file), moved.get(target) ?? target);
          return start + quote + (way.startsWith('.') ? way : `./${way}`) + quote;
        });
        if (after !== before) edits.push({ file, before, after });
      }
    }
    return edits;
  }

  /** Paths come from the browser: every part is a plain name, so none of them leads out of animations/. */
  #check(path) {
    const parts = String(path).split('/'), last = parts.pop();
    const wrong = parts.concat(last.endsWith('.js') ? [] : last).find((p) => !FOLDER.test(p));
    if (wrong !== undefined) throw new Error(`"${wrong}" is not a name for a folder: use letters, digits, spaces, - and _`);
    if (last.endsWith('.js') && !CLIP.test(last)) throw new Error(`"${nameOf(last)}" is not a name for a clip: use Latin letters, digits, - and _`);
  }
}

export const clips = new Clips(project);

if (process.argv[1] === import.meta.filename) {
  const [, , command, from, to] = process.argv;
  if (command === 'move') console.log([`animations/${from} -> animations/${to}`, ...(await clips.move(from, to)).map((f) => `imports: ${f}`)].join('\n'));
  else for (const file of (await clips.tree()).files) console.log(`animations/${file}`);
}
