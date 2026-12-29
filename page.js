// The page: the tree of the assets is in the sidebar, and the open files are here in tabs that the user can move and split.
import {icons,pictureOf} from './icons.js';

export default function createPage(circus,{getStore,fileOf,viewOf,sweep,panel,outbox,firstOf}) {
  const {kit} = circus,exists = path => getStore()?.files.some(file => file.path === path);
  // The project of this chat while it works in the studio. The page then shows only its files, and the chat stays.
  // next: the work to show there, {path, comments}.
  let project,next;
  const page = circus.addPage({title:'Creative Studio',rows,choose,opened,closed,besidePanel:true,landing:{
    describe:path => describe(path),
    hint:(...place) => !project && panes.ids().length ? panes.landing.hint(...place) : panel.landing.hint(...place) && {away:panel.landing.hint(...place)},
    join(path,target) {
      if (project) return panel.landing.join(path,target.away);
      if (panel.has(path) && !target.away) panel.release(path);
      panes.landing.join(path,target);
    },
    clearHint:() => panes.landing.clearHint()
  }});
  const {view,head} = page;
  view.classList.add('studio-page');
  const workButton = document.createElement('button');
  Object.assign(workButton,{type:'button',className:'minibtn studio-work',title:'Continue with this file in a chat',innerHTML:`${kit.goto}<span>Work in a chat</span>`,onclick:chooseChat});
  workButton.setAttribute('aria-haspopup','menu');
  const send = document.createElement('button');
  Object.assign(send,{type:'button',className:'minibtn studio-send',hidden:true});
  head.append(send,workButton);
  const empty = Object.assign(document.createElement('div'),{className:'card-empty',textContent:'Choose a file on the left.'});
  view.append(empty);
  let isRestoring = false;
  const describe = path => {
    const {name,tool} = fileOf(path);
    return {icon:icons[tool],name,title:path};
  };
  const panes = kit.panes({box:view,viewOf:path => viewOf(path).root,describe,changed,rooms,
    outside:{hint:(...place) => panel.landing.hint(...place),clearHint:() => panel.landing.clearHint(),join:(path,target) => panel.landing.join(path,target)}});

  function rooms() {
    const back = head.querySelector('.page-back'),{left,right} = view.getBoundingClientRect();
    const first = [...head.children].find(element => element !== back && element.checkVisibility());
    return {left:back.checkVisibility() ? back.getBoundingClientRect().right - left : 0,right:first ? right - first.getBoundingClientRect().left : 0};
  }
  function changed() {
    const active = panes.active();
    empty.hidden = !!active;
    workButton.hidden = !active;
    paintSend();
    if (!isRestoring) getStore()?.layout.set(panes.snapshot());
    if (active) viewOf(active).shown();
    sweep();
    page.update();
  }
  // The comments go to the chat of the project of the file in front.
  let arrived;
  function paintSend() {
    const active = panes.active(),folder = active && fileOf(active).folder,count = folder ? outbox.count(folder) : 0;
    send.hidden = !count && !arrived;
    if (count) {
      Object.assign(send,{title:`Send the comments to a chat of ${getStore().nameOf(folder)}`,onclick:() => outbox.send(folder)});
      send.textContent = `Send ${count} comment${count > 1 ? 's' : ''}`;
    } else if (arrived) {
      const {chat,name} = arrived;
      Object.assign(send,{textContent:`Sent to ${name}`,title:'Go to this chat',onclick:() => getStore().work(chat,active)});
    }
    if (isRestoring) return;
    panes.paint();
  }
  outbox.changed = () => {
    arrived = undefined;
    paintSend();
  };
  outbox.failed = ({message}) => {
    paintSend();
    Object.assign(send,{textContent:'Not sent. Try again',title:message});
    panes.paint();
  };
  outbox.arrived = chat => {
    const mine = arrived = {chat,name:getStore().describe(chat).name};
    paintSend();
    setTimeout(() => {
      if (arrived !== mine) return;
      arrived = undefined;
      paintSend();
    },6000);
  };
  outbox.pick = (folder,done) => pickChat(folder,send.hidden ? workButton : send,done);
  /** The chat works in the studio: on this file, or on the one from before. */
  function work(path, comments = []) {
    const store = getStore(),folder = path ? fileOf(path).folder : store.projectOf(circus.chat.id);
    page.keepChat(true);
    project = folder;
    next = {path:path ?? panel.any(folder) ?? firstOf(folder),comments};
    store.mode.set(circus.chat.id,true);
    page.open();
  }
  // The window can show another chat for a while. Then the page comes back, see addPage() of Circus.
  function closed(returns) {
    if (!project) return;
    circus.stretchPanel(false);
    if (returns) return;
    project = undefined;
    page.keepChat(false);
    getStore().mode.set(circus.chat.id,false);
  }
  function showWork() {
    circus.stretchPanel(true);
    if (!next) return;
    const {path,comments} = next;
    next = undefined;
    panel.show(path);
    if (comments.length) panel.give(path,comments);
  }
  function opened() {
    if (project) return showWork();
    isRestoring = true;
    if (!panes.ids().length) panes.restore(getStore()?.layout.get(),path => exists(path) && !panel.has(path));
    isRestoring = false;
    changed();
    panes.paint();
  }
  function choose(path) {
    if (path === undefined) return;
    if (project || panel.has(path)) return panel.show(path);
    panes.show(path);
  }
  function rows() {
    const store = getStore(),files = (store?.files ?? []).filter(({folder}) => !project || folder === project);
    const projects = Map.groupBy(files,({folder}) => folder),active = project ? panel.current() : panes.active();
    return {searches:'Filter assets…',empty:store?.error ? 'The assets did not come: ' + store.error.message : 'There are no assets in your projects yet.',groups:(store?.inOrder([...projects.keys()]) ?? []).map(folder => {
      const group = {id:folder,name:store.nameOf(folder),look:{icon:'Folder'},rows:[]},folders = new Map();
      for (const {path,name,tool,folders:chain} of projects.get(folder)) {
        let home = group;
        for (const folder of chain) {
          if (!folders.has(folder)) {
            const next = {id:folder,name:folder.split('/').at(-1),look:{icon:'Folder'},closed:!active?.startsWith(folder + '/'),rows:[]};
            folders.set(folder,next);
            home.rows.push(next);
          }
          home = folders.get(folder);
        }
        home.rows.push({id:path,name,icon:pictureOf(tool),title:path,search:path,chosen:path === active});
      }
      return group;
    })};
  }
  function chooseChat() {
    const path = panes.active();
    pickChat(fileOf(path).folder,workButton,chat => go(chat,path));
  }
  function pickChat(folder,anchor,done) {
    const store = getStore(),here = circus.chat.id,start = store.starterOf(folder);
    const chats = store.chatsIn(folder).sort((a,b) => (b.id === here) - (a.id === here));
    const items = [...chats.map(({id,name,icon}) => ({id,name,lead:icon})),...start ? [{id:'new',name:`New chat in ${store.nameOf(folder)}`,lead:kit.icon('newChat')}] : []];
    kit.menu({anchor,items,align:'end',onPick:({id}) => done(id === 'new' ? start() : id)});
  }
  /** The chat goes on with the file in the studio, and takes the comments that wait. */
  function go(chat,path) {
    const comments = outbox.take(fileOf(path).folder,path);
    if (chat === circus.chat.id) return work(path,comments);
    panes.take(path);
    page.close();
    getStore().work(chat,path,comments);
  }
  return {page,panes,describe,work,works:() => !!project,isIn:path => panes.ids().includes(path)};
}
