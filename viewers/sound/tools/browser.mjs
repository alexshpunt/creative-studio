// A browser and a server of its own for a tool, so that nothing touches the window and the /state of the user.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { chromium } from 'playwright-core';
import { engine } from './project.mjs';

const EDGE = '/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const CMD = '/mnt/c/Windows/System32/cmd.exe';
const FLAGS = ['--force_high_performance_gpu', '--autoplay-policy=no-user-gesture-required', '--mute-audio'];
// Chrome on Linux draws on the processor: with less than these flags the lanes stay empty without an error.
const ON_PROCESSOR = ['--enable-unsafe-swiftshader', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-vulkan=swiftshader', '--use-angle=vulkan'];
// Without this, each start of a new profile tries to log on to Windows with an empty password. Ten tries lock the account.
const NO_LOGON = JSON.stringify({ password_manager: { os_password_blank: false, os_password_last_changed: '9223372036854775807' } });

const said = (stream, pattern) => new Promise((resolve, reject) => {
  const lines = createInterface({ input: stream });
  lines.on('line', (line) => { const found = line.match(pattern); if (found) resolve(found[0]); });
  lines.on('close', () => reject(new Error(`It ended before it said ${pattern}`)));
});

/** Edge of Windows opens its port on Windows only. WSL reaches it there with mirrored networking, and not with NAT, its default. */
function reachesEdge() {
  if (!existsSync(EDGE)) return false;
  try { return execFileSync('wslinfo', ['--networking-mode'], { encoding: 'utf8' }).trim() === 'mirrored'; } catch { return false; } // an old WSL has no wslinfo and only NAT
}

/** In WSL a Linux browser has no graphics card and draws on the processor, so there it is the browser of Windows, without a window, if WSL reaches it. */
async function openBrowser() {
  if (process.env.CHROME || !reachesEdge()) {
    const browser = await chromium.launch({ executablePath: process.env.CHROME, args: [...FLAGS, ...process.platform === 'linux' ? ON_PROCESSOR : []] });
    return { browser, close: () => browser.close() };
  }
  const local = execFileSync(CMD, ['/c', 'echo %LOCALAPPDATA%'], { cwd: '/mnt/c', encoding: 'utf8' }).trim();
  const profile = `${local}\\LlmSound\\look-${process.pid}`, folder = execFileSync('wslpath', ['-u', profile], { encoding: 'utf8' }).trim();
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'Local State'), NO_LOGON);
  const edge = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', `--user-data-dir=${profile}`, ...FLAGS], { cwd: '/mnt/c', stdio: ['ignore', 'ignore', 'pipe'] });
  const gone = new Promise((resolve) => { edge.on('exit', resolve); });
  const browser = await chromium.connectOverCDP(await said(edge.stderr, /ws:\/\/\S+/));
  return {
    browser,
    async close() {
      await (await browser.newBrowserCDPSession()).send('Browser.close').catch(() => {}); // the answer can get lost with the browser
      await gone;
      await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

/** Calls `work(page, address)` and closes everything after it. */
export async function withViewer(viewport, work) {
  const server = spawn('node', [join(engine, 'server.mjs')], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  let opened;
  try {
    const address = await said(server.stdout, /http:\S+/);
    opened = await openBrowser();
    const page = await opened.browser.newPage({ viewport });
    return await work(page, address);
  } finally {
    await opened?.close();
    server.kill();
  }
}
