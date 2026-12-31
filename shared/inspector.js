import { scene } from './layers.js';
import { timeline } from './timeline.js';
import { describe, element, tool, toolbar } from './tools.js';

export function inspector(options) {
  const { panel, audio, onSelect, onVisibility, onSeek, onFit, onZoom, onFrame } = options;
  const header = element('div', 'heading'), heading = element('div', 'tree');
  const rows = element('div', 'rows');
  const reset = tool('reset', 'Show all', () => { model.reset(); changed(); });
  heading.append(element('strong', 'title', audio ? 'Tracks' : 'Layers'), reset);
  header.append(heading);
  panel.classList.add('cs-panel');
  panel.replaceChildren(header, rows);
  const controls = toolbar(options, () => selected);
  const views = new Map(), expanded = new Set();
  let model = scene({ layers: [] }), selected = null, track = null, clock, seconds = 0;

  function status() {
    const item = model.items.get(selected);
    const path = item?.path.map(id => model.items.get(id).name) ?? [];
    if (track) path.push(track.name);
    const off = item && !model.visible(selected);
    const absent = item && (seconds < item.start || seconds > item.end);
    if (off) path.push(audio ? 'Muted' : 'Hidden');
    else if (absent) path.push('Out of frame');
    controls.update((model.solo ? 'Solo · ' : '') + path.join(' / '), item && !off && !absent);
  }

  function refresh() {
    for (const item of model.items.values()) {
      const { id, name, parents } = item;
      const { row, eye, solo, toggle, motions, label } = views.get(id);
      const off = !model.visible(id), open = expanded.has(id);
      row.hidden = parents.some(key => !expanded.has(key));
      const chosen = id === selected && !track;
      row.classList.toggle('cs-chosen', chosen);
      label.setAttribute('aria-current', chosen);
      row.classList.toggle('cs-muted', off);
      const action = audio ? (off ? 'Unmute ' : 'Mute ') : (off ? 'Show ' : 'Hide ');
      describe(eye, (model.solo ? 'Exit solo and ' : '') + action + name + ' (V)');
      eye.setAttribute('aria-pressed', !off);
      solo.setAttribute('aria-pressed', model.solo === id);
      describe(solo, (model.solo === id ? 'Exit solo' : 'Solo ' + name) + ' (S)');
      if (toggle) {
        toggle.setAttribute('aria-expanded', open);
        describe(toggle, (open ? 'Collapse ' : 'Expand ') + name);
      }
      for (const [motion, el] of motions) {
        el.hidden = row.hidden || !open;
        el.classList.toggle('cs-chosen', motion === track);
        el.classList.toggle('cs-muted', off);
      }
    }
    reset.hidden = !model.solo && !model.dirty;
    reset.textContent = model.solo ? 'Exit solo' : audio ? 'Unmute all' : 'Show all';
    describe(reset, reset.textContent);
    status();
  }
  function changed() {
    refresh();
    onVisibility?.(model.visible);
  }
  function reveal() {
    const item = model.items.get(selected);
    if (item) for (const parent of item.parents) expanded.add(parent);
    if (track) expanded.add(selected);
    refresh();
    if (item) {
      const view = views.get(selected);
      (view.motions.get(track) ?? view.row).scrollIntoView({ block: 'nearest' });
    }
  }
  function select(id, motion = null) {
    selected = model.items.has(id) ? id : null;
    track = motion;
    reveal();
    onSelect?.(selected);
  }
  function solo(id) {
    if (model.solo === id || (id && !model.items.has(id))) return;
    model.isolate(id);
    if (id) select(id);
    changed();
  }
  function isolate(id) { solo(model.solo === id ? null : id); }
  function toggleEye(id) { model.toggle(id); changed(); }

  function add(item) {
    const { id, name, parents, tracks, children } = item;
    const row = element('div', 'row'), tree = element('div', 'tree');
    row.dataset.id = id;
    row.style.setProperty('--cs-depth', parents.length);
    const eye = tool('eye', name, () => toggleEye(id), audio ? 'audio' : 'eye');
    const single = tool('solo', name, () => isolate(id));
    const label = tool('label', name, () => select(id));
    label.textContent = name;
    tree.append(eye, single, label);
    let toggle;
    if (children.length || (tracks.length && clock)) {
      toggle = tool('toggle', name, () => {
        if (expanded.has(id)) {
          expanded.delete(id);
          if (selected === id) track = null;
        } else expanded.add(id);
        refresh();
      });
      tree.append(toggle);
    }
    row.append(tree);
    if (clock) row.append(clock.lane(item, () => select(id)));
    rows.append(row);
    const motions = new Map();
    views.set(id, { row, eye, solo: single, label, toggle, motions });
    if (!clock) return;
    for (const motion of tracks) {
      const el = element('div', 'row');
      el.dataset.owner = id;
      el.dataset.trackId = motion.id;
      const choose = () => select(id, motion);
      const button = tool('track', name + ' / ' + motion.name, choose);
      button.textContent = motion.name;
      el.append(button, clock.lane(motion, choose));
      rows.append(el);
      motions.set(motion, el);
    }
  }
  function load(data) {
    model = scene(data);
    selected = model.items.has(data.selected) ? data.selected : null;
    if (model.items.has(data.solo)) model.isolate(data.solo);
    track = model.items.get(selected)?.tracks.find(motion => motion.id === data.trackId) ?? null;
    clock?.destroy();
    clock = data.duration > 0 ? timeline(panel, data.duration, onSeek) : null;
    panel.classList.toggle('cs-timed', !!clock);
    header.replaceChildren(heading);
    if (clock) header.append(clock.ruler);
    views.clear();
    expanded.clear();
    rows.replaceChildren();
    for (const item of model.items.values()) add(item);
    reveal();
    clock?.time(seconds);
  }
  function keydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.isContentEditable ||
        event.target.closest?.('input:not([type=range]), textarea, select')) return;
    const key = event.key.toLowerCase();
    const row = event.target.closest?.('.cs-row');
    const id = row?.dataset.id ?? row?.dataset.owner ?? selected;
    if (key === 'escape' && controls.commenting) controls.comment.click();
    else if (key === 'escape' && model.solo) solo(null);
    else if (key === 'escape' && selected) select(null);
    else if (key === 's' && id) isolate(id);
    else if (key === 'v' && id) toggleEye(id);
    else if (key === '0' && onFit) onFit();
    else if (key === 'f' && onFrame && selected) controls.frame.click();
    else if ((key === '+' || key === '=') && onZoom) onZoom(1.25);
    else if (key === '-' && onZoom) onZoom(.8);
    else if ((key === 'arrowup' || key === 'arrowdown') && panel.contains(event.target)) {
      const list = [...rows.querySelectorAll('.cs-row:not([hidden])')];
      const next = list[list.indexOf(row) + (key === 'arrowup' ? -1 : 1)];
      const target = next?.querySelector('.cs-label,.cs-track');
      target?.focus();
      target?.click();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  refresh();
  document.addEventListener('keydown', keydown, true);
  return {
    load, select, solo, zoom: controls.zoom,
    get hidden() { return [...model.muted]; },
    get soloed() { return model.solo; },
    get selected() { return selected; },
    get trackId() { return track?.id; },
    get commenting() { return controls.commenting; },
    visible: id => model.visible(id),
    time(t) {
      const item = model.items.get(selected);
      const present = t => item && t >= item.start && t <= item.end;
      const update = present(seconds) !== present(t);
      seconds = t;
      if (update) status();
      clock?.time(t);
    },
    destroy() {
      document.removeEventListener('keydown', keydown, true);
      clock?.destroy();
      controls.destroy();
      panel.replaceChildren();
    },
  };
}
