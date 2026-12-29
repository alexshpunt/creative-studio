// The half in the window: the button next to the Inbox, the row in the menu of a chat, the works of all projects of the
// sidebar, and what the chats remember.
import {icons} from './icons.js';

export default function startStudio({addButton,openPage,openServer,toChats,chats,storage}) {
  const viewers = new Map();
  let works = {home:'',projects:{},files:[]},asked,source,error,target;

  const button = addButton({name:'Creative Studio',icon:icons.studio,press() {
    follow();
    openPage();
  }});
  button.update({title:'Creative Studio'});

  // The viewers run on this computer, so they show only what is here.
  const folderOf = place => place && !place.machine ? place.folder : undefined;
  const chatFolder = chat => folderOf(chats.describe(chat)?.place);
  /** Asks for the works again when the sidebar has other folders. */
  function follow() {
    const folders = [...new Set([...chats.projects().map(({place}) => folderOf(place)),...chats.list().map(chatFolder)])].filter(Boolean).sort();
    if (!openServer || !folders.length || JSON.stringify(folders) === asked) return;
    asked = JSON.stringify(folders);
    source?.close();
    source = readWorks(folders);
  }
  function readWorks(folders) {
    let events;
    const server = openServer('assets',(address, failed) => {
      events?.close();
      error = failed;
      if (failed) return toChats(store);
      events = new EventSource(address);
      // It comes back by itself after a break, but not after a refusal.
      events.onerror = () => {
        if (events.readyState !== EventSource.CLOSED) return;
        error = new Error('the program for the list does not answer.');
        toChats(store);
      };
      events.onmessage = ({data}) => {
        works = JSON.parse(data);
        toChats(store);
      };
    },folders);
    return {close() {
      events?.close();
      server.close();
    }};
  }

  const showsWorks = folder => ({place}) => folderOf(place) && works.projects[place.folder] === folder;
  const projectWith = folder => chats.projects().find(showsWorks(folder));
  const store = {
    get files() {return works.files},
    /** Why the works are not there. */
    get error() {return error},
    /** The way of the studio to write a path: from the home folder. */
    shorten:path => works.home && path.startsWith(works.home + '/') ? '~' + path.slice(works.home.length) : path,
    layout:{get:() => storage.get('layout'),set:value => storage.set('layout',value)},
    /** The work that the user saw last in the studio of a project: {path, time}. */
    last:{get:folder => storage.get('last')?.[folder],set:(folder, path) => storage.set('last',{...storage.get('last'),[folder]:{path,time:Date.now()}})},
    /** Whether a chat works in the studio. */
    mode:{
      get:chat => !!storage.get('mode')?.includes(chat),
      set(chat, isOn) {
        const others = (storage.get('mode') ?? []).filter(id => id !== chat && chats.describe(id));
        storage.set('mode',isOn ? [...others,chat] : others);
      }
    },
    /** The folder of the project with works that a chat belongs to. */
    projectOf(chat) {
      const folder = works.projects[chatFolder(chat)];
      return works.files.some(file => file.folder === folder) ? folder : undefined;
    },
    nameOf:folder => projectWith(folder)?.name ?? folder.split('/').at(-1),
    /** The folders of projects in the order of the sidebar, and then those that are no project there. */
    inOrder(folders) {
      const projects = chats.projects(),places = new Map(folders.map(folder => [folder,projects.findIndex(showsWorks(folder))]));
      return [...places].sort(([,a],[,b]) => (a < 0) - (b < 0) || a - b).map(([folder]) => folder);
    },
    /** The chats of a project: [{id, name, icon}]. */
    chatsIn:folder => chats.list().filter(chat => store.projectOf(chat) === folder).map(id => ({id,...chats.describe(id)})),
    /** Starts a chat in a project and returns its ID. Nothing for a folder that is no project of the sidebar. */
    starterOf(folder) {
      const project = projectWith(folder);
      return project && (() => chats.startIn(project.id));
    },
    describe:chats.describe,
    write:chats.write,
    /** Runs the viewer of a folder while somebody needs it: run(address, error). Returns the end of this need. */
    needViewer(folder, run) {
      let own = viewers.get(folder);
      if (!own) {
        own = {runs:new Set()};
        viewers.set(folder,own);
        own.server = openServer('viewer',(...answer) => {
          own.answer = answer;
          for (const run of [...own.runs]) run(...answer);
        },[folder]);
      }
      own.runs.add(run);
      if (own.answer) run(...own.answer);
      return () => {
        if (!own.runs.delete(run) || own.runs.size) return;
        own.server.close();
        viewers.delete(folder);
      };
    },
    /** The chat works in the studio: on this work, or on the last one of its project. comments: go into its message. */
    async work(chat, path, comments = []) {
      target = {chat,path,comments};
      await chats.open(chat);
      toChats(store);
    },
    takeTarget(chat) {
      if (target?.chat !== chat) return;
      const own = target;
      target = undefined;
      return own;
    }
  };
  chats.addMenuRow(chat => store.projectOf(chat) && {name:'Work in Creative Studio',icon:icons.studio,run:() => store.work(chat)});
  chats.watch(follow);
  follow();
  toChats(store);
}
