// Each track gives an SVG attribute at an absolute time in seconds. No frame depends on an earlier frame.
const times = new WeakMap();
const SVG = 'http://www.w3.org/2000/svg';

/** Linear interpolation between [second, value] pairs. Hold the nearest value outside their range. */
export function keyframes(keys) {
  if (!keys.length || keys.some(([time, value], i) =>
    !Number.isFinite(time) || !Number.isFinite(value) || (i && time <= keys[i - 1][0]))) {
    throw new Error('Use numeric keyframes with times in increasing order');
  }
  const valueAt = (time) => {
    const next = keys.findIndex(([t]) => t >= time);
    if (next < 0) return keys.at(-1)[1];
    if (next === 0) return keys[0][1];
    const [start, a] = keys[next - 1], [end, b] = keys[next];
    return a + (b - a) * ((time - start) / (end - start));
  };
  times.set(valueAt, keys.map(([time]) => time));
  return valueAt;
}

/** A transform track. Progress is a fraction of path length. The positive x axis points along the path. */
export function follow(d, progress, { turn = true } = {}) {
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength(), delta = Math.min(0.1, length / 1000);
  if (!length) throw new Error('The motion path has no length');
  const valueAt = (time) => {
    const distance = length * Math.min(1, Math.max(0, progress(time)));
    const { x, y } = path.getPointAtLength(distance), move = `translate(${x} ${y})`;
    if (!turn) return move;
    const a = path.getPointAtLength(Math.max(0, distance - delta));
    const b = path.getPointAtLength(Math.min(length, distance + delta));
    return `${move} rotate(${Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI})`;
  };
  if (times.has(progress)) times.set(valueAt, times.get(progress));
  return valueAt;
}

function motions(attributes) {
  return Object.entries(attributes).map(([name, value]) => {
    const keys = times.get(value);
    return keys ? { name, start: keys[0], end: keys.at(-1), keys } : { name };
  });
}

// Keep instances (<use>) separate. The definition and its internal IDs are not painted layers.
function hierarchy(root, tracks, labels, duration) {
  const layers = [], ids = new Set(), intervals = [];
  function visit(parent, list) {
    for (const element of parent.children) {
      if (!(element instanceof SVGGraphicsElement) ||
          element.matches('defs, symbol, clipPath, mask, pattern, marker')) continue;
      const { id } = element;
      if (!id) {
        visit(element, list);
        continue;
      }
      if (ids.has(id)) throw new Error('Duplicate SVG layer: ' + id);
      ids.add(id);
      const data = Object.hasOwn(labels, id) ? labels[id] : {};
      const { name = element.getAttribute('aria-label') || id, start = 0, end = duration } = data;
      if (![start, end].every(Number.isFinite) || start < 0 || end < start || end > duration) {
        throw new Error('Invalid layer interval: ' + id);
      }
      const children = [];
      const automatic = Object.hasOwn(tracks, id) ? motions(tracks[id]) : [];
      list.push({ id, name, start, end, tracks: data.tracks ?? automatic, children });
      if (start > 0 || end < duration) {
        const original = element.style.display;
        intervals.push(time => {
          element.style.display = time < start || time > end ? 'none' : original;
        });
      }
      visit(element, children);
    }
  }
  visit(root, layers);
  for (const id of Object.keys(labels)) if (!ids.has(id)) throw new Error('No painted layer: ' + id);
  return { layers, intervals };
}

/** Make a clip from the contents of an SVG and tracks by element ID, then attribute name. */
export function animation({ width, height, duration, svg, tracks = {}, layers: labels = {} }) {
  if (![width, height, duration].every((n) => Number.isFinite(n) && n > 0)) throw new Error('Use positive width, height and duration');
  const root = document.createElementNS(SVG, 'svg');
  root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  root.setAttribute('width', width);
  root.setAttribute('height', height);
  root.innerHTML = svg;
  const { layers, intervals } = hierarchy(root, tracks, labels, duration);
  const changes = Object.entries(tracks).flatMap(([id, attributes]) => {
    const element = root.getElementById(id);
    if (!element) throw new Error(`The SVG has no element with id="${id}"`);
    return Object.entries(attributes).map(([name, value]) => (time) => element.setAttribute(name, value(time)));
  });
  const seek = (time) => {
    const at = Math.max(0, Math.min(time, duration));
    for (const change of changes) change(at);
    for (const setPresence of intervals) setPresence(at);
  };
  seek(0);
  return { root, width, height, duration, seek, layers };
}
