import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { connect } from './annotations.js';
import { CAMERAS, LENSES, START, cameras, keepOut, obstacles } from './cameras.js';
import { build } from './environment.js';
import { Fisheye } from './fisheye.js';
import { optics } from './lens.js';
import { PLAIN, stage } from './stage.js';
import { drawConstraints } from '../core/constraints.js';
import { drawForces } from '../core/forces.js';
import { project } from './project.js';
import { drawTrails } from '../core/trails.js';
import { propId } from '../core/layers.js';
import { LAYERS, World } from '../core/world.js';
import { listen } from '/shared/events.js';
import { inspector } from '/shared/inspector.js';
import { player, playIcon, speed, clock, markFrames } from '/shared/player.js';

const FRAME = 1 / 30;
const $ = (id) => document.getElementById(id);
const saved = JSON.parse(sessionStorage.getItem('view') ?? '{}');
// An app can show this page as /?studio#NAME. It has its own list of files, and it alone changes the open one.
const inStudio = new URLSearchParams(location.search).has('studio');
document.documentElement.toggleAttribute('data-studio', inStudio);
const wanted = () => (inStudio ? decodeURIComponent(location.hash.slice(1)) : '');
let studio = null; // the comments of the app around this page. With them a click on the stage marks a place on this frame

// Stage

// WebGPU. A browser without it, such as the one of the tools, gets the same picture through WebGL 2.
const renderer = new THREE.WebGPURenderer({ canvas: $('stage'), antialias: true });
await renderer.init();
renderer.shadowMap.enabled = true;
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.12;
controls.zoomToCursor = true;
controls.minDistance = 0.4;
controls.maxDistance = 30;

const { scene, ambient, sun, light, ground, floor } = stage(renderer);

// The environment is a layer around the clip, apart from the animation. Without it the clip stands on the plain floor.
const built = new Map();
let outside = saved.outside ?? false, around = null; // what the user wants, what is on the stage
function environmentOf(file) {
  if (!outside || !file.environment) return null;
  if (!built.has(file.environment)) built.set(file.environment, build(file.environment));
  return built.get(file.environment);
}
function surround(next) {
  around?.group.removeFromParent();
  around = next;
  if (around) scene.add(around.group);
  const { fog, ambient: soft, sun: hard, brightness } = around?.look ?? PLAIN;
  scene.background = around?.sky ?? new THREE.Color(fog.color);
  scene.backgroundIntensity = brightness;
  scene.fog = new THREE.Fog(fog.color, fog.near, fog.far);
  ambient.color.set(soft.sky);
  ambient.groundColor.set(soft.ground);
  ambient.intensity = soft.intensity;
  sun.color.set(hard.color);
  sun.intensity = hard.intensity;
  floor.visible = !around;
  shots = cameras(clip, world, bounds, glass, around?.solids);
  $('environment').hidden = !clip.environment;
}
async function setOutside(value) {
  outside = value;
  $('environment').setAttribute('aria-pressed', outside);
  if (!clip) return;
  const file = clip;
  try {
    const next = await environmentOf(file);
    if (file !== clip || value !== outside) return;
    surround(next);
    show(now);
  } catch (error) {
    fail(error);
  }
}

// The default camera is free: the user orbits it. Plain clips share its place, so they compare from the same angle. A scene
// with its own `camera` keeps its own. The other cameras move by themselves, see cameras.js.

const views = saved.views ?? {};
let viewKey = null, start = START, shot = saved.shot ?? 'default', shots = {}, glass = LENSES[saved.glass] ? saved.glass : 'fisheye', frame = {};
const bend = () => (shot === 'follow' && LENSES[glass].fisheye ? { ...frame, wide: THREE.MathUtils.degToRad(camera.fov / 2) } : null);
const lens = optics(camera, bend);
function look(key, view = START) {
  keepView();
  [viewKey, start] = [key, view];
  goBack();
}
function goBack() {
  camera.position.fromArray(views[viewKey]?.from ?? start.from);
  controls.target.fromArray(views[viewKey]?.to ?? start.to);
}
function keepView() {
  if (viewKey !== null && shot === 'default') views[viewKey] = { from: camera.position.toArray(), to: controls.target.toArray() };
}
function setShot(next) {
  if (next === shot && next === 'default') delete views[viewKey];
  else keepView();
  shot = next;
  $('lens').hidden = shot !== 'follow';
  controls.enabled = shot === 'default';
  if (viewKey !== null && shot === 'default') goBack();
  for (const b of $('cameras').children) b.setAttribute('aria-pressed', b.dataset.camera === shot);
  resize();
}
function setLens(next) {
  glass = $('lens').value = next;
  if (!world) return;
  shots = cameras(clip, world, bounds, glass, around?.solids);
  show(now);
}
// Draws through the lens of the chosen shot. `size` is the sharpness of the fisheye, `part` the frame inside the canvas.
const bent = new Map();
function draw(cam, size, part) {
  scene.environment = around?.reflection(renderer) ?? null;
  if (shot !== 'follow' || !LENSES[glass].fisheye) return renderer.render(scene, cam);
  if (!bent.has(size)) bent.set(size, new Fisheye(size, sun));
  bent.get(size).render(renderer, scene, cam, part);
}
function aim() {
  if (shot !== 'default') return film(camera);
  controls.update();
  if (world) keepOut(camera.position, [...obstacles(world), ...(around?.solids ?? [])]);
  camera.lookAt(controls.target);
}
function film(cam) {
  const { from, to, fov, roll = 0 } = shots[shot]?.(local()) ?? { from: camera.position.toArray(), to: controls.target.toArray(), fov: 35 };
  cam.position.fromArray(from);
  cam.up.set(0, 1, 0);
  cam.lookAt(...to);
  cam.rotateZ(THREE.MathUtils.degToRad(roll));
  if (cam.fov !== fov) { cam.fov = fov; cam.updateProjectionMatrix(); }
}

// The layers of the scene. The panel owns the selection and what is hidden, the stage shows both. See core/layers.js.

const INSIDE = 1.15, HALF = THREE.MathUtils.degToRad(35 / 2); // the room around a framed thing, half the angle of the free camera
let ui = null, kept = saved.scene ?? {}; // what the user selected and hid in the open clip, for a new version of its script

const isShown = (id) => (ui?.visible(id) ?? true) && !around?.covers.some((prop) => propId(prop) === id);
function keepScene() {
  if (ui && clip) kept = { ...kept, hidden: ui.hidden, solo: ui.soloed, selected: ui.selected, trackId: ui.trackId };
}
function showLayers(next) {
  if (kept.clip !== name) kept = { clip: name };
  ui?.load({ layers: next.layers, duration: next.file.duration, ...kept });
  next.visible = isShown;
}
function pick(x, y) {
  const hits = lens.aim(x, y).intersectObjects([...world.seen(), around?.group ?? floor], true);
  return hits[0]?.object.userData.layer ?? null;
}
const distanceFor = (radius) => (INSIDE * radius) / Math.sin(HALF);
/** Moves the free camera, along its own line of sight, until a sphere fills the frame. */
function frameSphere({ center, radius }) {
  if (shot !== 'default') setShot('default');
  const way = camera.position.clone().sub(controls.target).setLength(THREE.MathUtils.clamp(distanceFor(radius), controls.minDistance, controls.maxDistance));
  controls.target.copy(center);
  camera.position.copy(center).add(way);
  // Do not carry the inertia of an earlier drag into the new frame.
  controls.saveState();
  controls.reset();
}
function frameLayer(id) {
  const box = new THREE.Box3();
  for (const mesh of world.meshes.get(id) ?? []) if (mesh.visible) box.expandByObject(mesh);
  if (!box.isEmpty()) frameSphere(box.getBoundingSphere(new THREE.Sphere()));
}
function zoom(factor) {
  if (shot !== 'default') setShot('default');
  const way = camera.position.clone().sub(controls.target);
  way.setLength(THREE.MathUtils.clamp(way.length() / factor, controls.minDistance, controls.maxDistance));
  camera.position.copy(controls.target).add(way);
}
/** Draws the box around the selected layer and tells the panel the zoom: 100% is the whole scene. */
function mark() {
  const seen = new Set(world.seen()), meshes = (world.meshes.get(ui.selected) ?? []).filter((mesh) => seen.has(mesh));
  const corners = meshes.flatMap((mesh) => {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const { min, max } = mesh.geometry.boundingBox;
    return Array.from({ length: 8 }, (_, i) => lens.flat(mesh.localToWorld(new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z))));
  }).filter(({ front }) => front);
  $('chosen').hidden = !corners.length;
  if (corners.length) {
    const xs = corners.map(({ x }) => x), ys = corners.map(({ y }) => y), left = Math.min(...xs), top = Math.min(...ys);
    Object.assign($('chosen').style, { left: `${left}px`, top: `${top}px`, width: `${Math.max(...xs) - left}px`, height: `${Math.max(...ys) - top}px` });
  }
  if (shot === 'default') ui.zoom((100 * distanceFor(bounds.radius)) / camera.position.distanceTo(controls.target));
}

// Playback. `now` runs on across loops, so the ground of a travelling clip never jumps.

let clip = null, world = null, pushes = null, bounds = null, name = '', now = 0, playing = saved.playing ?? true, rate = saved.rate ?? 1;
let version = Date.now(), recording = null; // the AbortController of a running recording
// The user can switch a whole layer off, to compare the script with and without it.
const layers = { ...Object.fromEntries(LAYERS.map((l) => [l, true])), ...saved.layers };

const local = (time = now) => (clip.loop ? time % clip.duration : Math.min(time, clip.duration));

function show(time = now) {
  now = Math.max(0, time);
  renderer.updateFrame(); // a new moment needs a new shadow, also outside of the animation loop
  world.update(local());
  pushes.update(local());
  // A body part that is inside a wall or the floor is red.
  for (const { rig, hits } of Object.values(world.actors)) {
    const inside = new Set(hits.flatMap((h) => (h.self ? [h.part, h.with] : h.part)));
    for (const p of rig.parts) p.mesh.material.emissive.setHex(inside.has(p.name) ? 0xb01808 : 0);
  }
  for (const b of $('layers').children) b.toggleAttribute('data-active', world.active.has(b.dataset.layer));
  ground.offset.y = -(((clip.speed ?? 0) * now) % 1);
}

function fail(error) {
  $('error').hidden = !error;
  $('error').textContent = error ? `${name}: ${error.message}` : '';
}

async function load(next, { keepTime = false, trail } = {}) {
  name = next;
  try {
    const { default: file } = await import(`/v${version}/animations/${panel.path(next)}`);
    if (name !== next) return;
    const nextPlace = await environmentOf(file);
    if (name !== next) return;
    const made = new World(file);
    bounds = made.bounds();
    const signs = [drawForces(made), drawConstraints(made)];
    made.group.add(drawTrails(made, trail), ...signs.map((sign) => sign.group));
    made.on = layers;
    world?.dispose();
    keepScene();
    [clip, world, pushes] = [file, made, { update: (t) => signs.forEach((sign) => sign.update(t)) }];
    scene.add(world.group);
    light(bounds);
    controls.maxDistance = Math.max(30, 1.5 * distanceFor(bounds.radius));
    showLayers(made);
    surround(nextPlace);
    if (viewKey !== (clip.camera ? name : '')) look(clip.camera ? name : '', clip.camera);
    show(keepTime ? now : 0);
    fail(null);
    studio?.ready();
  } catch (error) {
    fail(error);
  }
  panel.select(name);
}

const panel = project($('project'), { open: (next) => { setPlaying(true); load(next); }, resized: () => resize() });

// Controls

function setPlaying(value) {
  playing = value;
  if (playing && clip && !clip.loop && now >= clip.duration) now = 0;
  playIcon(playing);
}
function setRate(value) {
  rate = value;
  speed(rate);
}
function step(frames) {
  setPlaying(false);
  const next = Math.round(local() / FRAME) + frames;
  const count = Math.round(clip.duration / FRAME);
  show(clip.loop ? now - local() + ((next + count) % count) * FRAME : Math.min(next, count) * FRAME);
}
const still = (time) => !playing && Math.abs(local() - time) < FRAME / 2;

player(setRate);
for (const layer of LAYERS) {
  const b = document.createElement('button');
  b.textContent = layer;
  b.dataset.layer = layer;
  b.setAttribute('aria-pressed', layers[layer]);
  b.onclick = () => setLayer(layer, !layers[layer]);
  $('layers').append(b);
}
function setLayer(layer, value) {
  layers[layer] = value;
  $('layers').querySelector(`[data-layer=${layer}]`).setAttribute('aria-pressed', value);
  if (world) show(now);
}
for (const [i, c] of CAMERAS.entries()) {
  const b = document.createElement('button');
  b.textContent = c;
  b.dataset.camera = c;
  b.title = `${{ side: 'Still, from the side', default: 'Free: drag to orbit. Press again to go back to the start', follow: 'Runs after the character, low above the floor' }[c]} (${i + 1})`;
  b.onclick = () => setShot(c);
  $('cameras').append(b);
}
for (const l of Object.keys(LENSES)) $('lens').append(new Option(l[0].toUpperCase() + l.slice(1), l));
$('lens').value = glass;
$('lens').onchange = (e) => { setLens(e.target.value); e.target.blur(); };
$('environment').onclick = () => setOutside(!outside);
$('record').onclick = () => (recording ? recording.abort() : record().catch(fail));
$('play').onclick = () => setPlaying(!playing);
// The last point of a loop would wrap to zero. All other times, including layer boundaries, are exact.
function seek(time) {
  if (!clip) return;
  const end = clip.loop && time >= clip.duration;
  go((clip.loop ? now - local() : 0) + (end ? Math.max(0, clip.duration - FRAME) : time));
}
$('time').oninput = (e) => { if (clip) seek(e.target.valueAsNumber * clip.duration); };
addEventListener('keydown', (e) => {
  if (!clip || recording || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === ' ') setPlaying(!playing);
  else if (e.code === 'KeyB') panel.toggle();
  else if (e.code === 'KeyE' && clip.environment) setOutside(!outside);
  else if (e.code === 'BracketLeft') jump(-1);
  else if (e.code === 'BracketRight') jump(1);
  else if (e.key === 'ArrowLeft') step(-1);
  else if (e.key === 'ArrowRight') step(1);
  else if (CAMERAS[e.key - 1]) setShot(CAMERAS[e.key - 1]);
  else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') load(panel.next(e.key === 'ArrowDown' ? 1 : -1));
  else return;
  e.preventDefault();
});

// The frame is what the video gets. The window shows more of the scene around it, under the controls.
function resize() {
  const side = panel.width, dock = $('dock').offsetHeight;
  const above = Math.max($('shots').getBoundingClientRect().bottom, $('layers').getBoundingClientRect().bottom) + 10;
  const room = [innerWidth - side - 32, innerHeight - above - 32 - dock];
  const width = Math.max(80, Math.min(room[0], (room[1] * 16) / 9)), height = (width * 9) / 16;
  const left = side + (innerWidth - side - width) / 2, top = above + Math.max(0, room[1] - height) / 2;
  Object.assign($('frame').style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  frame = { x: ((left + width / 2) / innerWidth) * 2 - 1, y: 1 - ((top + height / 2) / innerHeight) * 2, height: height / innerHeight, aspect: innerWidth / innerHeight };
  document.body.style.setProperty('--side', `${side}px`);
  document.body.style.setProperty('--dock', `${dock}px`);
  $('frame').toggleAttribute('data-mask', shot !== 'default');
  $('stage').style.cssText = recording ? $('frame').style.cssText : '';
  if (!recording) {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(innerWidth, innerHeight, false);
  }
  camera.aspect = 16 / 9;
  camera.fov = 35;
  camera.setViewOffset(width, height, -left, -top, innerWidth, innerHeight);
}
addEventListener('resize', resize);
new ResizeObserver(resize).observe($('dock')); // its rows wrap in a narrow window

// The agent edits files; the viewer follows. A changed clip opens itself and keeps the time and the camera.

const view = () => ({
  clip: name, time: clip ? Number(local().toFixed(3)) : 0, playing, rate, layers, shot, glass, outside,
  camera: camera.position.toArray(), target: controls.target.toArray(), selected: ui?.selected ?? null, hidden: ui?.hidden ?? [], solo: ui?.soloed ?? null,
});
/** Loads the page again, and the user sees the same as before. */
function reload() {
  keepView();
  keepScene();
  sessionStorage.setItem('view', JSON.stringify({ ...view(), views, layers, scene: kept }));
  location.reload();
}
const events = listen();
// After a restart of the server the page may have missed changes, so it loads everything again.
let lost = false;
events.onerror = () => { lost = true; };
events.onopen = () => {
  if (lost) reload();
};
events.onmessage = async ({ data }) => {
  const { dir, changed, renamed } = JSON.parse(data);
  if (dir !== 'animations') return reload();
  version = Date.now();
  await panel.refresh();
  // A clip that only moved stays on the stage as it is, with its new name.
  if (renamed && renamed[0] === name) {
    keepView();
    name = renamed[1];
    kept.clip = name;
    if (viewKey === renamed[0]) [viewKey, views[name]] = [name, views[viewKey]];
    panel.select(name);
  }
  if (changed.includes(name)) load(name, { keepTime: true });
  else if (inStudio) return;
  else if (changed.length) load(changed.at(-1));
  else if (!panel.has(name)) load(panel.first);
};

addEventListener('hashchange', () => { const next = wanted(); if (next !== name && panel.has(next)) { setPlaying(true); load(next); } });

let reported = '';
if (!navigator.webdriver) {
  setInterval(() => {
    const state = JSON.stringify(view());
    if (state === reported) return;
    reported = state;
    fetch('/state', { method: 'POST', body: state }).catch(() => {});
  }, 500);
}

// Video. Every frame is drawn on its own time and sent to the server, where ffmpeg makes the MP4. So a slow browser makes a
// slow recording, never a jerky video. It keeps the playback speed, and repeats a short cycle for at least 5 s. Meanwhile the
// stage stands in the frame and shows the picture of the video, drawn larger than it.
async function record({ fps = 60, width = 1920, height = 1080, detail = 2, from = 0, to } = {}) {
  if (recording || !clip) return;
  recording = new AbortController();
  const { signal } = recording, resume = playing, at = now;
  const cam = new THREE.PerspectiveCamera(35, width / height, 0.05, 200);
  const small = Object.assign(document.createElement('canvas'), { width, height }), paint = small.getContext('2d');
  paint.imageSmoothingQuality = 'high';
  const post = async (path, body) => {
    const answer = await fetch(path, { method: 'POST', body, signal });
    if (!answer.ok) throw new Error(await answer.text());
    return answer;
  };
  let id = null;
  document.body.toggleAttribute('data-recording', true);
  $('chosen').hidden = true;
  setPlaying(false);
  fail(null);
  try {
    resize();
    renderer.setPixelRatio(1);
    renderer.setSize(width * detail, height * detail, false);
    const end = to ?? clip.duration * (clip.loop ? Math.max(1, Math.ceil(5 / clip.duration)) : 1);
    const count = Math.max(1, Math.round(((end - from) / rate) * fps)), title = `${name}${around ? `-${around.name}` : ''}-${shot}${shot === 'follow' ? `-${glass.replace(' ', '')}` : ''}${rate === 1 ? '' : `-${rate}x`}`;
    id = await (await post(`/record?${new URLSearchParams({ name: title, fps })}`)).text();
    let sent = null;
    for (let i = 0; i < count; i++) {
      show(from + (i * rate) / fps);
      film(cam);
      draw(cam, 2048);
      paint.drawImage(renderer.domElement, 0, 0, width, height);
      const png = await new Promise((done) => { small.toBlob(done, 'image/png'); });
      await sent;
      sent = post(`/record/${id}/frame`, png);
      sent.catch(() => {}); // the next await reports it
      $('record').lastElementChild.textContent = `Stop ${Math.floor((100 * i) / count)}%`;
    }
    await sent;
    const file = await (await post(`/record/${id}/end`)).text();
    if (!navigator.webdriver) Object.assign(document.createElement('a'), { href: `/videos/${file}`, download: file }).click();
    return file;
  } catch (error) {
    if (id) fetch(`/record/${id}/cancel`, { method: 'POST' }).catch(() => {});
    if (!signal.aborted) throw error;
  } finally {
    recording = null;
    resize();
    document.body.toggleAttribute('data-recording', false);
    $('record').lastElementChild.textContent = 'Record';
    if (clip) show(at);
    setPlaying(resume);
  }
}
// For tools/record.mjs and tools/sheet.mjs.
window.record = async ({ clip: wanted, camera: which, lens = 'fisheye', environment = false, speed = 1, ...options }) => {
  await setOutside(environment);
  await load(wanted);
  if (!$('error').hidden) throw new Error($('error').textContent);
  setShot(which);
  setLens(lens);
  setRate(speed);
  return record(options);
};

// Contact sheets for the agent: one row per camera, one column per moment. See tools/sheet.mjs.

const VIEWS = { side: [1, 0, 0], front: [0, 0, 1], back: [0, 0, -1], quarter: [0.65, 0.17, 0.73], top: [0, 1, 0.002] };
window.sheet = async ({ clip: wanted, views, frames, from, to, size, focus, trail }) => {
  await load(wanted, { trail });
  if (!$('error').hidden) throw new Error($('error').textContent);
  setPlaying(false);
  const end = to ?? clip.duration;
  const canvas = Object.assign(document.createElement('canvas'), { width: size * frames, height: size * views.length });
  const paint = canvas.getContext('2d');
  paint.font = '13px sans-serif';
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  camera.clearViewOffset();
  camera.aspect = 1;
  camera.fov = 30;
  camera.updateProjectionMatrix();
  for (let i = 0; i < frames; i++) {
    const t = from + ((end - from) * i) / (clip.loop && to === undefined ? frames : Math.max(1, frames - 1));
    show(t);
    const center = focus ? world.actors[focus].rig.bones.hips.getWorldPosition(new THREE.Vector3()) : bounds.center;
    const distance = (focus ? 1.2 : bounds.radius) / Math.sin(THREE.MathUtils.degToRad(15));
    views.forEach((v, row) => {
      camera.position.fromArray(VIEWS[v]).setLength(distance).add(center);
      camera.lookAt(center);
      renderer.render(scene, camera);
      paint.drawImage(renderer.domElement, i * size, row * size);
      paint.fillText(`${t.toFixed(2)}s ${v}`, i * size + 6, row * size + 16);
    });
  }
  return canvas.toDataURL('image/png');
};

// Comments of the app around this page, see annotations.js.

let opened = null, moments = []; // the place of the open comment, the frames with comments in the order of time
const go = (time) => { setPlaying(false); show(time); };
function jump(side) {
  const next = side < 0 ? moments.findLast((time) => time < local() - FRAME / 2) : moments.find((time) => time > local() + FRAME / 2);
  if (next !== undefined) go(next);
}
function marked(marks) { moments = markFrames(marks, clip.duration, go); }
/** Changes what is on the stage at once. Only an environment that is not built yet takes time. */
async function goTo(next, time) {
  for (const layer of LAYERS) if (layers[layer] !== next.layers[layer]) setLayer(layer, next.layers[layer]);
  if (shot !== next.shot) setShot(next.shot);
  if (glass !== next.glass) setLens(next.glass);
  if (outside !== next.outside) await setOutside(next.outside);
  if (shot === 'default') { camera.position.fromArray(next.camera); controls.target.fromArray(next.target); }
  show(time);
}
if (inStudio && parent !== window) {
  studio = await connect({
    canvas: $('stage'), camera, floor, clip: () => clip, world: () => world, around: () => around, time: () => local(), still, goTo, marked,
    view: () => ({ shot, glass, outside, layers: { ...layers }, camera: camera.position.toArray(), target: controls.target.toArray() }),
    lens,
    draw: () => { aim(); draw(camera, 1536, frame); },
    look: ({ view, time }) => { setPlaying(false); goTo(view, time); },
    open: (place) => { opened = place; },
  }).catch((error) => { console.error(error); return null; });
}
if (studio) controls.addEventListener('start', () => studio.turned());

ui = inspector({
  panel: $('scene'), bar: document.querySelector('footer'),
  onVisibility: () => { if (clip) show(now); },
  onSeek: seek,
  onFit: () => { if (clip) frameSphere(bounds); },
  onFrame: (id) => { if (clip) frameLayer(id); },
  onZoom: (factor) => { if (clip) zoom(factor); },
  onComment: studio ? (on) => { $('stage').toggleAttribute('data-comment', on); if (!on) studio.close(); } : undefined,
});

// The keys of the layers would change the video.
addEventListener('keydown', (e) => { if (recording) e.stopPropagation(); }, true);

// A press stops the animation, and a click takes the frame that the user saw: it selects a layer or, with the comment tool, sets a pin.
// A drag turns the camera, and the animation goes on.
let press = null;
$('stage').addEventListener('pointerdown', (e) => {
  if (e.button || !clip || recording) return;
  press = { x: e.clientX, y: e.clientY, stopped: playing };
  if (playing) step(0);
});
$('stage').addEventListener('pointermove', (e) => {
  if (!press || Math.hypot(e.clientX - press.x, e.clientY - press.y) < 4) return;
  if (press.stopped) setPlaying(true);
  press = null;
});
$('stage').addEventListener('pointerup', (e) => {
  if (press) {
    step(0);
    if (ui.commenting) studio.click(e.clientX, e.clientY);
    else ui.select(pick(e.clientX, e.clientY));
  }
  press = null;
});
$('stage').addEventListener('pointercancel', () => { press = null; });

await panel.refresh();
setPlaying(playing);
setRate(rate);
setShot(CAMERAS.includes(shot) ? shot : 'default');
await setOutside(outside);
await load([wanted(), saved.clip, 'walk'].find(panel.has) ?? panel.first);
if (saved.clip === name && clip) show(saved.time);

let last = performance.now();
if (!navigator.webdriver || studio || location.hash === '#live') {
  renderer.setAnimationLoop((stamp) => {
    const delta = Math.min(0.1, Math.max(0, stamp - last) / 1000);
    last = stamp;
    if (recording) return;
    if (clip) {
      if (playing) {
        try { show(now + delta * rate); } catch (error) { setPlaying(false); fail(error); }
        if (!clip.loop && now >= clip.duration) setPlaying(false);
      }
      clock(local(), clip.duration);
      ui.time(local());
    }
    if (clip) aim();
    draw(camera, 1536, frame);
    if (clip) mark();
    if (opened && (playing || !still(opened.time))) studio.close(); // as in Agent Runner, another frame closes the comment
    studio?.drawn();
  });
}
window.ready = true;
