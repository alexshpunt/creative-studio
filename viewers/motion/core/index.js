// Each track gives an SVG attribute at an absolute time in seconds. No frame depends on an earlier frame.
const SVG = 'http://www.w3.org/2000/svg';

/** Linear interpolation between [second, value] pairs. Hold the nearest value outside their range. */
export function keyframes(keys) {
  if (!keys.length || keys.some(([time, value], i) =>
    !Number.isFinite(time) || !Number.isFinite(value) || (i && time <= keys[i - 1][0]))) {
    throw new Error('Use numeric keyframes with times in increasing order');
  }
  return (time) => {
    const next = keys.findIndex(([t]) => t >= time);
    if (next < 0) return keys.at(-1)[1];
    if (next === 0) return keys[0][1];
    const [start, a] = keys[next - 1], [end, b] = keys[next];
    return a + (b - a) * ((time - start) / (end - start));
  };
}

/** A transform track. Progress is a fraction of path length. The positive x axis points along the path. */
export function follow(d, progress, { turn = true } = {}) {
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength(), delta = Math.min(0.1, length / 1000);
  if (!length) throw new Error('The motion path has no length');
  return (time) => {
    const distance = length * Math.min(1, Math.max(0, progress(time)));
    const { x, y } = path.getPointAtLength(distance), move = `translate(${x} ${y})`;
    if (!turn) return move;
    const a = path.getPointAtLength(Math.max(0, distance - delta));
    const b = path.getPointAtLength(Math.min(length, distance + delta));
    return `${move} rotate(${Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI})`;
  };
}

/** Make a clip from the contents of an SVG and tracks by element ID, then attribute name. */
export function animation({ width, height, duration, svg, tracks }) {
  if (![width, height, duration].every((n) => Number.isFinite(n) && n > 0)) throw new Error('Use positive width, height and duration');
  const root = document.createElementNS(SVG, 'svg');
  root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  root.setAttribute('width', width);
  root.setAttribute('height', height);
  root.innerHTML = svg;
  const changes = Object.entries(tracks).flatMap(([id, attributes]) => {
    const element = root.getElementById(id);
    if (!element) throw new Error(`The SVG has no element with id="${id}"`);
    return Object.entries(attributes).map(([name, value]) => (time) => element.setAttribute(name, value(time)));
  });
  const seek = (time) => {
    const at = Math.max(0, Math.min(time, duration));
    for (const change of changes) change(at);
  };
  seek(0);
  return { root, width, height, duration, seek };
}
