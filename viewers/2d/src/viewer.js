// The viewer of the user: the picture, its scenes and layers, and a pin to point at a place. What it shows goes to /state for the agent.
import { PictureRenderer } from '../core/render.js';
import { loadScene, scenesOnDisk } from '../core/scene.js';
import { connect } from './annotations.js';
import { listen } from './events.js';

const [stage, pin, scenes, layers, zoomButton, busy, problem] = ['stage', 'pin', 'scenes', 'layers', 'zoom', 'busy', 'error'].map((id) => document.getElementById(id));
const EYE = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 8C3 5.2 5.3 3.8 8 3.8S13 5.2 14.5 8C13 10.8 10.7 12.2 8 12.2S3 10.8 1.5 8Z"/><circle cx="8" cy="8" r="2"/></svg>';
const ROOM = 16, DETAIL = 1.5; // px around the picture; pixels per unit, so that a closer look still shows something new
const CLICK = 4;               // px: a press that moves less is a click

// An app can show this page as /?studio#NAME. It has its own list of files, and it alone changes the open one.
const inStudio = new URLSearchParams(location.search).has('studio');
document.documentElement.toggleAttribute('data-studio', inStudio);

let name = decodeURIComponent(location.hash.slice(1)), wanted = name, art = null, version = Date.now(), loading = 0;
const kept = JSON.parse(sessionStorage.getItem('view') ?? '{}'), saved = kept.name === name ? kept : {}; // survives the reload after a change of core/ or kit/
let renderer = null, hidden = new Set(), only = null, point = saved.point ?? null, view = saved.view ?? null; // view: { corner, zoom } in units and CSS px; null fits the picture

// The view

function fitted() {
  const { innerWidth: w, innerHeight: h } = window, [width, height] = art.size, side = w > 900 ? scenes.offsetWidth + 2 * ROOM : ROOM;
  const zoom = Math.min((w - 2 * side) / width, (h - 2 * ROOM) / height);
  return { zoom, corner: [(width - w / zoom) / 2, (height - h / zoom) / 2] };
}
const current = () => view ?? fitted();
const toPicture = (x, y) => { const { corner, zoom } = current(); return [corner[0] + x / zoom, corner[1] + y / zoom]; };

function paint(shot) {
  const { corner, zoom } = current(), density = devicePixelRatio;
  return renderer.show(shot ?? { width: Math.round(innerWidth * density), height: Math.round(innerHeight * density), corner, zoom: zoom * density, only });
}
let queued = 0;
function draw() {
  cancelAnimationFrame(queued);
  queued = requestAnimationFrame(() => {
    if (!art) return;
    const { corner, zoom } = current();
    paint();
    zoomButton.textContent = `${art.size.join(' × ')}  ·  ${Math.round(zoom * 100)} %`;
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
  sessionStorage.setItem('view', JSON.stringify({ name, view, point }));
  clearTimeout(reporting);
  reporting = setTimeout(() => {
    const state = { scene: name, gpu: renderer?.gpuName, error: problem.hidden ? null : problem.textContent };
    if (art) { // there is none when the first scene is broken
      const [left, top] = toPicture(0, 0).map(Math.round), [right, bottom] = toPicture(innerWidth, innerHeight).map(Math.round);
      Object.assign(state, { size: art.size, pin: point?.map(Math.round) ?? null, zoom: Number(current().zoom.toFixed(3)), view: { left, top, right, bottom }, hidden: [...hidden], only });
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
    if (changed) { hidden = new Set(); only = null; }
    [name, art] = [next, painted];
    if (only && !art.layers.some((layer) => layer.name === only)) only = null;
    if (hidden.size) await renderer.compose({ hidden, progress });
    location.replace(`#${name}`);
    document.title = `${name} · llm-2d`;
    complain(null);
  } catch (error) {
    if (ticket === loading) complain(error);
  }
  if (ticket !== loading) return;
  busy.hidden = true;
  list();
  draw();
  if (art) studio?.ready();
}

async function list() {
  const names = Object.keys(await scenesOnDisk());
  scenes.replaceChildren(...names.map((each) => {
    const button = Object.assign(document.createElement('button'), { textContent: each, title: `scenes/${each}/`, onclick: () => open(each) });
    if (each === name) button.setAttribute('aria-current', 'page');
    return button;
  }));
  const focused = document.activeElement?.dataset.key;
  const planned = (art?.missing ?? []).map((each) => Object.assign(document.createElement('div'), { className: 'item layer planned', textContent: each, title: 'Not painted yet' }));
  layers.replaceChildren(...planned.toReversed(), ...(art?.layers ?? []).toReversed().map(row)); // the front one is on top, as in any paint program
  if (focused) layers.querySelector(`[data-key="${focused}"]`)?.focus();
  return names;
}

function row(layer) {
  const el = document.createElement('div'), off = hidden.has(layer.name) || !layer.visible;
  const eye = Object.assign(document.createElement('button'), { className: 'eye', innerHTML: EYE, disabled: !layer.visible });
  const label = Object.assign(document.createElement('button'), { className: 'name', textContent: layer.name });
  el.className = 'item layer';
  el.toggleAttribute('data-off', off);
  eye.dataset.key = `eye ${layer.name}`;
  label.dataset.key = layer.name;
  eye.title = layer.visible ? `${off ? 'Show' : 'Hide'} ${layer.name}` : 'A helper: other layers read it';
  eye.setAttribute('aria-label', eye.title);
  label.title = only === layer.name ? 'Show the whole picture (Esc)' : `Show ${layer.name} alone`;
  label.setAttribute('aria-pressed', only === layer.name);
  label.onclick = () => { only = only === layer.name ? null : layer.name; list(); draw(); };
  eye.onclick = async () => {
    if (hidden.has(layer.name)) hidden.delete(layer.name); else hidden.add(layer.name);
    list();
    await renderer.compose({ hidden, progress }).catch(complain);
    busy.hidden = true;
    draw();
  };
  el.append(eye, label);
  return el;
}

// Pointer and keys

let press = null;
stage.onpointerdown = (e) => { stage.setPointerCapture(e.pointerId); press = { x: e.clientX, y: e.clientY, ...current(), moved: false }; };
stage.onpointermove = (e) => {
  if (!press) return;
  const dx = e.clientX - press.x, dy = e.clientY - press.y;
  if (!press.moved && Math.hypot(dx, dy) > CLICK) { press.moved = true; studio?.turned(); }
  if (!press.moved) return;
  view = { zoom: press.zoom, corner: [press.corner[0] - dx / press.zoom, press.corner[1] - dy / press.zoom] };
  draw();
};
stage.onpointerup = (e) => {
  if (press && !press.moved && art && studio) studio.click(e.clientX, e.clientY);
  else if (press && !press.moved && art) {
    const [x, y] = toPicture(e.clientX, e.clientY), inside = x >= 0 && y >= 0 && x <= art.size[0] && y <= art.size[1];
    point = inside ? [x, y] : null;
    draw();
  }
  press = null;
};
stage.onpointercancel = () => { press = null; };
stage.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!art) return;
  studio?.turned();
  const at = toPicture(e.clientX, e.clientY), zoom = Math.min(16, Math.max(0.1, current().zoom * Math.exp(-e.deltaY * 0.0015)));
  view = { zoom, corner: [at[0] - e.clientX / zoom, at[1] - e.clientY / zoom] };
  draw();
}, { passive: false });

function flipZoom() {
  if (!art) return;
  const middle = toPicture(innerWidth / 2, innerHeight / 2);
  view = view ? null : { zoom: 1, corner: [middle[0] - innerWidth / 2, middle[1] - innerHeight / 2] };
  draw();
}
zoomButton.onclick = flipZoom;
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '0') flipZoom();
  if (e.key === 'Escape') { if (only) { only = null; list(); } else point = null; draw(); }
});
addEventListener('resize', draw);
addEventListener('hashchange', () => { const next = decodeURIComponent(location.hash.slice(1)); if (next !== wanted) open(next); });

// Comments of the studio. A click makes one there, so the pin of this page is only for the viewer alone.
function goTo(place) {
  view = place.view;
  only = art.layers.some((layer) => layer.name === place.only) ? place.only : null;
  list();
  draw();
}
const studio = inStudio && parent !== window ? await connect({ stage, picture: () => art, current, goTo, shown: () => ({ view, hidden: [...hidden], only }), paint }).catch(complain) : null;
if (studio) { point = null; stage.title = 'Drag to move, wheel to zoom, click to comment'; }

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
