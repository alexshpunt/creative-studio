// The viewer of the user: the picture, its scenes and layers, and a pin to point at a place. What it shows goes to /state for the agent.
// The tree of the layers and the toolbar are the inspector, which all viewers share.
import { inspector } from '/shared/inspector.js';
import { PictureRenderer } from '../core/render.js';
import { loadScene, scenesOnDisk } from '../core/scene.js';
import { connect } from './annotations.js';
import { listen } from './events.js';

const [room, stage, box, pin, scenes, panel, missing, bar, sizeButton, busy, problem] = ['room', 'stage', 'box', 'pin', 'scenes', 'panel', 'missing', 'bar', 'size', 'busy', 'error'].map((id) => document.getElementById(id));
const ROOM = 16, DETAIL = 1.5; // px around the picture; pixels per unit, so that a closer look still shows something new
const CLICK = 4;               // px: a press that moves less is a click
const ZOOMS = [0.1, 16], FRAME = 0.8; // the smallest and the largest zoom; the part of the room that a framed layer fills
const STEP = 32;               // px that an arrow key moves the picture

// An app can show this page as /?studio#NAME. It has its own list of files, and it alone changes the open one.
const inStudio = new URLSearchParams(location.search).has('studio'), hasComments = inStudio && parent !== window;
document.documentElement.toggleAttribute('data-studio', inStudio);

let name = decodeURIComponent(location.hash.slice(1)), wanted = name, art = null, version = Date.now(), loading = 0;
const viewKey = inStudio ? 'embedded-view' : 'view';
const kept = JSON.parse(sessionStorage.getItem(viewKey) ?? '{}'), saved = kept.name === name ? kept : {}; // survives the reload after a change of core/ or kit/
let renderer = null, area = null, point = saved.point ?? null, view = saved.view ?? null; // view: { corner, zoom } in units and CSS px; null fits the picture. area: what the selected layer paints, [x, y, width, height]

const ui = inspector({
  panel, bar,
  onSelect: mark,
  onVisibility: async () => { await compose(); mark(); },
  onFit: () => { view = null; draw(); },
  onFrame: frame,
  onZoom: (factor) => zoomAt(factor, room.clientWidth / 2, room.clientHeight / 2),
  onComment: hasComments ? (enabled) => stage.toggleAttribute('data-commenting', enabled) : undefined,
});

// The view

function fitted() {
  const { clientWidth: w, clientHeight: h } = room, [width, height] = art.size;
  const left = w > 640 && scenes.offsetWidth ? scenes.offsetWidth + 2 * ROOM : ROOM; // the list of the scenes lies over the picture
  const zoom = Math.max(0.01, Math.min((w - left - ROOM) / width, (h - 2 * ROOM) / height));
  return { zoom, corner: [(width - (w + left - ROOM) / zoom) / 2, (height - h / zoom) / 2] };
}
const current = () => view ?? fitted();
const toPicture = (x, y) => { const { corner, zoom } = current(); return [corner[0] + x / zoom, corner[1] + y / zoom]; };

function paint(shot) {
  const { corner, zoom } = current(), density = devicePixelRatio;
  return renderer.show(shot ?? { width: Math.max(1, Math.round(room.clientWidth * density)), height: Math.max(1, Math.round(room.clientHeight * density)), corner, zoom: zoom * density, only: ui.soloed });
}
let queued = 0;
function draw() {
  cancelAnimationFrame(queued);
  queued = requestAnimationFrame(() => {
    if (!art) return;
    const { corner, zoom } = current();
    paint();
    sizeButton.textContent = art.size.join(' × ');
    ui.zoom(Math.round(zoom * 100));
    box.hidden = !area;
    if (area) { // on whole pixels, so that its thin lines stay sharp
      const [x, y, width, height] = area, [left, right] = [x, x + width].map((at) => Math.round((at - corner[0]) * zoom)), [top, bottom] = [y, y + height].map((at) => Math.round((at - corner[1]) * zoom));
      Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    }
    pin.hidden = !point;
    if (point) {
      pin.style.left = `${(point[0] - corner[0]) * zoom}px`;
      pin.style.top = `${(point[1] - corner[1]) * zoom}px`;
      pin.firstElementChild.textContent = `${Math.round(point[0])}, ${Math.round(point[1])}`;
    }
    studio?.drawn();
    report();
  });
}

let reporting = 0;
function report() {
  sessionStorage.setItem(viewKey, JSON.stringify({ name, view, point }));
  clearTimeout(reporting);
  reporting = setTimeout(() => {
    const state = { scene: name, gpu: renderer?.gpuName, error: problem.hidden ? null : problem.textContent };
    if (art) { // there is none when the first scene is broken
      const [left, top] = toPicture(0, 0).map(Math.round), [right, bottom] = toPicture(room.clientWidth, room.clientHeight).map(Math.round);
      Object.assign(state, { size: art.size, pin: point?.map(Math.round) ?? null, zoom: Number(current().zoom.toFixed(3)), view: { left, top, right, bottom }, hidden: leftOut(), only: ui.soloed, selected: ui.selected });
    }
    fetch('/state', { method: 'POST', body: JSON.stringify(state) });
  }, 200);
}

function complain(error) {
  problem.hidden = !error;
  problem.textContent = error ? [name, error.message].filter(Boolean).join(': ') : '';
  if (error) console.error(error);
  report();
}
const progress = (layer) => { busy.hidden = false; busy.textContent = `Painting ${layer}`; };

// Scenes and layers

async function open(next) {
  wanted = next;
  const ticket = ++loading, changed = next !== name || !art;
  try {
    const scene = await loadScene(next, version);
    if (ticket !== loading) return;
    const painted = await renderer.load(scene, { scale: DETAIL, progress });
    if (ticket !== loading) return;
    if (changed && art) { view = null; point = null; }
    const before = changed ? null : art;
    [name, art] = [next, painted];
    showLayers(before);
    await compose();
    if (ticket !== loading) return;
    location.replace(`#${name}`);
    document.title = `${name} · llm-2d`;
    complain(null);
  } catch (error) {
    if (ticket === loading) complain(error);
  }
  if (ticket !== loading) return;
  busy.hidden = true;
  list();
  if (!art) return;
  mark();
  studio?.ready();
}

// The layers in the inspector

const helpers = () => art.layers.filter(({ visible }) => !visible).map((layer) => layer.name);
/** What the user has hidden. A helper is off by itself. */
const leftOut = () => ui.hidden.filter((id) => art.layers.some((layer) => layer.name === id && layer.visible));

/** Fills the tree. After a change of the file (`before` is the picture until then) the layers keep their eyes, the solo and the selection. */
function showLayers(before) {
  const old = new Map(before?.layers.map((layer) => [layer.name, layer])), eyes = new Set(ui.hidden), kept = (id) => (before && art.layers.some((layer) => layer.name === id) ? id : null);
  const isOff = ({ name: id, visible }) => (old.get(id)?.visible === visible ? eyes.has(id) : !visible);
  ui.load({
    layers: art.layers.toReversed().map(({ name: id, visible }) => ({ id, name: visible ? id : `${id} (helper)` })), // the front one is on top, as in any paint program
    hidden: art.layers.filter(isOff).map((layer) => layer.name), base: helpers(), selected: kept(ui.selected), solo: kept(ui.soloed),
  });
  composed = keyOf(helpers()); // the renderer has just painted it so
}

const keyOf = (names) => [...names].sort().join(' ');
let composed = '';
/** Paints the picture without the layers whose eye is off. A solo shows the layer itself and leaves the picture as it is. */
async function compose() {
  if (keyOf(ui.hidden) === composed) return;
  composed = keyOf(ui.hidden);
  await renderer.compose({ hidden: new Set(ui.hidden), progress }).catch(complain);
  busy.hidden = true;
}

let marking = 0;
/** Puts the frame around the selected layer. */
async function mark() {
  const ticket = ++marking, id = ui.selected, isShown = id !== null && ui.visible(id);
  if (!isShown) area = null;
  draw();
  if (!isShown) return;
  const found = await renderer.bounds(id).catch(complain);
  if (ticket !== marking) return;
  area = found ?? null;
  draw();
}

async function list() {
  const names = Object.keys(await scenesOnDisk());
  scenes.replaceChildren(...names.map((each) => {
    const button = Object.assign(document.createElement('button'), { textContent: each, title: `scenes/${each}/`, onclick: () => open(each) });
    if (each === name) button.setAttribute('aria-current', 'page');
    return button;
  }));
  missing.hidden = !art?.missing.length;
  missing.textContent = `Not painted yet: ${art?.missing.join(', ')}`;
  return names;
}

// Pointer and keys

let press = null;
stage.onpointerdown = (e) => { if (!art) return; stage.setPointerCapture(e.pointerId); press = { x: e.clientX, y: e.clientY, ...current(), moved: false }; };
stage.onpointermove = (e) => {
  if (!press) return;
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (!press.moved && Math.hypot(dx, dy) > CLICK) { press.moved = true; studio?.turned(); }
  if (!press.moved) return;
  view = { zoom: press.zoom, corner: [press.corner[0] - dx / press.zoom, press.corner[1] - dy / press.zoom] };
  draw();
};
stage.onpointerup = (e) => {
  if (press && !press.moved && art) {
    if (ui.commenting) studio?.click(e.clientX, e.clientY);
    else pointAt(toPicture(e.clientX, e.clientY));
  }
  press = null;
};
/** Selects the layer at a place. Without the comments of a studio, the pin tells the agent the place too. */
async function pointAt([x, y]) {
  const picture = art, inside = x >= 0 && y >= 0 && x <= art.size[0] && y <= art.size[1];
  if (!studio) point = inside ? [x, y] : null;
  draw();
  const found = await renderer.pick([x, y], ui.visible).catch(complain);
  if (picture === art) ui.select(found ?? null);
}
stage.onpointercancel = () => { press = null; };
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY);
}, { passive: false });

const within = (zoom) => Math.min(ZOOMS[1], Math.max(ZOOMS[0], zoom));
/** The point of the picture at x, y of the room stays there. */
function zoomAt(factor, x, y) {
  if (!art) return;
  studio?.turned();
  const at = toPicture(x, y), zoom = within(current().zoom * factor);
  view = { zoom, corner: [at[0] - x / zoom, at[1] - y / zoom] };
  draw();
}
/** Moves a layer into the middle, as large as it fits. */
async function frame(id) {
  const picture = art, found = await renderer.bounds(id).catch(complain);
  if (!found || picture !== art) return;
  studio?.turned();
  const [x, y, width, height] = found, { clientWidth: w, clientHeight: h } = room, zoom = within(FRAME * Math.min(w / width, h / height));
  view = { zoom, corner: [x + (width - w / zoom) / 2, y + (height - h / zoom) / 2] };
  draw();
}

function flipZoom() {
  if (!art) return;
  const middle = toPicture(room.clientWidth / 2, room.clientHeight / 2);
  view = view ? null : { zoom: 1, corner: [middle[0] - room.clientWidth / 2, middle[1] - room.clientHeight / 2] };
  draw();
}
sizeButton.onclick = flipZoom;
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
// The inspector has all other keys. This one listens before it: the first Escape leaves the solo, and only the next one takes the pin away.
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !art) return;
  if (e.key === 'Escape' && !ui.soloed) { point = null; draw(); }
  const way = e.shiftKey && !panel.contains(e.target) && ARROWS[e.key];
  if (!way) return;
  e.preventDefault();
  studio?.turned();
  const { zoom, corner } = current();
  view = { zoom, corner: corner.map((side, i) => side + (way[i] * STEP) / zoom) };
  draw();
}, true);
new ResizeObserver(draw).observe(room);
addEventListener('hashchange', () => { const next = decodeURIComponent(location.hash.slice(1)); if (next !== wanted) open(next); });

// Comments of the studio. A click makes one there, so the pin of this page is only for the viewer alone.
function goTo(place) {
  view = place.view;
  ui.solo(art.layers.some((layer) => layer.name === place.only) ? place.only : null);
  draw();
}
const studio = hasComments ? await connect({ stage, picture: () => art, current, goTo, shown: () => ({ view, hidden: leftOut(), only: ui.soloed }), paint }).catch(complain) : null;
if (studio) point = null;

// Changes on the disk. A scene opens itself; everything that scenes share needs a new page.
listen().onmessage = async ({ data }) => {
  const { dir, file } = JSON.parse(data), scene = file.split('/')[0];
  if (dir !== 'scenes') return location.reload();
  version = Date.now();
  if ((await list()).includes(scene) && (!inStudio || scene === wanted)) open(scene); // a folder without scene.js is not a scene yet
};

const names = await list();
try {
  renderer = await PictureRenderer.open(stage);
  renderer.lost.then(() => location.reload());
  if (!names.length) throw new Error('scenes/ has no scene yet');
  open(names.includes(name) ? name : names[0]);
} catch (error) {
  complain(error);
}
