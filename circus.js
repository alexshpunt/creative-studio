// Creative Studio: animations, 3D models, pictures and sounds that scripts make. A page shows all of them without an
// agent. A chat can also work in the studio: the sidebar has the files of its project, and the wide side panel shows them.
// Files shows a script as what it makes.
import {icons} from './icons.js';
import createOutbox from './outbox.js';
import createPage from './page.js';
import styles from './styles.js';
import {createView,pictureOf} from './viewer.js';

export default function showStudio(circus) {
  let store;
  const getStore = () => store;
  circus.addStyles(styles);
  // The works by their paths, also those that are gone: a tab of one can still be open.
  const known = new Map();
  const fileOf = path => known.get(path);
  /** The work that a path in the chat or in Files belongs to. isMain: only the main script of a work. */
  function workAt(path, isMain) {
    if (!store) return;
    const full = store.shorten(/^[~/]/.test(path) ? path : `${circus.chat.folder}/${path}`),short = store.shorten(full);
    return store.files.find(file => isMain ? file.path === short : file.files.includes(short));
  }

  // A tab from before a restart is there before the window half.
  const early = new Set();
  function needViewer(folder, run) {
    if (store) return store.needViewer(folder,run);
    let leave = () => early.delete(start);
    const start = () => {leave = store.needViewer(folder,run)};
    early.add(start);
    return () => leave();
  }

  const comments = circus.addComments({knows:({artifact}) => !!fileOf(artifact),picture:([mark]) => pictureOf(mark,fileOf(mark.artifact)),open(path) {
    if (!page.isIn(path)) panel.show(path);
    return views.get(path)?.view;
  }});
  const outbox = createOutbox(comments,getStore);

  // A file has one view in a chat. On the page its comments wait for the chat of the project, and in the side panel they
  // go into the message of this chat.
  const views = new Map(),tabs = new Map();
  function viewOf(path, onPage) {
    const old = views.get(path),file = fileOf(path);
    if (old?.onPage === onPage) return old.view;
    old?.view.remove();
    const view = createView({comments,kit:circus.kit},file,{
      need:run => needViewer(file.folder,run),
      into:onPage ? outbox.targetOf(file.folder) : undefined,
      show() {
        if (view.root.checkVisibility()) return true;
        if (tabs.get(path)?.isOpen()) tabs.get(path).open();
        else if (page.isIn(path)) page.panes.show(path);
        return true;
      },
      isShown:() => view.root.checkVisibility()
    });
    views.set(path,{view,onPage});
    return view;
  }
  const kinds = Object.fromEntries(['anim','3d','2d','sound'].map(tool => [tool,circus.addTabs({name:'Creative Studio',icon:icons[tool],reopen(file) {
    known.set(file.path,file);
    panel.show(file.path);
  }})]));
  const landing = kinds.anim.landing(path => panel.show(path)) ?? {hint() {},clearHint() {},join() {}};
  /** Ends the views of closed tabs, so that their viewers can stop. Their comments stay. */
  function sweep() {
    for (const [path,{view,onPage}] of [...views]) if (!(onPage ? page.isIn(path) : panel.has(path))) {
      view.remove();
      views.delete(path);
    }
  }
  // A tab closed, or another one came to the front.
  const seen = new ResizeObserver(() => {
    sweep();
    page.page.update();
  });
  const panel = {
    landing,
    has:path => !!tabs.get(path)?.isOpen(),
    /** The file that the user sees in the side panel. */
    current:() => [...tabs].find(([,tab]) => tab.isOpen() && tab.isCurrent())?.[0],
    /** An open file of a project, first the one that the user sees. */
    any(folder) {
      const open = [...tabs].filter(([path,tab]) => tab.isOpen() && fileOf(path).folder === folder);
      return (open.find(([,tab]) => tab.isCurrent()) ?? open[0])?.[0];
    },
    show(path) {
      const file = fileOf(path);
      if (!tabs.has(path)) {
        tabs.set(path,kinds[file.tool].create({label:file.name,again:() => panel.show(path),state:() => file}));
        // The view has comments of its own, so the tab gets none from Circus.
        tabs.get(path).box.classList.add('takes-comments','studio-tab');
        seen.observe(tabs.get(path).box);
      }
      if (page.isIn(path)) page.panes.take(path);
      const tab = tabs.get(path),view = viewOf(path,false);
      tab.open();
      if (view.root.parentElement !== tab.box) tab.box.append(view.root);
      view.root.hidden = false;
      view.shown();
      store?.last.set(file.folder,path);
    },
    give(path, marks) {
      const {notes,adopt} = viewOf(path,false);
      for (const mark of marks) notes.documents.commit(mark);
      adopt();
      notes.sync();
    },
    release(path) { tabs.get(path).close(); }
  };
  /**
   * What the user wants to see first in a project: the work that the agent named last in this chat, else the one that
   * changed after the user was here, else the one that the user saw last.
   */
  function firstOf(folder) {
    const text = [...document.querySelectorAll('.reply')].map(reply => reply.textContent).join('\n');
    const files = store.files.filter(file => file.folder === folder),last = store.last.get(folder);
    const named = files.map(({path}) => ({path,at:text.lastIndexOf(path.split('/').slice(-2).join('/'))})).filter(({at}) => at >= 0).sort((a,b) => b.at - a.at)[0];
    const [newest] = files.toSorted((a,b) => b.changed - a.changed);
    if (named) return named.path;
    return last && newest.changed < last.time && files.some(({path}) => path === last.path) ? last.path : newest.path;
  }
  const page = createPage(circus,{getStore,fileOf,viewOf:path => viewOf(path,true),sweep,panel,outbox,firstOf});

  const project = () => store?.projectOf(circus.chat.id);
  circus.fromWindow(value => {
    store = value;
    for (const file of store.files) known.set(file.path,file);
    for (const start of early) start();
    early.clear();
    page.page.update();
    const target = store.takeTarget(circus.chat.id);
    if (target) page.work(target.path,target.comments);
    // First Circus brings back the tabs from before the restart, so the chat shows what the user saw last.
    else setTimeout(() => {
      if (!page.works() && store.mode.get(circus.chat.id) && project()) page.work();
    });
  });

  // A new chat has no folder yet.
  circus.addMenuRows(() => page.works() || project() ? [
    page.works() ? {name:'Leave Creative Studio',run:page.page.close} : {name:'Work in Creative Studio',run:() => page.work()},
    {name:'Open File in Creative Studio…',run() {
      if (!page.works()) page.work();
      page.page.search();
    }}
  ] : []);
  circus.addFileMenuRow(path => workAt(path) && {name:'Open in Creative Studio',icon:icons.studio,run:() => page.work(workAt(path).path)});
  // A script in Files shows what it makes.
  const inFiles = new Set();
  circus.addFileKind({picks:false,matches:path => !!workAt(path,true),draw(box,{path,review}) {
    for (const view of inFiles) if (!view.root.isConnected) {
      view.remove();
      inFiles.delete(view);
    }
    box.classList.add('studio-file');
    const file = workAt(path,true);
    const view = createView({comments,kit:circus.kit},file,{need:run => needViewer(file.folder,run),show:() => true,isShown:() => box.checkVisibility(),review});
    inFiles.add(view);
    box.replaceChildren(view.root);
    return {places:view.places,refresh:view.paint};
  }});
}
