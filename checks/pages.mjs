// Many pages of each viewer at the same time, as in Circus with several chats: CHROME=<browser> node checks/pages.mjs
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {appendFile,cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {chromium} from 'playwright-core';

/** A browser opens only six connections to one address at a time. */
const PAGES = 8,PATIENCE = 60000,PORT = 4790;
const WORKS = {anim:'animations/hop.js','3d':'scenes/stool.js','2d':'scenes/hut/scene.js',sound:'sounds/effects/bell.js'};
const viewers = join(import.meta.dirname,'../viewers'),home = await mkdtemp(join(tmpdir(),'studio-pages-')),failures = [];
// Chrome on Linux draws on the processor only with these flags. A viewer draws less for a program than for a person.
const browser = await chromium.launch({executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--enable-unsafe-webgpu',
  '--enable-features=Vulkan','--use-vulkan=swiftshader','--use-angle=vulkan','--disable-blink-features=AutomationControlled']});

for (const [at,[kind,work]] of Object.entries(WORKS).entries()) {
  const project = join(home,kind),port = PORT + at,address = `http://localhost:${port}`;
  await cp(join(viewers,kind,'tests/project'),project,{recursive:true});
  const start = async () => {
    const server = spawn(process.execPath,[join(viewers,kind,'server.mjs')],{cwd:project,env:{...process.env,PORT:port},stdio:['ignore','pipe','inherit']});
    await once(server.stdout,'data');
    return server;
  };
  let server = await start();
  const context = await browser.newContext({viewport:{width:500,height:400}}),pages = [];
  /** Waits until each page asked for this file again. */
  const loaded = async (name, act) => {
    const waits = pages.map((page, i) => page.waitForResponse(answer => new URL(answer.url()).pathname.endsWith(name),{timeout:PATIENCE}).then(() => null,() => i + 1));
    await act();
    const silent = (await Promise.all(waits)).filter(Boolean);
    assert.deepEqual(silent,[],`these pages did not load ${name}`);
  };
  try {
    for (let i = 0; i < PAGES; i++) pages.push(await context.newPage());
    await loaded(work,() => Promise.all(pages.map(page => page.goto(address,{waitUntil:'commit'}))));
    console.log('ok  ',kind,PAGES,'pages open');
    await pause(1000);
    await loaded(work,() => appendFile(join(project,work),'\n// changed\n'));
    console.log('ok  ',kind,'all pages show a change');
    if (kind !== '2d') {
      server.kill();
      await once(server,'exit');
      await pause(1000);
      await loaded('/src/viewer.js',async () => { server = await start(); });
      console.log('ok  ',kind,'all pages come back after a restart of the server');
    }
  } catch (error) {
    failures.push(kind);
    console.error('FAIL',kind,error.message);
  }
  await context.close();
  server.kill();
}
await browser.close();
await rm(home,{recursive:true,force:true});
if (failures.length) throw new Error('Failed: ' + failures.join(', '));
console.log('PASS many pages at the same time');
