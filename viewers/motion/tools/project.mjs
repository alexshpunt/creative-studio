import { readFile, readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

const { creativeStudio } = JSON.parse(await readFile('package.json', 'utf8'));
if (creativeStudio?.kind !== 'motion' || creativeStudio.files !== 'animations') throw new Error('Start the viewer in a motion project with files in animations');
export const home = join(process.cwd(), 'animations');

/** Each script is one work. Keep its folder in the name: two flights can have the same file name. */
export async function works() {
  const files = await readdir(home, { recursive: true, withFileTypes: true });
  return files.filter((file) => file.isFile() && file.name.endsWith('.js'))
    .map((file) => relative(home, join(file.parentPath, file.name)).slice(0, -3)).sort();
}
