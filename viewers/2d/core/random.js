// Chance that repeats: the same seed gives the same picture on every machine and at every scale.
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';

function hash(text) {
  let h = 2166136261;
  for (const char of text) h = Math.imul(h ^ char.charCodeAt(0), 16777619);
  return h >>> 0;
}

/**
 * A source of chance. `seed` is a number or a text.
 *   rng()            0..1
 *   rng.range(a, b)  between a and b
 *   rng.spread(a)    -a..a, most values near 0
 *   rng.pick(list)   one of the list
 *   rng.shuffle(list) a new list in another order
 */
export function random(seed) {
  let state = hash(String(seed));
  const rng = () => { // mulberry32
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng.range = (a, b) => a + (b - a) * rng();
  rng.spread = (a) => (rng() + rng() + rng() - 1.5) / 1.5 * a;
  rng.pick = (list) => list[Math.floor(rng() * list.length)];
  rng.shuffle = (list) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  return rng;
}

/** Smooth noise for paths and fields in JavaScript: `noise(x, y)` is about -1..1, one wave is about 1 unit long. */
export function noiseField(seed) {
  const simplex = new SimplexNoise({ random: random(`noise ${seed}`) });
  return (x, y = 0) => simplex.noise(x, y);
}

/** Points of a grid, each moved by chance: much cheaper than `scatter` and good enough where shapes overlap, such as brush strokes. */
export function jitter(rng, [left, top, width, height], gap) {
  const points = [];
  for (let y = top; y < top + height; y += gap) for (let x = left; x < left + width; x += gap) points.push([x + rng() * gap, y + rng() * gap]);
  return points;
}

/**
 * Points that are spread evenly by chance and never closer than `gap` (Poisson disc).
 * `box` is [x, y, width, height]. `gap` is a number or a function of the point, `inside(x, y)` can refuse a point.
 */
export function scatter(rng, box, gap, inside = () => true) {
  const [left, top, width, height] = box, gapAt = typeof gap === 'function' ? gap : () => gap;
  const TRIES = 12, points = [], cell = typeof gap === 'function' ? 16 : gap, grid = new Map();
  const key = (x, y) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  const crowded = (x, y, r) => {
    const reach = Math.ceil(r / cell), cx = Math.floor(x / cell), cy = Math.floor(y / cell);
    for (let i = cx - reach; i <= cx + reach; i++) for (let j = cy - reach; j <= cy + reach; j++) {
      if (grid.get(`${i},${j}`)?.some(([a, b]) => (a - x) ** 2 + (b - y) ** 2 < r * r)) return true;
    }
    return false;
  };
  const place = (x, y) => {
    if (x < left || y < top || x > left + width || y > top + height || crowded(x, y, gapAt(x, y))) return false;
    points.push([x, y]);
    const k = key(x, y);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push([x, y]);
    return true;
  };

  place(left + rng() * width, top + rng() * height);
  const open = [...points];
  while (open.length) {
    const i = Math.floor(rng() * open.length), [x, y] = open[i];
    let found = false;
    for (let n = 0; n < TRIES && !found; n++) {
      const angle = rng() * Math.PI * 2, r = gapAt(x, y) * (1 + rng());
      found = place(x + Math.cos(angle) * r, y + Math.sin(angle) * r);
    }
    if (found) open.push(points.at(-1));
    else open.splice(i, 1);
  }
  return points.filter(([x, y]) => inside(x, y));
}
