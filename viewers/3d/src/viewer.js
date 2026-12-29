// The window of the user: shows a scene, follows the edits of the agent, and tells the agent what the user looks at and clicks on.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clock } from 'llm-3d';
import { connect } from './annotations.js';
import { drawGuides } from './guides.js';
import { SIDES, compare, faceOf } from './reference.js';
import { FOV, MODES, Stage } from './stage.js';
import { listen } from './events.js';

const $ = (id) => document.getElementById(id);
const FROM = [0.75, 0.42, 1]; // the first view of a scene without a camera of its own
const VIEWS = { quarter: FROM, low: [0.6, 0.05, 1], rear: [-0.75, 0.42, -1] }; // views with perspective; the flat ones are SIDES
const LENS = { reference: 'behind', opacity: 1, compare: false, grid: false, proportions: false, blink: false, region: null }; // what helps to compare the model with its reference
const REFERENCES = ['off', 'behind', 'over'];
const PADS = { Numpad1: ['front', 'back'], Numpad3: ['right', 'left'], Numpad7: ['top', 'bottom'] }; // with Ctrl the opposite side, as in Blender
const TURNED = 1e-3; // radians: a camera that turned more than this left its flat view
const CLICK = 4; // px: a longer way of the pointer is a drag
const REPORT = 400; // ms
const RATE = 60, IDLE_RATE = 30; // frames per second of a moving scene, in front and behind other windows; a turn of the camera has no limit
const BLINK = 700; // ms of the model, and then of the reference
const headless = navigator.webdriver;
const saved = JSON.parse(sessionStorage.getItem('view') ?? '{}');
// An app can show this page as /?studio#NAME. It has its own list of files, and it alone changes the open one.
const inStudio = new URLSearchParams(location.search).has('studio');
document.documentElement.toggleAttribute('data-studio', inStudio);

const stage = new Stage($('stage'), { webgl: new URLSearchParams(location.search).has('webgl') });
await stage.init();
const { camera } = stage;
const controls = new OrbitControls(camera, $('stage'));
Object.assign(controls, { enableDamping: true, dampingFactor: 0.12, zoomToCursor: true });
const marker = new THREE.Box3Helper(new THREE.Box3(), '#ff7a1a');
marker.visible = false;
stage.scene.add(marker);

let scenes = [], name = '', version = Date.now(), picked = null, stale = true, fps = null, counts = { triangles: 0, drawCalls: 0 };
const views = saved.views ?? {};
const refresh = () => { stale = true; };
const lens = { ...LENS, ...saved.lens, compared: null };
stage.lens = lens;

// Scenes

let asked = 0, loading = Promise.resolve();
/** Opens a scene. Loads run one after another, and of those that wait only the last one runs: files often change several at a time, and an old load must not
 * put its picture or its error over a newer one. */
function load(wanted, options) {
  const turn = ++asked;
  return loading = loading.then(() => (turn === asked ? open(wanted, options) : undefined));
}
async function open(wanted, { keepView = true } = {}) {
  if (name && keepView) views[name] = place();
  const fresh = wanted !== name;
  name = wanted;
  location.hash = name;
  for (const button of $('scenes').children) button.setAttribute('aria-current', button.dataset.scene === name);
  try {
    const { default: file } = await import(`/v${version}/scenes/${wanted}.js`);
    await stage.show(file, version);
    showLens();
    weigh();
    if (fresh || !picked) pick(null);
    if (fresh) goTo(views[name]);
    limit();
    $('error').hidden = true;
  } catch (error) {
    console.error(error);
    $('error').hidden = false;
    $('error').textContent = `${wanted}: ${error.message}`;
  }
  document.title = `${name} · llm-3d`;
  refresh();
}
async function list() {
  scenes = await (await fetch('/scenes')).json();
  $('scenes').replaceChildren(...scenes.map((scene) => {
    const button = Object.assign(document.createElement('button'), { textContent: scene, title: scene, onclick: () => load(scene) });
    button.dataset.scene = scene;
    button.setAttribute('aria-current', scene === name);
    return button;
  }));
}

// Camera

const place = () => ({ from: camera.position.toArray(), to: controls.target.toArray(), view: stage.view });
function limit() { // a flat view looks from very far away
  controls.minDistance = stage.view ? 0 : stage.sphere.radius * 0.1;
  controls.maxDistance = stage.view ? Infinity : stage.sphere.radius * 12;
}
function settle() { // the last turn of the mouse must not turn the new view
  controls.enableDamping = false;
  controls.update();
  controls.enableDamping = true;
}
function setView(side) {
  if (!stage.root || side === stage.view) return;
  settle();
  if (side) {
    stage.face(side);
    controls.target.copy(stage.extent.getCenter(new THREE.Vector3()));
    limit();
    controls.update();
    showView();
    weigh();
    refresh();
  } else goTo(stage.file.camera ?? {});
}
function showView() {
  for (const button of $('views').querySelectorAll('button')) button.setAttribute('aria-pressed', button.dataset.view === (stage.view ?? 'free'));
}
controls.addEventListener('change', () => {
  const side = stage.view && SIDES[stage.view];
  if (!side || camera.position.clone().sub(controls.target).angleTo(side.from) < TURNED) return;
  stage.unface(controls.target);
  limit();
  showView();
  weigh();
});
function goTo(view) {
  stage.view = view?.view ?? null;
  camera.fov = stage.file.camera?.fov ?? FOV;
  limit();
  if (stage.view) stage.face(stage.view);
  showView();
  const { from, to } = view ?? stage.file.camera ?? {};
  if (from) {
    controls.target.fromArray(to ?? stage.sphere.center.toArray());
    stage.aim(new THREE.Vector3(...from), controls.target);
  } else {
    stage.frame(FROM);
    controls.target.copy(stage.sphere.center);
  }
  controls.update();
  weigh();
  refresh();
}

// What helps to compare the model with its reference. The agent switches the same things with the options of tools/shot.mjs.

function setLens(change) {
  Object.assign(lens, change);
  showLens();
  weigh();
  refresh();
}
const setReference = (reference) => setLens({ reference, opacity: reference === 'over' ? 0.5 : 1 }); // the model must show through
/** Buttons in rows of three: each row is one plate. */
function rows(buttons) {
  return buttons.flatMap((_, i) => {
    if (i % 3) return [];
    const row = Object.assign(document.createElement('div'), { className: 'button-plate' });
    row.append(...buttons.slice(i, i + 3));
    return [row];
  });
}
function showLens() {
  const none = !stage.reference;
  for (const button of $('references').children) {
    button.setAttribute('aria-pressed', button.dataset.reference === lens.reference);
    button.disabled = none;
  }
  $('opacity').value = lens.opacity * 100;
  $('opacity').style.setProperty('--at', `calc(8px + (100% - 16px) * ${(lens.opacity * 100 - $('opacity').min) / (100 - $('opacity').min)})`); // the place of its thumb
  $('opacity').disabled = none || lens.reference === 'off';
  for (const key of ['compare', 'blink', 'grid', 'proportions']) $(key).checked = lens[key];
  $('compare').disabled = $('blink').disabled = none;
  const names = Object.keys(stage.whole?.regions ?? {});
  $('regions').hidden = !names.length;
  $('regions').replaceChildren(...rows(['whole', ...names].map((region) => {
    const button = Object.assign(document.createElement('button'), { textContent: region, title: `Look only at: ${region}`, onclick: () => setRegion(region === 'whole' ? null : region) });
    button.setAttribute('aria-pressed', region === (stage.region ?? 'whole'));
    return button;
  })));
}
/** All views, pictures and comparisons go to a part of the model, or back to the whole. */
function setRegion(region) {
  const side = stage.view;
  setLens({ region });
  stage.view = null;
  if (side) return setView(side);
  settle();
  stage.frame(FROM);
  stage.extent.getCenter(controls.target);
  limit();
  controls.update();
}
/** Shows the model and the reference in turns, so a difference jumps to the eye. */
setInterval(() => {
  if (!lens.blink || !stage.view) return;
  lens.shown = !lens.shown;
  refresh();
}, BLINK);
/** Compares the silhouettes in the flat view that is open. */
let weighing = 0;
async function weigh() {
  const turn = ++weighing, { view, reference } = stage;
  lens.compared = null;
  if (lens.compare && view && reference?.images[view]) {
    const compared = await compare(stage, view);
    if (turn !== weighing) return;
    lens.compared = compared;
  }
  const { result } = lens.compared ?? {};
  $('match').hidden = !lens.compare || !reference;
  $('match').textContent = !result ? 'Open a flat view to compare' : !result.out ? 'No model yet: all of it is missing' : describeMatch(result);
  refresh();
}
function describeMatch({ match, out }) {
  const centimetres = Object.entries(out).map(([edge, metres]) => `${edge} ${metres > 0 ? '+' : ''}${(metres * 100).toFixed(1)}`);
  return `Match ${(match * 100).toFixed(1)} %. Edges in cm: ${centimetres.join(', ')}`;
}
const [free, ...sides] = ['free', 'front', 'left', 'top', 'back', 'right', 'bottom'].map((view) => { // opposite sides below each other
  const [pad, pair] = Object.entries(PADS).find(([, of]) => of.includes(view)) ?? [];
  const button = Object.assign(document.createElement('button'), { textContent: view, title: pad ? `${view} (${pair[0] === view ? '' : 'Ctrl+'}${pad.replace('Numpad', 'Num ')})` : 'free camera', onclick: () => setView(view === 'free' ? null : view) });
  button.dataset.view = view;
  return button;
});
$('views').append(...rows([free]), ...rows(sides));
for (const reference of REFERENCES) {
  const title = { off: 'Hide the reference', behind: 'On the walls behind the model', over: 'Over the model, in a flat view' }[reference];
  const button = Object.assign(document.createElement('button'), { textContent: reference, title: `${title} (R)`, onclick: () => setReference(reference) });
  button.dataset.reference = reference;
  $('references').append(button);
}
$('opacity').addEventListener('input', () => setLens({ opacity: Number($('opacity').value) / 100 }));
for (const key of ['compare', 'grid', 'proportions']) $(key).addEventListener('change', () => setLens({ [key]: $(key).checked }));
const setBlink = (blink) => setLens({ blink, compare: false, reference: blink ? 'over' : 'behind', opacity: blink ? 0.5 : 1 });
$('blink').addEventListener('change', () => setBlink($('blink').checked));

const guides = $('guides').getContext('2d');
function drawLens() {
  const ratio = Math.min(devicePixelRatio, 2), [wide, high] = [innerWidth * ratio, innerHeight * ratio].map(Math.round);
  if ($('guides').width !== wide || $('guides').height !== high) Object.assign($('guides'), { width: wide, height: high });
  guides.setTransform(ratio, 0, 0, ratio, 0, 0);
  drawGuides(guides, stage, lens, innerWidth, innerHeight, { left: 208, right: 0, top: 0, bottom: 64 });
}

// A click names a part, so the user can say "this one". In a flat view a click beside the model names the place on the reference.

function pick(hit) {
  picked = hit && { part: hit.path, copy: hit.copy, point: hit.point.toArray().map((n) => Number(n.toFixed(4))) };
  marker.visible = Boolean(hit);
  if (hit?.object) marker.box.setFromObject(hit.object, true);
  else if (hit) marker.box.setFromCenterAndSize(hit.point, new THREE.Vector3().setScalar(stage.sphere.radius * 0.01));
  $('picked').textContent = hit && !hit.object ? `${hit.path} · ${'xyz'.split('').filter((axis) => !SIDES[stage.view].from[axis]).map((axis) => `${axis} ${hit.point[axis].toFixed(3)}`).join(', ')} m` : hit ? `${hit.path || 'part without a name'}${hit.copy === undefined ? '' : ` #${hit.copy}`}` : 'Click a part to name it';
  $('picked').toggleAttribute('data-empty', !hit);
  refresh();
}
function spotOnFace(x, y) {
  if (!stage.view) return null;
  const { from } = SIDES[stage.view], ray = new THREE.Raycaster(), { center } = faceOf(stage.extent, stage.view);
  ray.setFromCamera(new THREE.Vector2(x, y), camera);
  const point = ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(from, center), new THREE.Vector3());
  return point && { path: `${stage.view} view`, point };
}
let pressed = null;
$('stage').addEventListener('pointerdown', (event) => { pressed = [event.clientX, event.clientY]; });
$('stage').addEventListener('pointerup', (event) => {
  if (!pressed || !stage.root || Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) > CLICK) return;
  const [x, y] = [(event.clientX / innerWidth) * 2 - 1, 1 - (event.clientY / innerHeight) * 2];
  const hit = stage.pick(x, y) ?? spotOnFace(x, y);
  pick(hit);
  studio?.click(hit);
});

// Comments of the studio

const studio = inStudio ? connect({ stage, place, goTo, refresh, marker, render() { stage.renderer._nodes.nodeFrame.update(); stage.render(); } }) : null;
controls.addEventListener('start', () => studio?.turned());

// Shading

function setMode(mode) {
  stage.mode = mode;
  for (const button of $('modes').children) button.setAttribute('aria-pressed', button.dataset.mode === mode);
  refresh();
}
for (const [i, mode] of MODES.entries()) {
  const button = Object.assign(document.createElement('button'), { textContent: mode, title: `${mode} (${i + 1})`, onclick: () => setMode(mode) });
  button.dataset.mode = mode;
  $('modes').append(button);
}
addEventListener('keydown', (event) => {
  if (PADS[event.code]) setView(PADS[event.code][Number(event.ctrlKey)]);
  else if (event.ctrlKey || event.metaKey || event.altKey) return;
  else if (event.code === 'KeyR') setReference(REFERENCES[(REFERENCES.indexOf(lens.reference) + 1) % REFERENCES.length]);
  else if (event.code === 'KeyC') setLens({ compare: !lens.compare });
  else if (event.code === 'KeyB') setBlink(!lens.blink);
  else if (event.code === 'KeyG') setLens({ grid: !lens.grid });
  else if (event.code === 'KeyP') setLens({ proportions: !lens.proportions });
  else if (MODES[event.key - 1]) setMode(MODES[event.key - 1]);
  else if (event.key === 'Escape') pick(null);
  else if (event.code === 'KeyF') { delete views[name]; const side = stage.view; stage.view = null; side ? setView(side) : goTo(); }
  else return;
  event.preventDefault();
});

function resize() {
  stage.size(innerWidth, innerHeight, Math.min(devicePixelRatio, 2));
  refresh();
}
addEventListener('resize', resize);
controls.addEventListener('change', refresh);

// Pictures for the agent, see tools/shot.mjs: one cell for each view and moment.

let line = Promise.resolve();
window.shot = (options) => (line = line.catch(() => {}).then(() => draw(options))); // one after the other
async function draw({ scene, views: wanted, times, size: [width, height], mode, focus, from, to, fov, lens: change }) {
  const report = [];
  version = Date.now();
  Object.assign(lens, LENS, change);
  await load(scene);
  if (!$('error').hidden) throw new Error($('error').textContent);
  setMode(mode);
  stage.size(width, height, 1);
  const turns = lens.blink ? 2 : 1, columns = times.length * turns > 1 ? times.length * turns : Math.ceil(Math.sqrt(wanted.length)), rows = Math.ceil((wanted.length * times.length * turns) / columns);
  const sheet = Object.assign(document.createElement('canvas'), { width: width * columns, height: height * rows }), paint = sheet.getContext('2d');
  let cell = 0;
  for (const view of wanted) for (const time of times) for (const shown of lens.blink ? [false, true] : [false]) {
    lens.shown = shown;
    clock.value = time;
    stage.update(time);
    stage.root.updateMatrixWorld(true);
    camera.fov = fov ?? (view === 'scene' ? stage.file.camera?.fov : undefined) ?? FOV;
    const box = focus ? new THREE.Box3().setFromObject(stage.find(focus), true) : stage.extent;
    stage.view = null;
    if (SIDES[view]) {
      stage.face(view, box);
      if (from) stage.aim(new THREE.Vector3(...from), new THREE.Vector3(...to));
    } else if (from) stage.aim(new THREE.Vector3(...from), to ? new THREE.Vector3(...to) : box.getCenter(new THREE.Vector3()));
    else if (view === 'scene') goTo();
    else if (VIEWS[view]) stage.frame(VIEWS[view], box);
    else throw new Error(`No view "${view}": scene, ${[...Object.keys(SIDES), ...Object.keys(VIEWS)].join(', ')}`);
    lens.compared = lens.compare && stage.reference?.images[view] ? await compare(stage, view) : null;
    if (lens.compared) report.push(lens.compared.result);
    stage.renderer._nodes.nodeFrame.update(); // Three.js draws shadows and passes once per frame, and only its own loop counts frames
    stage.render();
    const [x, y] = [(cell % columns) * width, Math.floor(cell / columns) * height];
    paint.drawImage(stage.renderer.domElement, x, y, width, height);
    Object.assign($('guides'), { width, height });
    guides.setTransform(1, 0, 0, 1, 0, 0);
    drawGuides(guides, stage, lens, width, height);
    paint.drawImage($('guides'), x, y);
    paint.font = '13px sans-serif';
    paint.fillStyle = '#fff';
    paint.strokeStyle = '#0008';
    paint.lineWidth = 3;
    const label = `${from ? 'camera' : view}${times.length > 1 ? ` ${time}s` : ''}`;
    paint.strokeText(label, x + 8, y + 18);
    paint.fillText(label, x + 8, y + 18);
    cell += 1;
  }
  return { url: sheet.toDataURL('image/png'), report };
}

// The agent edits files, the viewer follows. A changed scene opens itself and keeps the camera.

addEventListener('hashchange', () => {
  const wanted = decodeURIComponent(location.hash.slice(1));
  if (wanted !== name && scenes.includes(wanted)) load(wanted);
});

function remember() {
  if (name && stage.file) views[name] = place();
  sessionStorage.setItem('view', JSON.stringify({ name, mode: stage.mode, views, lens: { ...lens, compared: null } }));
}
if (!headless) {
  const events = listen();
  let lost = false;
  events.onerror = () => { lost = true; };
  events.onopen = () => { if (lost) { remember(); location.reload(); } };
  events.onmessage = async ({ data }) => {
    const { dir, file } = JSON.parse(data);
    if (!['scenes', 'assets'].includes(dir)) { remember(); return location.reload(); }
    version = Date.now();
    if (dir === 'assets') return name && load(name);
    await list();
    const changed = file.replace(/\.js$/, '');
    const opens = !inStudio || changed === name || changed.startsWith(`${name}/`);
    if (scenes.includes(changed) && opens) load(inStudio ? name : changed);
    else if (!inStudio && !scenes.includes(name) && scenes.length) load(scenes[0]);
  };
  let reported = '';
  setInterval(() => {
    const state = JSON.stringify({ scene: name, mode: stage.mode, ...place(), fov: camera.fov, size: [innerWidth, innerHeight], lens: { ...lens, compared: lens.compared?.result ?? null }, picked, time: Number(clock.value.toFixed(2)), gpu: { ...stage.gpu, fps }, error: $('error').hidden ? null : $('error').textContent });
    if (state === reported) return;
    reported = state;
    fetch('/state', { method: 'POST', body: state }).catch(() => {}); // a lost server comes back through /events
  }, REPORT);
}

resize();
setMode(MODES.includes(saved.mode) ? saved.mode : 'material');
pick(null);
await list();
const first = [decodeURIComponent(location.hash.slice(1)), saved.name].find((scene) => scenes.includes(scene)) ?? scenes[0];
if (first && (!headless || inStudio)) await load(first);
studio?.ready();

if (!headless || inStudio) {
  const timer = new THREE.Timer();
  let drawn = 0, frames = 0, counted = performance.now();
  stage.renderer.setAnimationLoop((now) => {
    const moving = Boolean(stage.file?.update || stage.file?.animated);
    if (now - counted > 1000) {
      fps = moving ? Math.round((frames * 1000) / (now - counted)) : null;
      [frames, counted] = [0, now];
      describe();
    }
    controls.update();
    if (!stage.file || !(stale || moving)) return; // a still scene costs nothing
    if (!stale && now - drawn < 1000 / (document.hasFocus() ? RATE : IDLE_RATE) - 3) return; // the machine has other work too
    [stale, drawn] = [false, now];
    timer.update();
    if (moving) {
      clock.value += Math.min(timer.getDelta(), 0.1);
      stage.update(clock.value);
    }
    stage.render();
    studio?.drawn();
    counts = { ...stage.renderer.info.render };
    drawLens();
    frames += 1;
    if (frames === 1) describe();
  });
}
function describe() {
  if (!stage.root) return;
  const { triangles, drawCalls } = counts, { api, card } = stage.gpu;
  $('stats').textContent = [stage.box.isEmpty() ? 'no model yet' : sizeOf(stage.box), stage.reference && `reference ${sizeOf(stage.reference.box)}`, `${triangles.toLocaleString('en')} triangles`, `${drawCalls} draws`, `${api}, ${card}`, fps && `${fps} fps`].filter(Boolean).join(' · ');
}
function sizeOf(box) {
  const { x, y, z } = box.getSize(new THREE.Vector3());
  return `${[x, y, z].map((n) => n.toFixed(2)).join(' × ')} m`;
}
Object.assign(window, { stage, ready: true });
