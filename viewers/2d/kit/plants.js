import { heightAt, mix, scatter, shift } from 'llm-2d';

/** One blade of grass from its root: `lean` is how far the tip goes sideways, in heights. */
export function blade(brush, [x, y], { height, lean, width, color, tip }) {
  const points = [0, 0.25, 0.5, 0.75, 1].map((t) => [x + lean * height * t * t, y - height * (t - 0.18 * Math.abs(lean) * t * t)]);
  brush(points, { width, color, end: tip, pressure: 'blade', dry: 0, texture: 0.05 });
}

/**
 * A meadow under the line `ground` (points from left to right), painted from the back to the front: blades grow taller towards the viewer.
 *   wind    noise field that leans the blades together, so that gusts are visible
 *   colors  { root, far, near, tip }
 *   gap     distance between tufts at the back; `tall` the height of the front blades
 */
export function meadow(brush, { rng, size, ground, wind, colors, gap = 9, tall = 74 }) {
  const top = Math.min(...ground.map(([, y]) => y)), span = size[1] - top;
  const depth = (x, y) => Math.min(1, Math.max(0, (y - heightAt(ground, x)) / (span * 0.6)));
  const roots = scatter(rng, [-20, top, size[0] + 40, span + 40], (x, y) => gap * (1 + 1.1 * depth(x, y)), (x, y) => y > heightAt(ground, x) - 2);
  for (const [x, y] of roots.sort((a, b) => a[1] - b[1])) {
    const near = depth(x, y), gust = wind(x / 260, y / 120), color = mix(colors.far, colors.near, near);
    for (let i = 0; i < 4; i++) {
      blade(brush, [x + rng.spread(gap), y + rng.spread(4)], {
        height: (0.28 + 0.72 * near) * tall * rng.range(0.55, 1.15), lean: 0.22 + gust * 0.35 + rng.spread(0.35), width: 2.2 + near * 3.2,
        color: mix(colors.root, color, rng.range(0.2, 0.7)), tip: shift(mix(color, colors.tip, Math.max(0, gust * 0.55 + rng.range(0, 0.45))), { light: rng.spread(0.05) }),
      });
    }
  }
}

/** A flower with a bent stem and a head of short petals around `at`. */
export function flower(brush, rng, [x, y], { height, color, stem, lean = 0.2 }) {
  const head = [x + lean * height, y - height], petal = height * 0.17;
  brush([[x, y], [x + lean * height * 0.3, y - height * 0.55], head], { width: 2.2, color: stem, pressure: 'even', dry: 0 });
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + rng.spread(0.4), reach = petal * rng.range(0.8, 1.25);
    brush([head, [head[0] + Math.cos(angle) * reach, head[1] + Math.sin(angle) * reach * 0.7]], { width: petal * 1.1, color: shift(color, { light: rng.spread(0.08) }), pressure: 'leaf', dry: 0 });
  }
  brush([[head[0] - petal * 0.3, head[1]], [head[0] + petal * 0.3, head[1]]], { width: petal * 0.5, color: '#5a2f33', pressure: 'leaf', dry: 0 });
}
