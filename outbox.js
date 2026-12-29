// The comments from the page of the studio. They wait there and go to a chat of the project that has the file.
export default function createOutbox(comments,getStore) {
  const targets = new Map();
  const box = {
    /** Runs after each change. */
    changed() {},
    /** Asks the user which chat gets something: pick(chats, done). */
    pick() {},
    /** The comments did not arrive, and still wait. */
    failed() {},
    /** The comments are with the chat. */
    arrived() {},
    /** The place for the comments of a project, see createTarget() in comments.js. */
    targetOf(folder) {
      if (!targets.has(folder)) targets.set(folder,comments.createTarget({name:'draft',changed:() => box.changed(),send:mark => deliver(folder,[mark])}));
      return targets.get(folder);
    },
    count:folder => targets.get(folder)?.marks().length ?? 0,
    send:folder => deliver(folder,targets.get(folder).marks()),
    /** Takes the comments on one file out, for the message of a chat. */
    take(folder, path) {
      const target = targets.get(folder),marks = target?.marks().filter(({artifact}) => artifact === path) ?? [];
      for (const mark of marks) target.remove(mark);
      return marks;
    }
  };
  function deliver(folder, marks) {
    const store = getStore(),chats = store.chatsIn(folder),target = targets.get(folder),text = target.text(marks);
    // Until they arrive, the button for them stays.
    target.wait(marks);
    const go = async chat => {
      try {
        await store.write(chat,text);
      } catch (error) {
        return box.failed(error);
      }
      target.sent(marks);
      box.arrived(chat);
    };
    if (chats.length === 1) go(chats[0].id);
    else box.pick(folder,go);
  }
  return box;
}
