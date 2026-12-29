// Plays the files of exports/ through FBXLoader. The body and its motion come only from the FBX; the props come from the script,
// so that a jump off a wall has its wall.
import * as THREE from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { START } from './cameras.js';
import { PLAIN, stage } from './stage.js';
import { World } from '../core/world.js';

const CM = 0.01; // the files are in centimetres
const ASIDE = 1.2; // metres between the character of the file and the one of the script
const $ = (id) => document.getElementById(id);

const renderer = new THREE.WebGPURenderer({ canvas: $('stage'), antialias: true });
await renderer.init();
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
const { scene, ambient, sun, light, ground } = stage(renderer);
scene.background = new THREE.Color(PLAIN.fog.color);
scene.fog = new THREE.Fog(PLAIN.fog.color, PLAIN.fog.near, PLAIN.fog.far);
ambient.color.set(PLAIN.ambient.sky);
ambient.groundColor.set(PLAIN.ambient.ground);
ambient.intensity = PLAIN.ambient.intensity;
sun.color.set(PLAIN.sun.color);
sun.intensity = PLAIN.sun.intensity;

let shown = null, name = '', now = 0, playing = true, bones = false, script = false;

function show(time) {
  const { clip, world, mixer, take } = shown;
  now = time;
  mixer.setTime(now % take.duration);
  world.update(now % take.duration);
  for (const [actor, { rig }] of Object.entries(world.actors)) {
    rig.root.visible = script && actor === shown.actor;
    rig.root.position.x += ASIDE;
  }
  ground.offset.y = -(((clip.speed ?? 0) * now) % 1);
}

async function load(next) {
  name = next;
  for (const b of $('clips').children) b.setAttribute('aria-pressed', b.textContent === name);
  try {
    const [source, actor] = next.split('.');
    const { files } = await (await fetch('/clips')).json();
    const [body, { default: clip }] = await Promise.all([
      new FBXLoader().loadAsync(`/exports/${next}.fbx?${Date.now()}`),
      import(`/animations/${files.find((f) => f === `${source}.js` || f.endsWith(`/${source}.js`))}`),
    ]);
    if (name !== next) return;
    if (!body.animations.length) throw new Error('The file has no animation');

    const world = new World(clip), bounds = world.bounds(), mixer = new THREE.AnimationMixer(body), take = body.animations[0];
    body.scale.setScalar(CM);
    body.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.frustumCulled = false; } });
    mixer.clipAction(take).play();
    const helper = new THREE.SkeletonHelper(body);
    helper.material.linewidth = 2;
    helper.visible = bones;

    shown?.things.forEach((o) => o.removeFromParent());
    shown = { clip, world, mixer, take, helper, actor: actor ?? Object.keys(world.actors)[0], things: [body, helper, world.group] };
    scene.add(...shown.things);
    light(bounds);
    const { from, to } = clip.camera ?? START;
    camera.position.fromArray(from);
    controls.target.fromArray(to);
    show(0);
    fail(null);
  } catch (error) {
    fail(error);
  }
}

function fail(error) {
  $('error').hidden = !error;
  $('error').textContent = error ? `${name}: ${error.message}` : '';
}

const ICON = { play: 'M4 2l10 6-10 6z', pause: 'M3 2h4v12H3zM9 2h4v12H9z' };
function setPlaying(value) {
  playing = value;
  $('play').innerHTML = `<svg viewBox="0 0 16 16"><path d="${ICON[playing ? 'pause' : 'play']}"/></svg>`;
}

function setBones(value) {
  bones = value;
  $('bones').setAttribute('aria-pressed', bones);
  if (shown) shown.helper.visible = bones;
}

function setScript(value) {
  script = value;
  $('script').setAttribute('aria-pressed', script);
  if (shown) show(now);
}

$('play').onclick = () => setPlaying(!playing);
$('bones').onclick = () => setBones(!bones);
$('script').onclick = () => setScript(!script);
$('time').oninput = (e) => { setPlaying(false); if (shown) show(Number(e.target.value) * shown.take.duration * 0.99999); };
addEventListener('keydown', (e) => {
  if (e.key !== ' ') return;
  setPlaying(!playing);
  e.preventDefault();
});

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

setPlaying(true);
const files = await (await fetch('/exports')).json();
$('clips').replaceChildren(...files.map((f) => {
  const b = document.createElement('button');
  b.textContent = f;
  b.onclick = () => { setPlaying(true); load(f); };
  return b;
}));
if (files.length) await load(files[0]);
else fail(new Error('exports/ is empty. Run: node tools/export.mjs CLIP'));

const timer = new THREE.Timer();
renderer.setAnimationLoop((stamp) => {
  timer.update(stamp);
  if (shown) {
    if (playing) show(now + Math.min(0.1, timer.getDelta()));
    const { duration } = shown.take;
    $('time').value = (now % duration) / duration;
    $('clock').textContent = `${(now % duration).toFixed(2)} / ${duration.toFixed(2)} s`;
  }
  controls.update();
  renderer.render(scene, camera);
});
// For checks from a script: a still moment of the file.
window.still = (t) => { setPlaying(false); show(t); };
window.ready = true;
