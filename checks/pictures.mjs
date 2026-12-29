// The tools that make pictures for the agent, each in the sample project of its engine: CHROME=<browser> node checks/pictures.mjs
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {cp,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const PICTURES = [
  ['anim','sheet.mjs','hop'],['2d','shot.mjs','hut'],['2d','shot.mjs','hut','--sheet'],
  ['3d','shot.mjs','stool'],['3d','shot.mjs','stool','--views','front','--grid'],['sound','look.mjs','bell'],
];
const viewers = join(import.meta.dirname,'../viewers'),home = await mkdtemp(join(tmpdir(),'studio-pictures-'));
const failures = [],browser = await chromium.launch({executablePath:process.env.CHROME}),page = await browser.newPage();
// The part of the middle of a picture that has a colour. A tool can also save an empty picture without an error.
const colourOf = picture => page.evaluate(async data => {
  const image = new Image();
  image.src = 'data:image/png;base64,' + data;
  await image.decode();
  const {width,height} = image,pen = new OffscreenCanvas(width,height).getContext('2d');
  pen.drawImage(image,0,0);
  const [left,top,wide,high] = [.3 * width,.15 * height,.65 * width,.65 * height].map(Math.round),dots = pen.getImageData(left,top,wide,high).data;
  let coloured = 0;
  for (let i = 0; i < dots.length; i += 4) if (Math.max(dots[i],dots[i + 1],dots[i + 2]) - Math.min(dots[i],dots[i + 1],dots[i + 2]) > 30) coloured++;
  return coloured / (wide * high);
},picture.toString('base64'));
for (const [at,[kind,tool,name,...options]] of PICTURES.entries()) {
  const words = [tool,name,...options].join(' '),project = join(home,String(at));
  await cp(join(viewers,kind,'tests/project'),project,{recursive:true});
  const {status,stdout,stderr} = spawnSync(process.execPath,[join(viewers,kind,'tools',tool),name,...options],{cwd:project,encoding:'utf8',timeout:240000});
  try {
    assert.equal(status,0,stderr + stdout);
    const picture = await readFile(join(project,'.local',name + '.png'));
    assert.equal(picture.subarray(1,4).toString(),'PNG');
    if (process.env.SHOTS) await writeFile(join(process.env.SHOTS,`${at}-${kind}-${name}.png`),picture);
    const colour = await colourOf(picture);
    assert.ok(colour > .001,`the picture is empty: ${(colour * 100).toFixed(2)} % of it has a colour\n${stdout}${stderr}`);
    console.log('ok  ',kind,words,`${(colour * 100).toFixed(1)} % has a colour`,'\n' + stdout + stderr);
  } catch (error) {
    failures.push(`${kind} ${words}`);
    console.error('FAIL',kind,words,error.message);
  }
}
await browser.close();
await rm(home,{recursive:true,force:true});
if (failures.length) throw new Error('Failed: ' + failures.join(', '));
console.log('PASS the pictures of the tools');
