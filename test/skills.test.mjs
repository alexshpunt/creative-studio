import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import test from 'node:test';

const root = join(import.meta.dirname, '..'), read = (...path) => readFile(join(root, ...path), 'utf8');
const SKILLS = { motion: 'animate-2d', anim: 'animate-character', '3d': 'model-3d', '2d': 'paint-2d', sound: 'make-sound' };

for (const [engine, skill] of Object.entries(SKILLS)) test(`the skill ${skill} has its name and names every tool of ${engine}`, async () => {
  const guide = await read('skills', skill, 'SKILL.md'), folder = join('viewers', engine, 'tools');
  assert.match(guide, new RegExp(`^---\\nname: ${skill}\\ndescription: .+\\n---\\n`));
  assert.ok(guide.includes(`\`../../viewers/${engine}\``));
  const files = (await readdir(join(root, folder))).filter((file) => /\.(mjs|py)$/.test(file)), texts = await Promise.all(files.map((file) => read(folder, file)));
  // A file that other tools import can be only a part of them.
  const isPart = (file) => texts.some((text) => text.includes(`./${file}'`) || new RegExp(`^(from|import) ${basename(file, '.py')}\\b`, 'm').test(text));
  assert.deepEqual(files.filter((file) => !guide.includes(file) && !isPart(file)), []);
});

test('each engine has a skill', async () => {
  assert.deepEqual((await readdir(join(root, 'viewers'))).sort(), Object.keys(SKILLS).sort());
  assert.deepEqual((await readdir(join(root, 'skills'))).sort(), [...Object.values(SKILLS), 'extend-creative-studio'].sort());
});

test('the extension skill covers delivery and each work skill points to it', async () => {
  const guide = await read('skills', 'extend-creative-studio', 'SKILL.md');
  assert.match(guide, /^---\nname: extend-creative-studio\ndescription: .+\n---\n/);
  assert.match(guide, /checksum/);
  for (const skill of Object.values(SKILLS)) {
    assert.match(await read('skills', skill, 'SKILL.md'), /\.\.\/extend-creative-studio\/SKILL.md/);
  }
});
