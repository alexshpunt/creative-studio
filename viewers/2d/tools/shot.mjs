// The agent's eyes: paints a scene to a PNG and prints how long each layer took.
//   node tools/shot.mjs hut                       the whole picture, 1 pixel per unit
//     --crop 300,200,400,300                             a part: x, y, width, height in units
//     --scale 2                                          pixels per unit; for a real closer look and for a large file
//     --only sea                                         one layer alone on a checkerboard
//     --sheet                                            every layer side by side
//     --width 800                                        width of the PNG (of each layer in a sheet, 480 by default)
//     --out FILE                                         default: .local/<scene>.png
//     --on HOST                                          paints on another machine over SSH and brings the PNG back
// .local/eye.json, such as { "host": "workstation" }, names the machine for each call without --on. --on here paints on this one.
// The browser in CHROME paints. Without it, that is Chrome or Edge of Windows in WSL, and the Chromium of Playwright on other systems.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { engine, project } from './project.mjs';
import { serve } from './serve.mjs';

const { values: options, positionals: [scene] } = parseArgs({
  allowPositionals: true,
  options: {
    crop: { type: 'string' }, scale: { type: 'string', default: '1' }, only: { type: 'string' }, sheet: { type: 'boolean', default: false },
    width: { type: 'string' }, out: { type: 'string' }, on: { type: 'string' },
  },
});
if (!scene) throw new Error('Name a scene: node tools/shot.mjs hut');
const home = join(project, 'scenes', scene);
if (!existsSync(join(home, 'scene.js'))) throw new Error(`There is no ${home}/scene.js${existsSync(`${home}.js`) ? '. A scene is a folder with a file for every layer, see the skill paint-2d' : ''}`);
const crop = options.crop?.split(',').map(Number);
if (crop && (crop.length !== 4 || crop.some(Number.isNaN))) throw new Error('--crop is x,y,width,height');
const width = options.width ? Number(options.width) : options.sheet ? 480 : undefined;
const file = resolve(options.out ?? join(project, '.local', `${scene}.png`));
await mkdir(dirname(file), { recursive: true });
const eye = join(project, '.local/eye.json');
const host = options.on ?? (existsSync(eye) ? JSON.parse(readFileSync(eye, 'utf8')).host : 'here');
if (host !== 'here') process.exit(paintOn(host));

/** Copies the engine and the project to the host and paints there with a server that lives only for this shot. Shots of several agents wait for each other. */
function paintOn(host) {
  const folder = '.cache/creative-studio-2d', png = `.local/${randomUUID()}.png`;
  const wanted = { ...options, on: undefined, out: png }, flags = Object.entries(wanted).flatMap(([key, value]) => value === true ? [`--${key}`] : value ? [`--${key}`, value] : []);
  const quoted = [scene, ...flags].map((word) => `'${word.replaceAll("'", "'\\''")}'`).join(' ');
  const script = `cd ${folder}/engine && exec 9>../lock && flock 9 && { [ -d node_modules/three ] || npm install --omit=dev --no-audit --no-fund >&2; } && cd ../project && node ../engine/tools/shot.mjs ${quoted}`;
  const run = (command, ...args) => execFileSync(command, args, { stdio: ['ignore', 'inherit', 'inherit'] });
  try {
    for (const [name, from] of Object.entries({ engine, project })) run('rsync', '-a', '--delete', '--exclude=/node_modules', '--exclude=/.local', '--exclude=/.git', '--mkpath', `${from}/`, `${host}:${folder}/${name}/`);
    run('ssh', host, script);
    run('rsync', '-a', '--remove-source-files', `${host}:${folder}/project/${png}`, file);
    console.log(`Copied to ${file}`);
    return 0;
  } catch (error) {
    if (error.status === undefined) console.error(error.message);
    return 1; // the command has told what is wrong
  }
}

// Only a browser of Windows reaches the graphics card from WSL. The browser of Linux would paint on the processor and stall the machine.
const PATIENCE = 180_000, id = randomUUID();
const windows = !process.env.CHROME && ['Google/Chrome/Application/chrome.exe', 'Microsoft/Edge/Application/msedge.exe'].flatMap((exe) => [`/mnt/c/Program Files/${exe}`, `/mnt/c/Program Files (x86)/${exe}`]).find(existsSync);
const browser = windows || process.env.CHROME || chromium.executablePath();
if (!existsSync(browser)) throw new Error('There is no browser. Run `npx playwright-core install chromium`, or name one in CHROME');

/** A browser profile that no other shot uses now. Profiles stay, because they keep the compiled shaders: the next shot is much faster. */
async function freeProfile() {
  for (let n = 0; ; n++) {
    const taken = await new Promise((done) => createServer().once('error', () => done(true)).listen(`\0llm-2d-shot-${n}`, () => done(false))); // Linux frees this name with the process
    if (!taken) return `llm-2d-shot-${n}`;
  }
}
const profile = windows && await freeProfile(), folder = windows ? `/mnt/c/Windows/Temp/${profile}` : await mkdtemp(join(tmpdir(), 'llm-2d-shot-'));
if (!existsSync(folder)) {
  // Without this Chrome tests at every start whether the Windows password is blank. Ten such failed logons lock the account of the user.
  await mkdir(folder, { recursive: true });
  await writeFile(`${folder}/Local State`, JSON.stringify({ password_manager: { os_password_blank: false, os_password_last_changed: '9223372036854775807' } }));
}
const args = [`--user-data-dir=${windows ? `C:\\Windows\\Temp\\${profile}` : folder}`, '--enable-unsafe-swiftshader', '--force_high_performance_gpu', // a laptop has two graphics cards
  // Chrome on Linux paints on the processor: with less than these flags a picture stays empty without an error. Without the last one it waits for the keyring of the desktop.
  ...windows || process.platform !== 'linux' ? [] : ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan', '--password-store=basic']];

const server = await serve(), q = JSON.stringify({ scene, scale: Number(options.scale), crop, only: options.only, sheet: options.sheet, width });
const answer = fetch(`${server}/shots/${id}`, { signal: AbortSignal.timeout(PATIENCE) });
answer.catch(() => {});
let child;

/** A signal from Linux ends only the stand-in of the browser: Windows would keep the browser itself, and it would hold the profile. */
const stop = () => new Promise((done) => {
  if (!windows) { child?.kill(); return done(); }
  const script = `Get-CimInstance Win32_Process -Filter "Name='${basename(browser)}'" | Where-Object CommandLine -like '*${id}*' | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`;
  spawn('/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe', ['-NoProfile', '-Command', script], { stdio: 'ignore' }).on('close', done);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => stop().then(() => process.exit(1)));

try {
  child = spawn(browser, ['--headless=new', '--no-first-run', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', ...args, `${server}/shot?${new URLSearchParams({ id, q })}`], { stdio: 'ignore', cwd: windows ? '/mnt/c' : undefined });
  const failed = new Promise((_, reject) => { child.on('error', reject); child.on('exit', () => setTimeout(reject, 1000, new Error('The browser closed without a picture'))); });
  failed.catch(() => {});
  const { url, spent, missing, gpu, error } = await (await Promise.race([answer, failed])).json();
  if (error) {
    for (const file of await readdir(home, { recursive: true })) { // the browser does not tell the file and the line of a syntax error, Node does
      if (file.endsWith('.js') && spawnSync(process.execPath, ['--check', join(home, file)], { stdio: ['ignore', 'ignore', 'inherit'] }).status) break;
    }
    throw new Error(error);
  }

  await writeFile(file, Buffer.from(url.split(',')[1], 'base64'));
  console.log(`${spent.map(([layer, ms]) => `${layer} ${ms} ms`).join(', ')}\nTogether ${spent.reduce((sum, [, ms]) => sum + ms, 0)} ms on ${gpu}`);
  if (missing.length) console.log(`Not painted yet, there is no file: ${missing.join(', ')}`);
  console.log(file);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await new Promise((done) => { // the page closes itself and with it the browser
    if (!child || child.exitCode !== null) return done();
    child.on('exit', done);
    setTimeout(() => stop().then(done), 5000);
  });
  if (!windows) await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // its helper processes write a little longer
  process.exit();
}
