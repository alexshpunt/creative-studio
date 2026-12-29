// The package in the real Circus: its watcher, Circus Core, Pi with a model that has fixed answers, and real viewers.
// Run it in a checkout of Circus: node <this file>. The works are the samples that the tests of the viewers use.
const assert = require('node:assert/strict');
const path = require('node:path');
const lib = name => require(path.resolve('checks/lib',name));
const {execFileSync} = require('node:child_process');
const {cpSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {chromium} = lib('browser.cjs');
const {startApp} = lib('real-app.cjs');

const VIEWERS = path.join(__dirname,'../viewers'),WORKS = mkdtempSync(path.join(tmpdir(),'studio-works-')),project = kind => path.join(WORKS,kind);
for (const kind of ['anim','3d','2d','sound']) cpSync(path.join(VIEWERS,kind,'tests/project'),project(kind),{recursive:true});
process.once('exit',() => rmSync(WORKS,{recursive:true,force:true}));
const CHAT_WIDTH = 420;

/** The programs of the package and of its viewers that run now. */
function programs() {
  const own = path.dirname(__dirname) + '/server/';
  return readdirSync('/proc').filter(name => /^\d+$/.test(name)).flatMap(pid => {
    try {
      const [,script = '',...words] = readFileSync(`/proc/${pid}/cmdline`,'utf8').split('\0');
      if (script.startsWith(own)) return [[script.slice(own.length),...words].join(' ').trim()];
      return script.startsWith(VIEWERS) ? ['a viewer'] : [];
    } catch {
      // It ended meanwhile.
      return [];
    }
  });
}
const viewers = () => programs().filter(name => name.startsWith('viewer.mjs')).length;

(async () => {
  // WebView2 lets the page of the app reach this computer, and the browser of the check asks first.
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
    args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-features=LocalNetworkAccessChecks']});
  const circus = await startApp(browser,{packages:[path.dirname(__dirname)]}),{page,app,model,chat} = circus;
  page.setDefaultTimeout(12000);

  let count = 0;
  const failures = [];
  const shot = name => process.env.SHOTS && page.screenshot({path:`${process.env.SHOTS}/${String(++count).padStart(2,'0')}-${name}.png`});
  // The steps after a failed one still show the interface.
  async function step(name, run) {
    try {
      await run();
      console.log('ok  ',name);
    } catch (error) {
      failures.push(name);
      console.error('FAIL',name,error);
      await shot('failed-' + name.replaceAll(' ','-'));
      if (name === 'page') throw error;
      await page.keyboard.press('Escape');
    }
  }
  page.on('console',message => message.type() === 'error' && console.log('page:',message.text().slice(0,300)));
  page.on('pageerror',error => console.log('page:',error.stack.slice(0,600)));

  const rows = page.locator('#sections'),row = name => rows.getByRole('button',{name,exact:true});
  const filter = page.getByPlaceholder('Filter assets…'),views = app.locator('.studio-view').filter({visible:true});
  // The side panel can show a file beside the page.
  const onPage = app.locator('.studio-page .studio-view').filter({visible:true});
  const middle = async (locator, x = .5, y = .5) => {
    const box = await locator.boundingBox();
    return [box.x + box.width * x,box.y + box.height * y];
  };
  const drag = async (from, to) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    await page.mouse.move(...to,{steps:8});
  };
  const find = async name => {
    await filter.fill(name);
    await row(name).first().click();
    await filter.fill('');
  };
  const drawn = async view => {
    await view.locator('iframe').contentFrame().locator('canvas').first().waitFor();
    await page.waitForTimeout(3000);
    assert.equal(await view.locator('.card-empty').count(),0,'the view shows a fault');
  };
  const menu = async name => {
    await app.locator('#chatOptions').click();
    if (name) await app.getByText(name).click();
  };
  const popup = app.locator('.review-thread:visible');
  const comment = async (view, text) => {
    const at = await middle(view,.5,.45);
    await page.mouse.click(...at);
    await popup.locator('[data-act=comment]').click();
    await popup.locator('textarea').fill(text);
    await shot('comment');
    await popup.locator('textarea').press('Enter');
    await popup.waitFor({state:'hidden'});
  };
  const asked = async (text, pictures = 1) => {
    for (let i = 0; i < 40 && !model.asked.some(message => message.includes(text)); i++) await page.waitForTimeout(250);
    const message = model.asked.find(message => message.includes(text));
    assert.ok(message,'the agent did not get: ' + text);
    assert.equal(message.split('[picture]').length - 1,pictures,'wrong count of pictures with: ' + text);
    console.log('asked:',JSON.stringify(message));
  };
  const goBack = async () => {
    await page.getByRole('button',{name:'Back',exact:true}).click();
    await rows.waitFor({state:'hidden'});
  };

  await step('look',() => execFileSync(process.execPath,[path.join(__dirname,'../tools/look.mjs'),process.cwd(),'--check']));
  await step('chat',async () => {
    model.answer('Make a walk','I changed animations/hop.js. See [the walk](animations/steps/slip.js).');
    await page.waitForFunction(() => runner.agents?.on().agents().length);
    await page.evaluate(([title,folder]) => runner.openStored(document.querySelector('iframe').contentWindow,{title,state:{harness:'pi',folder}}),['Walk',project('anim')]);
    await app.locator('#input:visible').waitFor();
    await chat.send('Make a walk');
    await chat.answered('I changed');
  });
  await step('projects',async () => {
    // As the dialog for a new project adds them.
    await page.evaluate(projects => {
      const state = captureSession();
      state.projects.root.children.push(...projects.map(([name,path], at) => ({type:'group',id:'n9' + at,name,path,expanded:true,children:[]})));
      window.captureSession = () => state;
    },[['Animations','anim'],['Models','3d'],['Pictures','2d'],['Sounds','sound']].map(([name,kind]) => [name,project(kind)]));
    await circus.reload();
    await page.getByText('Models',{exact:true}).first().waitFor();
    await shot('projects');
  });
  await step('page',async () => {
    await page.getByRole('button',{name:'Creative Studio'}).first().click();
    await rows.getByText('Models').first().waitFor();
    await shot('page');
  });
  await step('viewer that fails',async () => {
    assert.equal(viewers(),0,'a viewer runs before the user opens a file');
    const server = path.join(VIEWERS,'sound/server.mjs'),source = readFileSync(server);
    writeFileSync(server,"console.error('No sounds here');process.exit(1);");
    try {
      await find('bell');
      await app.locator('.studio-stage .card-empty',{hasText:'No sounds here'}).waitFor();
      await shot('viewer-failed');
    } finally { writeFileSync(server,source); }
    await app.locator('.tab-panes .dismiss').first().click();
    for (let i = 0; i < 40 && viewers(); i++) await page.waitForTimeout(500);
    assert.equal(viewers(),0,'a viewer runs after its tab closed');
  });
  await step('kinds',async () => {
    for (const name of ['stool','hut','bell','hop']) {
      await find(name);
      await drawn(views.first());
      await shot(name);
    }
    assert.equal(viewers(),4);
    // A viewer with a fault of its own shows it.
    await page.waitForTimeout(6000);
    assert.equal(await app.locator('.studio-stage .card-empty').count(),0,'Circus complains about a viewer that answers');
  });
  await step('split',async () => {
    const box = await app.locator('.tab-panes').boundingBox();
    await filter.fill('slip');
    await drag(await middle(row('slip').first()),[box.x + box.width - 40,box.y + box.height / 2]);
    await shot('drag');
    await page.mouse.up();
    await filter.fill('');
    assert.equal(await views.count(),2);
    await drawn(views.last());
    await shot('split');
  });
  await step('draft',async () => {
    await comment(views.last(),'Lift the knee');
    await app.getByRole('button',{name:'Send 1 comment'}).waitFor();
    await shot('draft');
  });
  // The chat that gets the comments can open only now.
  const refuse = isOn => page.evaluate(isOn => {
    const each = run => {for (const {contentWindow:{demo}} of document.querySelectorAll('iframe')) if (demo) run(demo)};
    if (isOn) window.refusing = setInterval(() => each(demo => {
      demo.realWrite ??= demo.write;
      demo.write = () => Promise.reject(new Error('The agent is not there.'));
    }),10);
    else {
      clearInterval(window.refusing);
      each(demo => {if (demo.realWrite) demo.write = demo.realWrite});
    }
  },isOn);
  await step('not sent',async () => {
    await refuse(true);
    await app.getByRole('button',{name:'Send 1 comment'}).click();
    await app.getByRole('button',{name:'Not sent. Try again'}).waitFor();
    await shot('not-sent');
    await refuse(false);
  });
  await step('send',async () => {
    model.answer('Lift the knee','The knee is higher.');
    await app.getByRole('button',{name:'Not sent. Try again'}).click();
    await app.getByRole('button',{name:/^Sent to/}).waitFor();
    await shot('sent');
    await asked('Lift the knee');
  });
  await step('work in a chat',async () => {
    await comment(views.last(),'Slower');
    await app.getByRole('button',{name:'Work in a chat'}).click();
    await shot('chats');
    await app.locator('.pop.show').getByText('Make a walk').click();
    await drawn(views.first());
    await shot('mode');
    const {width} = await app.locator('#chat').boundingBox();
    assert.ok(Math.abs(width - CHAT_WIDTH) < 3,`the chat is ${width} px wide`);
    assert.equal(await rows.getByText('Models').count(),0,'the mode shows another project');
    assert.equal(await views.first().locator('.picture-pin:not(.sent)').count(),1,'the comment did not come along');
  });
  await step('menu of the chat',async () => {
    await menu();
    await shot('menu');
    await app.getByText('Open File in Creative Studio…').click();
    await page.waitForTimeout(500);
    assert.ok(await filter.evaluate(field => field.getRootNode().activeElement === field),'the filter has no cursor');
    // Only Back and the menu end the mode.
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    assert.ok(await rows.isVisible(),'Esc ended the mode');
  });
  let restarted;
  await step('restart',async () => {
    await circus.reload();
    restarted = Date.now();
    await rows.getByText('hop').first().waitFor({state:'attached'});
    await drawn(views.first());
    assert.equal(await views.first().locator('.picture-pin:not(.sent)').count(),1,'the comment did not come back');
    await shot('restart');
  });
  await step('go to a comment',async () => {
    // From the message, also when its file has no tab.
    await app.locator('.pane-tab',{hasText:'slip'}).locator('.dismiss').click();
    await views.first().waitFor({state:'hidden'});
    await app.locator('.annotations [data-click=toggle]').click();
    await app.locator('.annotations .jump-note').first().click();
    await popup.waitFor();
    await shot('go-to-comment');
    await page.keyboard.press('Escape');
    await app.locator('.annotations [data-click=toggle]').click();
  });
  await step('comment in the mode',async () => {
    model.answer('Slower','It is slower now.');
    await comment(views.first(),'Higher');
    await shot('message');
    await app.locator('#input').fill('And this');
    await app.locator('#input').press('Enter');
    await asked('Higher',2);
    await asked('Slower',2);
    await chat.answered('It is slower now.');
    assert.equal(await views.first().locator('.picture-pin:not(.sent)').count(),0,'a sent comment looks as if it waits');
    await shot('answered');
  });
  await step('leave',async () => {
    await menu('Leave Creative Studio');
    await rows.waitFor({state:'hidden'});
    await page.waitForTimeout(500);
    await shot('left');
  });
  await step('menu of a chat in the sidebar',async () => {
    await page.locator('.row[data-id]').filter({hasText:'Make a walk'}).first().click({button:'right'});
    await shot('sidebar-menu');
    await page.getByRole('menuitem',{name:'Work in Creative Studio'}).click();
    await drawn(views.first());
    await goBack();
  });
  await step('menu of a link',async () => {
    await app.locator('#chat .reply').getByText('the walk').first().click({button:'right'});
    await shot('link-menu');
    await app.getByText('Open in Creative Studio').click();
    await drawn(views.first());
    await shot('from-link');
    await goBack();
  });
  await step('file',async () => {
    await app.locator('#chat .reply').getByText('the walk').first().click();
    await drawn(app.locator('#docFiles .studio-view'));
    await comment(app.locator('#docFiles .studio-view'),'Longer steps');
    await app.locator('#docFiles .review-count',{hasText:'1'}).waitFor();
    await shot('file');
  });
  await step('new chat in a project',async () => {
    await page.getByRole('button',{name:'Creative Studio'}).first().click();
    await find('stool');
    await app.getByRole('button',{name:'Work in a chat'}).click();
    await shot('new-chat-menu');
    await app.locator('.pop.show').getByText('New chat in Models').click();
    await app.getByText('What are we working on?').waitFor();
    await drawn(views.first());
    await shot('new-chat');
  });
  await step('several chats',async () => {
    model.answer('Make a run','It runs.');
    await goBack();
    await page.getByRole('button',{name:'Creative Studio'}).first().click();
    await find('hop');
    await app.getByRole('button',{name:'Work in a chat'}).click();
    await app.locator('.pop.show').getByText('New chat in Animations').click();
    await app.getByText('What are we working on?').waitFor();
    await chat.send('Make a run');
    await chat.answered('It runs.');
    await goBack();
    await page.getByRole('button',{name:'Creative Studio'}).first().click();
    // The panel of the new chat shows the other file, and a comment there belongs to this chat.
    await find('wave');
    await drawn(onPage);
    await comment(onPage,'Breathe slower');
    // A comment stays when its tab closes.
    await app.locator('.tab-panes .tab',{hasText:'wave'}).locator('.dismiss').click();
    await find('wave');
    await drawn(onPage);
    assert.equal(await onPage.locator('.picture-pin').count(),1,'the comment went away with its tab');
    await app.getByRole('button',{name:'Send 1 comment'}).click();
    await shot('which-chat');
    model.answer('Breathe slower','It breathes slower.');
    await app.locator('.pop.show').getByText('Make a run').click();
    await app.getByRole('button',{name:'Sent to Make a run'}).waitFor();
    await asked('Breathe slower');
  });
  await step('agent host ends during a send',async () => {
    model.answer('Raise the head','The head is up.');
    await comment(onPage,'Raise the head');
    circus.killHost();
    await app.getByRole('button',{name:'Send 1 comment'}).click();
    await app.locator('.pop.show').getByText('Make a run').click();
    const sent = app.getByRole('button',{name:/^Sent to/}),again = app.getByRole('button',{name:'Not sent. Try again'});
    for (let i = 0; i < 5; i++) {
      await sent.or(again).waitFor({timeout:40000});
      await shot('host-ended');
      if (await sent.isVisible()) break;
      console.log('not sent, once more');
      await page.waitForTimeout(3000);
      await again.click();
      await app.locator('.pop.show').getByText('Make a run').click();
    }
    await asked('Raise the head');
    await sent.click();
    await chat.answered('The head is up.');
    assert.equal(await app.locator('#chat .bubble',{hasText:'Raise the head'}).count(),1,'the message is there twice');
  });
  await step('side panel',async () => {
    if (await rows.isVisible()) await goBack();
    await page.getByRole('button',{name:'Creative Studio'}).first().click();
    if (!await app.locator('#paneTabs').isVisible()) await app.locator('#actToggle').click();
    await shot('beside');
    const box = await app.locator('#paneTabs').boundingBox();
    await filter.fill('bow');
    await drag(await middle(row('bow').first()),[box.x + box.width / 2,box.y + 20]);
    await shot('drag-to-panel');
    await page.mouse.up();
    await filter.fill('');
    await drawn(app.locator('.studio-tab .studio-view:visible').filter({has:page.locator('iframe[title=bow]')}));
    await shot('in-panel');
    await goBack();
  });
  await step('off',async () => {
    // The window from before the restart said nothing, so Circus keeps its servers for five minutes.
    await page.waitForTimeout(Math.max(0,restarted + 315000 - Date.now()));
    assert.ok(viewers() > 0,'no viewer runs for the open files');
    await page.keyboard.press('Control+,');
    await rows.getByRole('button',{name:'Extensions'}).click();
    await app.locator('[data-extension=creative-studio]').uncheck();
    await page.getByRole('button',{name:'Creative Studio'}).waitFor({state:'detached'});
    await shot('off');
    await goBack();
    await shot('after-off');
    assert.equal(await app.locator('.studio-view').count(),0);
    // A program waits some seconds for the next user.
    for (let i = 0; i < 40 && programs().length; i++) await page.waitForTimeout(500);
    assert.deepEqual(programs(),[],'a program still runs');
  });
  await browser.close();
  await circus.close();
  if (failures.length) throw new Error('Failed: ' + failures.join(', '));
  console.log('PASS Creative Studio in Circus');
})().catch(error => {
  console.error(error);
  process.exit(1);
});
