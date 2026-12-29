// The soft shadow that one thing drops on another. It ties things together more than any line.
import { blur, css, shape } from 'llm-2d';

/**
 * art, name, contours of the things that drop it (a list of closed lines), and:
 *   by      how far the shadow moves, [dx, dy]
 *   soft    how far its edge fades, in units
 *   color, alpha
 * Give `clip` the layer that it falls on. It lies on it with `multiply`.
 */
export function shadow(art, name, contours, { by = [-6, 14], soft = 10, color, alpha = 0.6, ...options }) {
  art.draw(name, (c) => {
    c.translate(...by);
    c.fillStyle = css(color);
    contours.forEach((contour) => c.fill(shape(contour)));
  }, { blend: 'multiply', opacity: alpha, ...options, filters: [...blur(soft), ...(options.filters ?? [])] });
}
