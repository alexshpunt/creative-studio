import { listen } from '/shared/events.js';
import { player, playIcon, speed, clock, markFrames } from '/shared/player.js';
import { stage } from './stage.js';
import { connect } from './annotations.js';

const FPS = 60;
const frameTime = (seconds, step = 0) => (Math.round(seconds * FPS) + step) / FPS;
const $ = (id) => document.getElementById(id);
let work, clip, time = 0, rate = 1, playing = false, last, studio, opened, moments = [], version = 0;

function play(value) {
  playing = value;
  last = performance.now();
  playIcon(playing);
  if (playing && time === clip.duration) show(0);
}
function fail(error) {
  play(false);
  $('error').textContent = error.message;
  $('error').hidden = false;
}
function show(next) {
  time = Math.max(0, Math.min(clip.duration, next));
  try {
    clip.seek(time);
    clock(time, clip.duration);
    view.show(time);
    if (opened && (playing || time !== opened.time)) studio.close();
    studio?.drawn();
  } catch (error) {
    fail(error);
  }
}
function go(next) {
  play(false);
  show(next);
}
function tick(stamp) {
  if (playing) {
    show(time + Math.max(0, stamp - last) * rate / 1000);
    if (time === clip.duration) play(false);
  }
  last = stamp;
  requestAnimationFrame(tick);
}

player((value) => { rate = value; speed(rate); });
speed(rate);
play(false);
$('play').onclick = () => { if (clip) play(!playing); };
$('time').oninput = (e) => { if (clip) go(e.target.valueAsNumber === 1 ? clip.duration : frameTime(e.target.valueAsNumber * clip.duration)); };
addEventListener('keydown', (event) => {
  if (!clip || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === ' ') {
    if (!event.repeat) play(!playing);
  } else if (event.key === 'Home' || event.key === 'End') {
    go(event.key === 'Home' ? 0 : clip.duration);
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    go(frameTime(time, event.key === 'ArrowLeft' ? -1 : 1));
  } else if (event.code === 'BracketLeft' || event.code === 'BracketRight') {
    const next = event.code === 'BracketLeft' ? moments.findLast((t) => t < time) : moments.find((t) => t > time);
    if (next !== undefined) go(next);
  } else return;
  event.preventDefault();
});

const embedded = parent !== window && new URLSearchParams(location.search).has('studio');
const view = stage({
  pause: () => play(false), seek: go, embedded,
  comment: (x, y) => studio.click(x, y), changed: () => studio?.drawn(),
});
if (embedded) {
  studio = await connect({
    clip: () => clip, time: () => time, playing: () => playing, go, wheel: view.wheel, layersAtClick: view.layersAtClick,
    marked: (marks) => { moments = markFrames(marks, clip?.duration ?? 0, go); },
    open: (place) => { opened = place; },
  });
}

// A save can come while the previous script still loads. Only the last one may replace the stage.
async function load() {
  const request = ++version;
  try {
    const names = await (await fetch('/works')).json();
    const name = decodeURIComponent(location.hash.slice(1)) || names[0];
    if (!name || !names.includes(name)) throw new Error(name ? `No animation named ${name}` : 'Add a script to animations/');
    const path = name.split('/').map(encodeURIComponent).join('/');
    const module = await import(`/animations/${path}.js?v=${request}`);
    if (request !== version) return;
    const next = module.default;
    if (!(next?.root instanceof SVGSVGElement)) throw new Error('Export an animation as the default');
    const start = !clip || playing;
    clip = next;
    view.load(clip, name === work);
    work = name;
    $('error').hidden = true;
    document.title = name + ' · 2D Animation';
    play(false);
    show(time);
    if (start && $('error').hidden) play(true);
    studio?.ready();
  } catch (error) {
    if (request === version) fail(error);
  }
}

const events = listen();
let lost = false;
events.onerror = () => { lost = true; };
events.onopen = () => { if (lost) location.reload(); };
events.onmessage = load;
addEventListener('hashchange', load);
await load();
requestAnimationFrame(tick);
