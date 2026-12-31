// The page: the list of the pieces, the lanes over one time axis, the transport, and the tracks as layers in the panel of the studio.
import { PITCH, drawRuler, drawSpectrum, drawWave, forget, palette, start, upload } from './draw.js';
import { connect } from './annotations.js';
import { Player } from './player.js';
import { listen } from './events.js';
import { inspector } from '/shared/inspector.js';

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
const inApp = inStudio && parent !== window;
document.documentElement.toggleAttribute('data-studio', inStudio);
let pieces = [], name = '', piece = null, view = { from: 0, to: 1 }, colors = palette(), asked = 0;
let studio = null; // the comments of the app around this page. With the comment tool a press on a lane marks a place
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
  if (fresh) { view = { from: 0, to: report.seconds }; player.loop = report.loop; }
  else {
    if (view.to === before.seconds && !view.from) view.to = report.seconds;
    view.to = Math.min(view.to, report.seconds);
    if (view.to - view.from < SHORTEST) view = { from: 0, to: report.seconds };
    if (player.part?.to > report.seconds) player.part = null;
  }
  player.load(Object.fromEntries([['', mix], ...report.tracks.map((t, i) => [t.name, tracks[i]])]));
  $('#numbers').textContent = `${report.seconds.toFixed(2)} s${report.bpm ? ` · ${report.bpm} bpm` : ''} · ${report.lufs === null ? `${decibels(report.rms)} dB RMS` : `${decibels(report.lufs)} LUFS`} · peak ${decibels(report.truePeak)} dB`;
  $('#lanes').inert = false;
  $('#lanes').style.opacity = '';
  loadLayers(fresh ? {} : { hidden: ui.hidden, solo: ui.soloed, selected: ui.selected });
  buildLanes();
  hear();
  showControls();
}

// Layers. They are the tracks of the script. The mix is the sum of them and no layer.

const ui = inspector({
  panel: $('#layers'), bar: $('footer'), audio: true,
  onSelect: markTrack,
  onVisibility: hear,
  onSeek: seekTo,
  onFit: () => piece && look(0, piece.seconds),
  onFrame(id) {
    const { from, to } = notesOf(piece.tracks.find((t) => t.name === id)) ?? { from: 0, to: piece.seconds };
    look(from, to);
  },
  onZoom(factor) {
    if (!piece) return;
    const isSeen = player.time >= view.from && player.time <= view.to;
    zoomAt(isSeen ? player.time : (view.from + view.to) / 2, factor);
  },
  onComment: inApp ? () => showControls() : undefined,
});

/** When the notes of the script play, or null for a track without notes: it plays once, and the script does not say how long. */
function notesOf({ notes, scored }) {
  const { seconds, loop } = piece;
  const inPiece = (start) => (loop ? ((start % seconds) + seconds) % seconds : Math.max(0, start)); // as core/render.js places them
  const played = notes.map((n) => ({ start: inPiece(n.start), seconds: n.seconds })).filter((n) => n.start < seconds);
  if (!scored || !played.length) return null;
  const starts = [...new Set(played.map((n) => n.start))].sort((a, b) => a - b);
  return { from: starts[0], to: played.reduce((end, n) => Math.max(end, Math.min(seconds, n.start + n.seconds)), 0), starts };
}

function loadLayers(kept) {
  const layers = piece.tracks.map((track) => {
    const notes = notesOf(track);
    return {
      id: track.name, name: track.name, start: 0, end: piece.seconds,
      tracks: notes ? [{ name: 'Notes', start: notes.from, end: notes.to, keys: notes.starts }] : [],
    };
  });
  $('#layers').style.setProperty('--rows', 2 + layers.length); // the ruler, and the notes of one track
  ui.load({ layers, duration: piece.seconds, ...kept });
}

function markTrack(id) {
  for (const row of document.querySelectorAll('.lane.track')) {
    const isChosen = row.dataset.track === id;
    row.toggleAttribute('data-chosen', isChosen);
    if (isChosen) row.scrollIntoView({ block: 'nearest' });
  }
  tell();
}

// Lanes

const lane = (kind, label) => element('section', { className: `lane ${kind}` }, element('div', {}, element('span', { textContent: label, title: label })),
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
    const row = lane('track', track);
    row.dataset.track = track;
    return row;
  });
  $('#lanes').replaceChildren(element('div', { id: 'rows' }, lane('ruler', ''), spectrum, lane('mix', 'Mix'), ...tracks,
    element('div', { id: 'over' }, element('div', { id: 'part', hidden: true }), element('div', { id: 'head' }))));
  markTrack(ui.selected);
  sizes.disconnect();
  sizes.observe($('#rows'));
}

function hear() {
  const names = piece.tracks.map((t) => t.name), heard = new Set(names.filter((n) => ui.visible(n)));
  player.hear(heard.size === names.length ? null : heard);
  document.querySelectorAll('.lane.track').forEach((row) => row.toggleAttribute('data-silent', !heard.has(row.dataset.track)));
  showControls();
}
const silent = () => (player.heard ? piece.tracks.map((t) => t.name).filter((track) => !player.heard.has(track)) : []);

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

/** The part that the user selected to hear. The app draws the part of an open comment itself. */
const ownPart = () => (player.part?.comment ? null : player.part);

function showPlace() {
  const part = preview ?? ownPart(), over = $('#part');
  $('#head').style.transform = `translateX(${xOf(player.time)}px)`;
  over.hidden = !part;
  if (part) Object.assign(over.style, { transform: `translateX(${xOf(part.from)}px)`, width: `${xOf(part.to) - xOf(part.from)}px` });
  over.toggleAttribute('data-comment', Boolean(preview));
  Object.assign(over.style, preview ? { top: `${preview.row.offsetTop}px`, height: `${preview.row.offsetHeight}px` } : { top: '', height: '' });
  ui.time(player.time);
  $('#clock').textContent = `${player.time.toFixed(2)} / ${piece.seconds.toFixed(2)} s`;
}

function look(from, to) {
  const wide = clamp(to - from, SHORTEST, piece.seconds), start = clamp(from, 0, piece.seconds - wide);
  view = { from: start, to: start + wide };
  studio?.turned();
  draw();
  showControls();
}

/** Shows `factor` times more detail. The moment `at` keeps its place on the screen. */
function zoomAt(at, factor) {
  const wide = view.to - view.from, next = clamp(wide / factor, SHORTEST, piece.seconds), from = at - ((at - view.from) * next) / wide;
  look(from, from + next);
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

function select(e, row) {
  const from = timeAt(e.clientX);
  press(e, {
    move(to) { if (Math.abs(to - from) > SHORTEST) { player.part = between(from, to); showPlace(); showControls(); } },
    end(_, dragged) {
      if (row.dataset.track) ui.select(row.dataset.track);
      if (dragged) return player.set({ part: player.part });
      player.set({ part: null });
      player.seek(from);
    },
  });
}
function seekTo(time) {
  const { part } = player;
  if (part && (time < part.from || time > part.to)) player.set({ part: null }); // a place outside of the part would not play
  player.seek(time);
  showPlace();
  showControls();
}
function seek(e) {
  seekTo(timeAt(e.clientX));
  press(e, { move: seekTo, end() {} });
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
  const row = e.target.closest('.lane');
  if (!piece || e.button || !row) return;
  if (!e.target.closest('.draw')) { if (row.dataset.track) ui.select(row.dataset.track); return; }
  if (studio && row.matches('.ruler')) seek(e); else if (studio && ui.commenting) mark(e, row); else select(e, row);
};
$('#lanes').addEventListener('scroll', () => { studio?.turned(); studio?.drawn(); });
$('#lanes').addEventListener('wheel', (e) => {
  if (!piece || !(e.ctrlKey || e.shiftKey || e.deltaX)) return; // a plain wheel scrolls the lanes
  e.preventDefault();
  if (e.ctrlKey) zoomAt(timeAt(e.clientX), 1.002 ** -e.deltaY);
  else {
    const wide = view.to - view.from, by = ((e.deltaX || e.deltaY) / axis().width) * wide;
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
  if (piece) ui.zoom((100 * piece.seconds) / (view.to - view.from));
  const part = ownPart();
  $('#hint').textContent = studio && ui.commenting ? 'Click or drag on a wave to mark it. M marks what plays now.'
    : part ? `Selected ${part.from.toFixed(2)}–${part.to.toFixed(2)} s. Esc clears`
    : player.heard ? 'Single tracks play without the master'
    : 'Drag to select a part, Ctrl + wheel to zoom';
  tell();
}
function toggle() {
  if (!piece || $('#lanes').inert) return; // inert: another sound is on its way, and the player still has the old one
  if (player.playing) player.pause(); else player.play();
  showControls();
}
const toggleLoop = () => { player.set({ loop: !player.loop }); showControls(); };
$('#play').onclick = toggle;
$('#loop').onclick = toggleLoop;

const step = () => (piece.bpm ? piece.beat : piece.seconds / 50);
const KEYS = {
  Space: toggle, KeyL: toggleLoop,
  Home: () => player.seek(0), End: () => player.seek(piece.seconds),
  ArrowLeft: () => player.seek(player.time - step()), ArrowRight: () => player.seek(player.time + step()),
  KeyM: () => { if (!studio) return; player.pause(); studio.draw(studio.placeIn($('.lane.mix'), player.time)); showControls(); },
};
// Before the panel, where Esc leaves solo and then the selected track: one press takes back one thing, the part first.
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || preview || !ownPart()) return;
  e.stopImmediatePropagation();
  player.set({ part: null });
  showPlace();
  showControls();
}, true);
addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !piece || !KEYS[e.code]) return;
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
    selected: player.part, view, track: ui.selected, muted: silent(), solo: ui.soloed, error: $('#error').hidden ? null : $('#error pre').textContent, card: window.card,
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
if (inApp) {
  let opened = null; // the key of the open comment
  studio = await connect({
    lanes: $('#lanes'), piece: () => piece, view: () => view, timeAt, look, silent,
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
      if (!place && ownPart()) return; // no comment is open, and the part is of the user
      const part = place?.to === undefined ? null : { from: place.from, to: place.to, comment: true };
      if (player.playing) player.set({ part }); else player.part = part;
      showControls();
    },
  }).catch((error) => { console.error(error); return null; });
}
showControls();
await listPieces();
const wanted = decodeURIComponent(url.hash.slice(1)), first = pieces.find((path) => nameOf(path) === wanted) ?? pieces[0];
if (first) open(nameOf(first));
