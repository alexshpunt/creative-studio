// Which layer the user means with a point of the picture, and which part of the picture a layer paints. `render.js` gives the pixels.
// They are premultiplied RGBA with 0..255, after the opacity and the clip of the layer.
import { NEUTRAL } from './blend.js';

const CLEAR = 128; // of 255: a layer that does as much covers what is under it for the eye
const SEEN = 12;   // of 255: less is the faint end of a soft edge

/** How much a layer does at the pixel `i`, 0..255. A black place of a layer that only adds light does nothing, although it has paint. */
export function strengthAt(blend, data, i = 0) {
  const alpha = data[i * 4 + 3], neutral = NEUTRAL[blend];
  if (neutral === undefined) return alpha;
  const base = alpha * neutral, r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
  return Math.max(Math.abs(r - base), Math.abs(g - base), Math.abs(b - base)) / Math.max(neutral, 1 - neutral);
}

/**
 * The layer under a point, or null. `found` is [{ layer, strength }] from the front to the back.
 * The front one that covers the rest wins, or else the strongest. A layer that reads 'below', such as a finish, paints the whole picture
 * again and would win everywhere, so it counts only when nothing else is there.
 */
export function layerAt(found) {
  const seen = found.filter(({ strength }) => strength >= SEEN), own = seen.filter(({ layer }) => !layer.uses.includes('below'));
  const these = own.length ? own : seen;
  const clear = these.find(({ strength }) => strength >= CLEAR);
  return (clear ?? these.reduce((best, each) => (best && best.strength >= each.strength ? best : each), null))?.layer ?? null;
}

/** The box [x, y, width, height] around all that a layer paints, or null for an empty one. */
export function boundsOf(blend, data, width, height) {
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      if (strengthAt(blend, data, i) < SEEN) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  return right < 0 ? null : [left, top, right - left + 1, bottom - top + 1];
}
