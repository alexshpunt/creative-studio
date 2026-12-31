// The side panel: the folders and the clips of animations/, as they are on the disk. To drag a row moves the file or the folder,
// and the server corrects the imports. Folders come first, then clips, each by name.

const ICON = {
  panel: '<path d="M2 3h12v10H2zM6 3v10"/>',
  add: '<path d="M14 7V5H8L6.5 3H2v10h5M12 9.5v5M9.5 12h5"/>',
  arrow: '<path d="M6 4l4 4-4 4"/>',
  folder: '<path d="M2 3h4.5L8 5h6v8H2z"/>',
};
const OPENS_AFTER = 600; // ms: a closed folder opens under a dragged row

const icon = (name) => `<svg viewBox="0 0 16 16" aria-hidden="true">${ICON[name]}</svg>`;
const nameOf = (path) => path.split('/').at(-1).replace(/\.js$/, '');
const parentOf = (path) => path.split('/').slice(0, -1).join('/');
const inFolder = (folder, name) => (folder ? `${folder}/${name}` : name);

/** `open(name)` is called when the user chooses a clip, `resized()` when the panel shows or hides. */
export function project(panel, { open, resized }) {
  const saved = JSON.parse(localStorage.getItem('project') ?? '{}');
  const opened = new Set(saved.opened);
  let tree = { folders: [], files: [] }, current = '', shown = saved.shown ?? (innerWidth > 900), busy = false, dragged = null;
  const undo = [];

  panel.innerHTML = `<header><button id="toggle">${icon('panel')}</button><h1>Animations</h1><button id="add" title="New folder" aria-label="New folder">${icon('add')}</button></header>
    <p role="alert" hidden></p><div role="tree" aria-label="Animations"></div>`;
  const [toggle, add, problem, list] = ['#toggle', '#add', 'p', '[role=tree]'].map((s) => panel.querySelector(s));

  const save = () => localStorage.setItem('project', JSON.stringify({ shown, opened: [...opened] }));
  const ancestors = (path) => path.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'));
  const rowOf = (path) => [...list.querySelectorAll('[data-path]')].find((row) => row.dataset.path === path);
  const files = () => [...ordered('')];
  function* ordered(folder) {
    for (const f of tree.folders) if (parentOf(f) === folder) yield* ordered(f);
    for (const f of tree.files) if (parentOf(f) === folder) yield f;
  }

  function complain(error) {
    problem.hidden = !error;
    problem.textContent = error?.message ?? '';
  }
  async function change(what, body) {
    const answer = await fetch(`/clips/${what}`, { method: 'POST', body: JSON.stringify(body) });
    if (!answer.ok) throw new Error(await answer.text());
    complain(null);
  }
  async function move(from, to, { remember = true } = {}) {
    if (from === to) return;
    await change('move', { from, to });
    if (remember) undo.push([to, from]);
    for (const folder of [...opened]) if (`${folder}/`.startsWith(`${from}/`)) { opened.delete(folder); opened.add(to + folder.slice(from.length)); }
    await refresh();
    (rowOf(to) ?? rowOf(parentOf(to)))?.focus();
  }

  // Rows

  function row(path, depth) {
    const isClip = path.endsWith('.js'), el = document.createElement('div');
    el.dataset.path = path;
    el.className = 'row';
    el.tabIndex = 0;
    el.draggable = true;
    el.setAttribute('role', 'treeitem');
    el.style.setProperty('--depth', depth);
    el.innerHTML = `${isClip ? '' : icon('arrow') + icon('folder')}<span></span>`;
    el.lastChild.textContent = nameOf(path);
    el.title = `animations/${path}\nDrag to move, F2 or double click to rename${isClip || !isEmpty(path) ? '' : ', Delete to remove the empty folder'}`;
    el.onclick = (e) => {
      if (e.detail === 2) rename(el);
      else if (isClip) open(nameOf(path));
      else fold(path);
    };
    return el;
  }
  const isEmpty = (folder) => ![...tree.folders, ...tree.files].some((f) => parentOf(f) === folder);
  function branch(folder, depth) {
    const at = (list) => list.filter((f) => parentOf(f) === folder);
    const inside = at(tree.folders).map((f) => {
      const el = document.createElement('div');
      el.className = 'folder';
      el.dataset.folder = f;
      el.append(row(f, depth));
      if (opened.has(f)) el.append(...branch(f, depth + 1));
      el.firstChild.setAttribute('aria-expanded', opened.has(f));
      return el;
    });
    inside.push(...at(tree.files).map((f) => row(f, depth)));
    if (!inside.length) {
      const note = document.createElement('p');
      note.className = 'empty';
      note.style.setProperty('--depth', depth);
      note.textContent = folder ? 'Empty. Drag clips here' : 'No clips yet';
      inside.push(note);
    }
    return inside;
  }
  function render() {
    if (busy) return; // a name is being typed or a row is dragged: both render at their end
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.path : null, { scrollTop } = list;
    list.replaceChildren(...branch('', 0));
    list.scrollTop = scrollTop;
    if (focused) rowOf(focused)?.focus({ preventScroll: true });
    mark();
  }
  // The open clip is lit. In a closed folder, the folder is.
  function mark() {
    const path = tree.files.find((f) => nameOf(f) === current) ?? '', holder = ancestors(path).find((folder) => !opened.has(folder));
    for (const el of list.querySelectorAll('.row')) {
      if (el.dataset.path === path) el.setAttribute('aria-current', 'true');
      else el.removeAttribute('aria-current');
      el.toggleAttribute('data-holder', el.dataset.path === holder);
    }
  }
  function fold(folder, value = !opened.has(folder)) {
    if (value) opened.add(folder); else opened.delete(folder);
    save();
    render();
  }
  async function refresh() {
    tree = await (await fetch('/clips')).json();
    for (const folder of [...opened]) if (!tree.folders.includes(folder)) opened.delete(folder);
    save();
    render();
  }

  // Names. Enter or a click outside keeps the new name, Escape the old one.

  function ask(place, name, done) {
    const input = document.createElement('input');
    input.value = name;
    input.setAttribute('aria-label', 'Name');
    input.spellcheck = false;
    busy = true;
    place.replaceWith(input);
    input.focus();
    input.select();
    const row = input.closest('.row');
    row.draggable = false;
    let over = false;
    const finish = async (value) => {
      if (over) return;
      over = true;
      try {
        if (value && value !== name) await done(value);
      } catch (error) {
        complain(error);
        if (document.activeElement === input) { over = false; return; } // he can correct it
      }
      busy = false;
      render();
      rowOf(row.dataset.path)?.focus({ preventScroll: true });
    };
    input.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(input.value.trim());
      if (e.key === 'Escape') { complain(null); finish(null); }
    };
    input.onclick = (e) => e.stopPropagation();
    input.onblur = () => finish(input.value.trim());
  }
  function rename(el) {
    const { path } = el.dataset, end = path.endsWith('.js') ? '.js' : '';
    ask(el.querySelector('span'), nameOf(path), async (value) => {
      const to = inFolder(parentOf(path), value + end);
      await move(path, to);
      el.dataset.path = to;
    });
  }
  add.onclick = () => {
    const el = row('new', 0);
    el.title = '';
    list.prepend(el);
    list.scrollTop = 0;
    ask(el.querySelector('span'), '', async (value) => {
      await change('create', { path: value });
      el.dataset.path = value;
      [...ancestors(value), value].forEach((folder) => opened.add(folder)); // a/b makes both
      await refresh();
    });
  };

  list.onkeydown = async (e) => {
    const { path } = e.target.dataset, isClip = path?.endsWith('.js');
    if (e.ctrlKey || e.metaKey || e.altKey || !path) return;
    if (e.key === 'Enter') e.target.click();
    else if (e.key === 'F2') rename(e.target);
    else if (e.key === 'Delete' && !isClip) await change('remove', { path }).then(refresh).catch(complain);
    else if (!isClip && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) fold(path, e.key === 'ArrowRight');
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  panel.addEventListener('keydown', async (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.code !== 'KeyZ' || e.target.matches('input') || !undo.length) return;
    e.preventDefault();
    await move(...undo.pop(), { remember: false }).catch(complain);
  });

  // Drag and drop. Every row stands for its folder, the rest of the panel for animations/ itself.

  let waiting = null, over = null;
  const targetOf = (el) => {
    const folder = el.closest('.folder')?.dataset.folder ?? '';
    return folder === dragged || `${folder}/`.startsWith(`${dragged}/`) || folder === parentOf(dragged) ? null : folder;
  };
  function light(folder) {
    if (folder === over) return;
    clearTimeout(waiting);
    over = folder;
    for (const el of [panel, ...list.querySelectorAll('.folder')]) el.toggleAttribute('data-drop', folder !== null && (el.dataset.folder ?? '') === folder);
    if (folder && !opened.has(folder)) waiting = setTimeout(() => { opened.add(folder); renderDrag(); }, OPENS_AFTER);
  }
  // A new list would end the drag, so only the folder under the pointer gets its rows.
  function renderDrag() {
    const el = [...list.querySelectorAll('.folder')].find((f) => f.dataset.folder === over);
    if (!el || el.children.length > 1) return;
    el.firstChild.setAttribute('aria-expanded', 'true');
    el.append(...branch(over, Number(el.firstChild.style.getPropertyValue('--depth')) + 1));
  }
  panel.ondragstart = (e) => {
    dragged = e.target.dataset?.path;
    if (!dragged) return;
    busy = true;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', `animations/${dragged}`);
    e.target.toggleAttribute('data-dragged', true);
  };
  panel.ondragover = (e) => {
    if (!dragged) return;
    const folder = targetOf(e.target);
    light(folder);
    if (folder === null) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };
  panel.ondragleave = (e) => { if (!panel.contains(e.relatedTarget)) light(null); };
  panel.ondrop = async (e) => {
    e.preventDefault();
    const from = dragged, folder = targetOf(e.target);
    endDrag();
    if (folder !== null) await move(from, inFolder(folder, from.split('/').at(-1))).catch(complain);
  };
  panel.ondragend = endDrag;
  function endDrag() {
    if (!dragged) return;
    light(null);
    dragged = null;
    busy = false;
    save();
    render();
  }

  function show(value) {
    shown = value;
    panel.toggleAttribute('data-closed', !shown);
    toggle.title = `${shown ? 'Hide' : 'Show'} the animations (B)`;
    toggle.setAttribute('aria-label', toggle.title);
    toggle.setAttribute('aria-expanded', shown);
    save();
  }
  const flip = () => { show(!shown); resized(); };
  toggle.onclick = flip;
  show(shown);

  return {
    refresh,
    toggle: flip,
    /** Pixels that the panel takes from the left of the window. */
    get width() { return shown && innerWidth > 900 ? panel.getBoundingClientRect().right : 0; },
    has: (name) => tree.files.some((f) => nameOf(f) === name),
    get first() { return nameOf(files()[0] ?? ''); },
    /** The path of a clip in animations/. */
    path(name) {
      const found = tree.files.filter((f) => nameOf(f) === name);
      if (found.length > 1) throw new Error(`Several clips have this name: ${found.join(', ')}`);
      if (!found.length) throw new Error('No clip has this name');
      return found[0];
    },
    /** Lights the clip that is on the stage and brings its row into view. */
    select(name) {
      if (name === current) return mark();
      current = name;
      const path = tree.files.find((f) => nameOf(f) === name);
      if (!path) return mark();
      const closed = ancestors(path).filter((folder) => !opened.has(folder));
      closed.forEach((folder) => opened.add(folder));
      save();
      if (closed.length) render(); // a double click needs its row to stay
      else mark();
      rowOf(path)?.scrollIntoView({ block: 'nearest' });
      if (!busy && list.contains(document.activeElement)) rowOf(path)?.focus();
    },
    /** The next clip down (1) or up (-1) the list. Clips in closed folders are left out. */
    next(step) {
      const all = files(), free = (f) => ancestors(f).every((folder) => opened.has(folder));
      let i = all.findIndex((f) => nameOf(f) === current);
      for (let n = 0; n < all.length; n++) {
        i = (i + step + all.length) % all.length;
        if (free(all[i])) return nameOf(all[i]);
      }
      return current;
    },
  };
}
