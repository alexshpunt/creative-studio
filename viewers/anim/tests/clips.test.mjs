import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { Clips } from '../tools/clips.mjs';

const FILES = {
  'core/motion.js': 'export const one = 1;\n',
  'animations/idle.js': "import { one } from '../core/motion.js';\nexport default { duration: one };\n",
  'animations/flip.js': "import { one } from '../core/motion.js';\nimport idle from './idle.js';\nexport default { duration: one + idle.duration };\n",
  'simulations/fall.js': "import flip from '../animations/flip.js';\nexport default flip.duration;\n",
};

async function project(t) {
  const root = await mkdtemp(join(tmpdir(), 'clips-'));
  t.after(() => rm(root, { recursive: true }));
  await writeFile(join(root, 'package.json'), '{ "type": "module" }');
  for (const [path, text] of Object.entries(FILES)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return { root, clips: new Clips(root), read: (path) => readFile(join(root, path), 'utf8') };
}

test('a moved clip keeps its imports, and those who import it find it', async (t) => {
  const { root, clips } = await project(t);
  await clips.move('idle.js', 'basics/slow/idle.js');
  await clips.move('flip.js', 'tricks/flip.js');
  assert.equal((await clips.load('flip')).default.duration, 2);
  assert.equal((await import(join(root, 'simulations/fall.js'))).default, 2);
});

test('a way there and back leaves every file as it was', async (t) => {
  const { clips, read } = await project(t);
  await clips.createFolder('всё подряд');
  await clips.move('idle.js', 'всё подряд/idle.js');
  await clips.move('всё подряд', 'all');
  await clips.move('all/idle.js', 'idle.js');
  for (const [path, text] of Object.entries(FILES)) assert.equal(await read(path), text);
});

test('a move never writes over a file, leaves animations/ or makes a second clip of one name', async (t) => {
  const { clips, read } = await project(t);
  await clips.createFolder('a');
  await writeFile(join(clips.home, 'a/walk.js'), 'export default {};\n');
  await assert.rejects(clips.move('idle.js', 'flip.js'), /already exists/);
  await assert.rejects(clips.move('idle.js', 'a/flip.js'), /already exists: flip.js/);
  await assert.rejects(clips.move('idle.js', '../src/idle.js'), /not a name/);
  await assert.rejects(clips.move('../core/motion.js', 'motion.js'), /not a name/);
  await assert.rejects(clips.move('a', 'a/b'), /into itself/);
  await assert.rejects(clips.removeFolder('a'), /not empty/);
  assert.equal(await read('animations/idle.js'), FILES['animations/idle.js']);
});
