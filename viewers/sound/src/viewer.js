// The page: the list of the pieces, the lanes over one time axis, and the transport.
import { PITCH, drawRuler, drawSpectrum, drawWave, forget, palette, start, upload } from './draw.js';
import { connect } from './annotations.js';
import { Player } from './player.js';
import { listen } from './events.js';

const $ = (selector) => document.querySelector(selector);
const SHAPE = { play: '<path d="M4 2.5v11l9-5.5z"/>', pause: '<path d="M4 3h3v10H4zM9 3h3v10H9z"/>' };
const LABEL_AFTER = 300; // ms: a shorter wait needs no words
const DRAG_FROM = 4; // px: a shorter drag is a click
const SHORTEST = 0.02; // seconds: of a view and of a selected part
const MARKS = [100, 1000, 10000]; // hertz, beside the spectrogram

const player = new Player();
const url = new URL(location);
// An app can show this page as /?studio#NAME. It has its own list of files, and it alone changes the open one.
const inStudio = url.searchParams.has('studio');
document.documentElement.toggleAttribute('data-studio', inStudio);
let pieces = [], name = '', piece = null, view = { from: 0, to: 1 }, colors = palette(), asked = 0;
let muted = new Set(), solo = new Set();
let studio = null; // the comments of the app around this page. With them a press on a lane marks a place, and only the ruler moves the playback
let preview = null; // { from, to, row }: the part that the user draws for a comment
let blind = ''; // why there are no pictures; the sound plays without them

const nameOf = (path) => path.split('/').at(-1).replace(/\.js$/, '');
const element = (tag, props = {}, ...children) => { const el = Object.assign(document.createElement(tag), props); el.append(...children); return el; };
const clamp = (x, low, high) => Math.min(high, Math.max(low, x));

// The list

async function listPieces() {
  pieces = await (await fetch('/pieces')).json();
  const folders = Map.groupBy(pieces, (path) => path.split('/').slice(0, -1).join('/'));
  const rows = [...folders].flatMap(([folder, paths]) => [
    element('h2', { textContent: folder || 'sounds', title: `sounds/${folder}` }),
    ...paths.map((path) => element('button', { textContent: nameOf(path), title: `sounds/${path}`, onclick: () => open(nameOf(path)) })),
  ]);
  const focused = document.activeElement.closest('nav button')?.textContent;
  $('#pieces').replaceChildren(...(rows.length ? rows : [element('p', { textContent: 'No sounds yet. A script in sounds/ appears here.' })]));
  markPiece();
  if (focused) [...document.querySelectorAll('nav button')].find((b) => b.textContent === focused)?.focus();
}
const markPiece = () => document.querySelectorAll('nav button').forEach((b) => {
  b.setAttribute('aria-current', b.textContent === name);
  if (b.textContent === name) b.scrollIntoView({ block: 'nearest' });
});

// Loading. The old sound stays and plays on until the new one is ready; an answer that comes too late is dropped.

async function open(next, { retry = false } = {}) {
  const turn = ++asked, other = next !== name;
  if (other) {
    player.pause();
    player.part = null;
    player.seek(0);
    $('#lanes').inert = true;
    $('#lanes').style.opacity = 0.4;
  }
  name = next;
  history.replaceState(null, '', `#${name}`);
  document.title = `${name} · llm-sound`;
  $('#name').textContent = name;
  markPiece();
  const label = setTimeout(() => { $('#status').textContent = 'Rendering…'; }, LABEL_AFTER);
  try {
    const answer = await fetch(`/render/${name}`, { method: retry ? 'POST' : 'GET' });
    if (!answer.ok) throw new Error(await answer.text());
    const report = await answer.json(), file = (path) => `/files/${name}/${path}`;
    const [mix, ...tracks] = await Promise.all(['mix.wav', ...report.tracks.map((t) => t.file)].map((path) => player.decode(file(path))));
    if (turn !== asked) return;
    show(report, mix, tracks, other || !piece);
    showError(null);
    studio?.ready();
  } catch (error) {
    if (turn === asked) showError(error);
  } finally {
    clearTimeout(label);
    if (turn === asked) { $('#status').textContent = blind; window.ready = name; }
  }
}

function showError(error) {
  $('#error').hidden = !error;
  if (!error) return;
  const [first, ...rest] = error.message.split('\n');
  const reason = [first, ...rest].find((line) => /Error:/.test(line)) ?? first;
  $('#error p').textContent = `${name} cannot be played. ${reason.replace(/^\w*Error: /, '')}${player.seconds && piece?.name === name ? ' You hear the last version that worked.' : ''}`;
  $('#error pre').textContent = error.message;
}
$('#error button').onclick = () => open(name, { retry: true });

const decibels = (x) => (x === null ? '—' : x.toFixed(1).replace('-', '−'));

function show(report, mix, tracks, fresh) {
  const before = piece;
  before?.waves.forEach(forget);
  piece = { ...report, waves: [mix, ...tracks].map((sound) => upload(sound, sound === mix)) };
  const known = new Set(report.tracks.map((t) => t.name));
  if (fresh) { muted = new Set(); solo = new Set(); view = { from: 0, to: report.seconds }; player.loop = report.loop; }
  else {
    muted = muted.intersection(known);
    solo = solo.intersection(known);
    if (view.to === before.seconds && !view.from) view.to = report.seconds;
    view.to = Math.min(view.to, report.seconds);
    if (view.to - view.from < SHORTEST) view = { from: 0, to: report.seconds };
    if (player.part?.to > report.seconds) player.part = null;
  }
  player.load(Object.fromEntries([['', mix], ...report.tracks.map((t, i) => [t.name, tracks[i]])]));
  $('#numbers').textContent = `${report.seconds.toFixed(2)} s${report.bpm ? ` · ${report.bpm} bpm` : ''} · ${report.lufs === null ? `${decibels(report.rms)} dB RMS` : `${decibels(report.lufs)} LUFS`} · peak ${decibels(report.truePeak)} dB`;
  $('#lanes').inert = false;
  $('#lanes').style.opacity = '';
  buildLanes();
  hear();
  showControls();
}

// Lanes

const lane = (kind, label, ...buttons) => element('section', { className: `lane ${kind}` }, element('div', {}, element('span', { textContent: label, title: label }), ...buttons),
  element('div', { className: 'draw' }, element('canvas')));

function buildLanes() {
  const spectrum = lane('spectrum', 'Spectrum'), { low, high } = PITCH;
  if (window.card) spectrum.querySelector('span').title = `Drawn by ${window.card}`;
  for (const hertz of MARKS) {
    const mark = element('i', { textContent: hertz < 1000 ? hertz : `${hertz / 1000}k` });
    mark.style.top = `${100 * (1 - Math.log(hertz / low) / Math.log(high / low))}%`;
    spectrum.firstChild.append(mark);
  }
  const tracks = piece.tracks.map(({ name: track }) => {
    const toggle = (set, letter, title) => element('button', { textContent: letter, title, onclick: () => { if (!set.delete(track)) set.add(track); hear(); } });
    return lane('track', track, element('div', { className: 'button-plate' }, toggle(muted, 'M', `Mute ${track}`), toggle(solo, 'S', `Solo ${track}. Single tracks play without the master.`)));
  });
  $('#lanes').replaceChildren(element('div', { id: 'rows' }, lane('ruler', ''), spectrum, lane('mix', 'Mix'), ...tracks,
    element('div', { id: 'over' }, element('div', { id: 'part', hidden: true }), element('div', { id: 'head' }))));
  sizes.disconnect();
  sizes.observe($('#rows'));
}

function hear() {
  const names = piece.tracks.map((t) => t.name), heard = new Set(names.filter((n) => (solo.size ? solo.has(n) : !muted.has(n))));
  player.hear(heard.size === names.length ? null : heard);
  document.querySelectorAll('.track').forEach((row, i) => {
    const [mute, alone] = row.querySelectorAll('button');
    mute.setAttribute('aria-pressed', muted.has(names[i]));
    alone.setAttribute('aria-pressed', solo.has(names[i]));
    row.toggleAttribute('data-silent', !heard.has(names[i]));
  });
  tell();
}

function draw() {
  if (!piece) return;
  const canvases = [...document.querySelectorAll('.lane canvas')], [ruler, spectrum, mix, ...tracks] = canvases;
  drawRuler(ruler, view, piece, colors.css);
  drawSpectrum(spectrum, piece.waves[0], view, colors);
  drawWave(mix, piece.waves[0], view, colors.ink);
  const loudest = Math.max(0.05, ...piece.tracks.map((t) => 10 ** (t.peak / 20))); // one scale, so that the tracks compare
  piece.tracks.forEach(({ notes }, i) => {
    const color = notes.some((n) => n.midi !== undefined) ? colors.faint : colors.dim; // the notes lie over the wave
    drawWave(tracks[i], piece.waves[i + 1], view, color, { peak: loudest, notes, accent: colors.accent });
  });
  showPlace();
  studio?.drawn();
}
const sizes = new ResizeObserver(draw);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  colors = palette();
  draw();
});

// Time

const axis = () => $('#over').getBoundingClientRect();
const timeAt = (x) => { const { left, width } = axis(); return clamp(view.from + ((x - left) / width) * (view.to - view.from), 0, piece.seconds); };
const xOf = (time) => ((time - view.from) / (view.to - view.from)) * axis().width;

function showPlace() {
  const part = studio ? preview : player.part, over = $('#part');
  $('#head').style.transform = `translateX(${xOf(player.time)}px)`;
  over.hidden = !part;
  if (part) Object.assign(over.style, { transform: `translateX(${xOf(part.from)}px)`, width: `${xOf(part.to) - xOf(part.from)}px` });
  if (preview) Object.assign(over.style, { top: `${preview.row.offsetTop}px`, height: `${preview.row.offsetHeight}px` });
  $('#clock').textContent = `${player.time.toFixed(2)} / ${piece.seconds.toFixed(2)} s`;
}

function look(from, to) {
  const wide = clamp(to - from, SHORTEST, piece.seconds), start = clamp(from, 0, piece.seconds - wide);
  view = { from: start, to: start + wide };
  studio?.turned();
  draw();
  showControls();
}

/** One press: `move(time)` for each step of a drag, `end(time, dragged)` after it. Without `cancel` a lost pointer ends the press as usual. */
function press(e, { move, end, cancel = end }) {
  const { target, clientX: x } = e;
  let dragged = false;
  target.setPointerCapture(e.pointerId);
  const done = (what) => (up) => {
    target.onpointermove = target.onpointerup = target.onpointercancel = null;
    removeEventListener('keydown', escape, true);
    what(timeAt(up.clientX ?? x), dragged);
    showPlace();
    showControls();
  };
  const escape = (key) => { if (key.key === 'Escape' && cancel !== end) { key.stopImmediatePropagation(); done(cancel)(key); } };
  addEventListener('keydown', escape, true);
  target.onpointermove = (to) => {
    dragged ||= Math.abs(to.clientX - x) > DRAG_FROM;
    if (dragged) move(timeAt(to.clientX));
  };
  target.onpointerup = done(end);
  target.onpointercancel = done(cancel);
}
const between = (a, b) => ({ from: Math.min(a, b), to: Math.max(a, b) });

function select(e) {
  const from = timeAt(e.clientX);
  press(e, {
    move(to) { if (Math.abs(to - from) > SHORTEST) { player.part = between(from, to); showPlace(); showControls(); } },
    end(_, dragged) {
      if (dragged) return player.set({ part: player.part });
      player.set({ part: null });
      player.seek(from);
    },
  });
}
function seek(e) {
  const go = (time) => { player.seek(time); showPlace(); };
  go(timeAt(e.clientX));
  press(e, { move: go, end() {} });
}
// As in Agent Runner: a click comments on a moment, or opens the comment that is there, and a drag comments on a part.
function mark(e, row) {
  const from = timeAt(e.clientX);
  player.pause();
  press(e, {
    move(to) { preview = { ...between(from, to), row }; showPlace(); },
    end(to, dragged) { preview = null; if (dragged) studio.draw(studio.placeIn(row, from, to)); else studio.click(e.clientX, e.clientY); },
    cancel() { preview = null; },
  });
}
$('#lanes').onpointerdown = (e) => {
  const row = e.target.closest('.draw')?.parentElement;
  if (!piece || e.button || !row) return;
  if (!studio) select(e); else if (row.matches('.ruler')) seek(e); else mark(e, row);
};
$('#lanes').addEventListener('scroll', () => { studio?.turned(); studio?.drawn(); });
$('#lanes').addEventListener('wheel', (e) => {
  if (!piece || !(e.ctrlKey || e.shiftKey || e.deltaX)) return; // a plain wheel scrolls the lanes
  e.preventDefault();
  const wide = view.to - view.from;
  if (e.ctrlKey) {
    const at = timeAt(e.clientX), next = clamp(wide * 1.002 ** e.deltaY, SHORTEST, piece.seconds), from = at - ((at - view.from) * next) / wide;
    look(from, from + next);
  } else {
    const by = ((e.deltaX || e.deltaY) / axis().width) * wide;
    look(view.from + by, view.to + by);
  }
}, { passive: false });

// Transport

const disable = (button, reason, otherwise) => { button.setAttribute('aria-disabled', Boolean(reason)); button.title = reason || otherwise; };
function showControls() {
  $('#play').innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${SHAPE[player.playing ? 'pause' : 'play']}</svg>`;
  disable($('#play'), !piece && 'Nothing to play yet', player.playing ? 'Pause (Space)' : 'Play (Space)');
  $('#play').setAttribute('aria-label', $('#play').title);
  $('#loop').setAttribute('aria-pressed', player.loop);
  disable($('#all'), (!piece || view.to - view.from >= piece.seconds) && 'The whole sound is in view. Ctrl + wheel zooms in', 'Show the whole sound (0)');
  const { part } = player;
  $('#hint').textContent = studio ? 'Click or drag on a wave to mark it. M marks what plays now.' : part ? `Selected ${part.from.toFixed(2)}–${part.to.toFixed(2)} s. Esc clears` : 'Drag to select a part, Ctrl + wheel to zoom';
  tell();
}
function toggle() {
  if (!piece || $('#lanes').inert) return; // inert: another sound is on its way, and the player still has the old one
  if (player.playing) player.pause(); else player.play();
  showControls();
}
const toggleLoop = () => { player.set({ loop: !player.loop }); showControls(); };
const showAll = () => piece && look(0, piece.seconds);
$('#play').onclick = toggle;
$('#loop').onclick = toggleLoop;
$('#all').onclick = showAll;

const step = () => (piece.bpm ? piece.beat : piece.seconds / 50);
const KEYS = {
  Space: toggle, KeyL: toggleLoop, Digit0: showAll,
  Home: () => player.seek(0), End: () => player.seek(piece.seconds),
  ArrowLeft: () => player.seek(player.time - step()), ArrowRight: () => player.seek(player.time + step()),
  Escape: () => { if (!studio) player.set({ part: null }); showControls(); },
  KeyM: () => { if (!studio) return; player.pause(); studio.draw(studio.placeIn($('.lane.mix'), player.time)); showControls(); },
};
addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !piece || !KEYS[e.code]) return;
  e.preventDefault(); // also on a button that has the focus: Space always plays, Enter presses
  KEYS[e.code]();
  showPlace();
  tell();
});

(function frame() {
  requestAnimationFrame(frame);
  if (!player.playing) return;
  if (!player.loop && player.time >= (player.part?.to ?? player.seconds)) { player.pause(); showControls(); }
  showPlace();
})();

// What the agent reads at /state when the user talks about what he hears.
let telling = null;
function tell() {
  clearTimeout(telling);
  telling = setTimeout(() => fetch('/state', { method: 'POST', body: JSON.stringify({
    piece: name, path: pieces.find((p) => nameOf(p) === name), time: player.time, playing: player.playing, loop: player.loop,
    selected: player.part, view, muted: [...muted], solo: [...solo], error: $('#error').hidden ? null : $('#error pre').textContent, card: window.card,
  }) }).catch(() => {}), 150); // the server is away: the next change tells it
}
setInterval(() => player.playing && tell(), 1000);

const events = listen();
let away = false;
events.onerror = () => { away = true; $('#status').textContent = 'The server is away. Start it with npm start'; };
events.onopen = () => { if (away) location.reload(); };
events.onmessage = async ({ data }) => {
  const { reload, changed } = JSON.parse(data);
  if (reload) return location.reload();
  await listPieces();
  if (inStudio && changed.length && !changed.includes(name)) return;
  const next = changed.includes(name) || !changed.length ? name : changed[0];
  if (pieces.some((path) => nameOf(path) === next)) open(next);
};
addEventListener('hashchange', () => open(decodeURIComponent(location.hash.slice(1))));

/** For tools/look.mjs: shows a part of the sound. */
window.look = look;

window.card = await start().catch((error) => { blind = error.message; return null; }); // the graphics card that draws
if (inStudio && parent !== window) {
  let opened = null; // the key of the open comment
  studio = await connect({
    lanes: $('#lanes'), piece: () => piece, view: () => view, timeAt, look,
    silent: () => (player.heard ? piece.tracks.map((t) => t.name).filter((track) => !player.heard.has(track)) : []),
    paint(other = null) {
      const mine = view;
      view = other ?? mine;
      draw();
      view = mine;
    },
    // As in Agent Runner: an open comment stops the sound, and then only its part plays.
    open(place) {
      if (place && place.key !== opened) player.pause();
      opened = place?.key ?? null;
      const part = place?.to === undefined ? null : { from: place.from, to: place.to };
      if (player.playing) player.set({ part }); else player.part = part;
      showControls();
    },
  }).catch((error) => { console.error(error); return null; });
}
showControls();
await listPieces();
const wanted = decodeURIComponent(url.hash.slice(1)), first = pieces.find((path) => nameOf(path) === wanted) ?? pieces[0];
if (first) open(nameOf(first));
