// Runs a tool on another machine and brings the results in .local back, so this machine does not work for them:
//   node tools/away.mjs look steps --from 4 --to 6
// `.local/away` of the project names the place, as rsync does: HOST:FOLDER. The project goes there, and the engine with the shared files into FOLDER/studio, in the same places as here. The machine needs ssh, rsync, Node and ffmpeg.
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { engine, project } from './project.mjs';

const place = (await readFile(`${project}/.local/away`, 'utf8').catch(() => '')).trim(), [host, folder] = place.split(':');
const [tool, ...rest] = process.argv.slice(2);
if (!folder || !tool) throw new Error('Write HOST:FOLDER to .local/away, then: node tools/away.mjs TOOL [ARGUMENTS]');

const quote = (text) => `'${text.replaceAll("'", `'\\''`)}'`;
function run(command, ...args) {
  const { status, error } = spawnSync(command, args, { cwd: project, stdio: 'inherit' });
  if (error) throw error;
  return status;
}
const must = (...command) => { if (run(...command)) process.exit(1); };

must('ssh', host, `mkdir -p ${quote(folder)}/.local/renders ${quote(folder)}/studio/viewers/sound ${quote(folder)}/studio/shared`);
const KEEP = ['--exclude=node_modules', '--exclude=.local', '--exclude=.git'];
must('rsync', '-a', '--delete', ...KEEP, '--exclude=/studio', '--exclude=/engine', './', `${place}/`);
must('rsync', '-a', '--delete', ...KEEP, `${engine}/`, `${place}/studio/viewers/sound/`);
must('rsync', '-a', '--delete', `${join(engine, '../../shared')}/`, `${place}/studio/shared/`);
// Only after a change of the dependencies: npm writes the inner lock file at the end of an install.
const install = '[ node_modules/.package-lock.json -nt package.json ] || npm install --silent';
const status = run('ssh', host, `cd ${quote(folder)}/studio/viewers/sound && { ${install}; } && cd ../../.. && node ${[`studio/viewers/sound/tools/${tool}.mjs`, ...rest].map(quote).join(' ')}`);
must('rsync', '-a', '--include=/renders/***', '--include=/*.png', '--exclude=*', `${place}/.local/`, '.local/');
process.exitCode = status;
