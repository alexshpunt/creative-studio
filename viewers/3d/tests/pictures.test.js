// The tools that work on pictures, through small pictures of their own.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { after, test } from 'node:test';

const TOOLS = resolve(import.meta.dirname, '../tools'), PROJECT = join(import.meta.dirname, 'project');
for (const dir of ['.local', 'assets']) mkdirSync(join(PROJECT, dir), { recursive: true });
const folder = mkdtempSync(join(PROJECT, '.local/test-')), name = `../.local/${basename(folder)}`; // as `reference.py` sees it from assets/
after(() => rmSync(folder, { recursive: true }));
const python = (...args) => execFileSync('python3', args, { cwd: PROJECT, encoding: 'utf8' });
const run = (code) => JSON.parse(python('-c', `import json, sys\nsys.path.insert(0, ${JSON.stringify(TOOLS)})\nimport numpy as np\nfrom PIL import Image\nF = ${JSON.stringify(folder)}\n${code}`));

test('a turntable begins in front and goes round over the right side', () => {
  const [front, right, back, left] = run("import sheet; print(json.dumps(sheet.cameras('--around 4 --to 1,2,3 --away 2 --up 0.5 --fov 20')))").map((words) => {
    assert.deepEqual([words.slice(0, 2), words.at(-1)], [['--fov', '20'], '--to=1,2,3']);
    return words.find((word) => word.startsWith('--from=')).slice(7).split(',').map(Number);
  });
  assert.deepEqual([front, right, back, left], [[1, 2.5, 5], [3, 2.5, 3], [1, 2.5, 1], [-1, 2.5, 3]]);
});

test('options without a turntable go through as they are, also with negative places', () => {
  assert.deepEqual(run("import sheet; print(json.dumps(sheet.cameras('--from=-1,2,3 --to -1,0,0')))"), [['--from=-1,2,3', '--to', '-1,0,0']]);
});

test('merge takes only the other thing below the line and keeps the rest', () => {
  run(`
old = np.zeros((512, 512, 4), 'uint8'); old[40:, 100:400] = [200, 150, 120, 255]
new = old.copy(); new[40:, 100:400, :3] += 10          # drawn anew: a little brighter everywhere
old[400:, 100:400] = [20, 20, 20, 255]                 # a collar that the new picture does not have
Image.fromarray(old).save(F + '/front.webp', lossless=True); Image.fromarray(new).save(F + '/new.png')
print(1)`);
  python(join(TOOLS, 'reference.py'), 'merge', name, `${name}/bare`, `front=${folder}/new.png`, '--below', '0.6');
  const [above, below] = run("a = np.asarray(Image.open(F + '/bare/front.webp').convert('RGB')).astype(int); print(json.dumps([a[200, 250].tolist(), a[470, 250].tolist()]))");
  [200, 150, 120].forEach((n, k) => { assert.ok(Math.abs(above[k] - n) < 5, `kept: ${above}`); assert.ok(Math.abs(below[k] - n - 10) < 6, `taken: ${below}`); });
});
