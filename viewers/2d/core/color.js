// Colours. A colour is '#rrggbb' or [r, g, b] with 0..1, always sRGB as in CSS and Photoshop.
// Mixing goes through OKLab, so blue to orange does not pass through dead grey-green and equal steps look equal.

const toLinear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const clamp = (v) => Math.min(1, Math.max(0, v));

/** Any colour as [r, g, b]. */
export function rgb(color) {
  if (Array.isArray(color)) return color;
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw new Error(`A colour is '#rrggbb' or [r, g, b], not ${JSON.stringify(color)}`);
  return [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
}

/** A colour for Canvas2D. */
export const css = (color, alpha = 1) => `rgb(${rgb(color).map((v) => Math.round(clamp(v) * 255)).join(' ')} / ${alpha})`;

export function toOklab(color) {
  const [r, g, b] = rgb(color).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromOklab([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => clamp(toGamma(Math.max(0, v))));
}

/** The colour between `a` and `b`. */
export function mix(a, b, t) {
  const from = toOklab(a), to = toOklab(b);
  return fromOklab(from.map((v, i) => v + (to[i] - v) * t));
}

/** Two paints stirred together, by how much light they swallow (Kubelka and Munk): blue and yellow give green, and dark paint wins. */
export function mixPigment(a, b, t) {
  const swallowed = (color) => rgb(color).map((v) => { const r = Math.min(0.996, Math.max(0.004, toLinear(v))); return (1 - r) ** 2 / (2 * r); });
  const from = swallowed(a), to = swallowed(b);
  return from.map((v, i) => { const k = v + (to[i] - v) * t; return clamp(toGamma(1 + k - Math.sqrt(k * k + 2 * k))); });
}

/** A gradient: `ramp([[0, '#123456'], [1, '#ffeedd']])` gives a function of the position. */
export function ramp(stops) {
  return (t) => {
    const next = stops.findIndex(([at]) => at >= t);
    if (next === 0) return rgb(stops[0][1]);
    if (next < 0) return rgb(stops.at(-1)[1]);
    const [from, a] = stops[next - 1], [to, b] = stops[next];
    return mix(a, b, (t - from) / (to - from));
  };
}

/** The same colour a little lighter (`light`, -1..1), more vivid (`vivid`, 1 is unchanged) or turned in hue (`turn`, degrees). */
export function shift(color, { light = 0, vivid = 1, turn = 0 }) {
  const [L, a, b] = toOklab(color), angle = (turn * Math.PI) / 180;
  const cos = Math.cos(angle) * vivid, sin = Math.sin(angle) * vivid;
  return fromOklab([clamp(L + light), a * cos - b * sin, a * sin + b * cos]);
}
