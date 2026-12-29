// Where sound comes from. All sources are mono, except `unison`. Pitches are controls in hertz: a number, a function of time or a sound.
import { RATE, control, samplesIn, silence } from './signal.js';

// Rounds the corner of a jump over two samples (PolyBLEP). Without it, saws and squares get false tones (aliasing).
function corner(phase, step) {
  if (phase < step) { const x = phase / step; return x + x - x * x - 1; }
  if (phase > 1 - step) { const x = (phase - 1) / step; return x * x + x + x + 1; }
  return 0;
}

const SHAPES = {
  sine: (p) => Math.sin(2 * Math.PI * p),
  triangle: (p) => 1 - 4 * Math.abs(((p + 0.25) % 1) - 0.5),
  saw: (p, step) => 2 * p - 1 - corner(p, step),
  square: (p, step, width) => (p < width ? 1 : -1) + corner(p, step) - corner((p + 1 - width) % 1, step),
};

/** An oscillator: `sine` (pure), `triangle` (soft), `saw` (bright, full), `square` (hollow; `width` 0..1 makes it nasal). */
export function osc(shape, hz, seconds, { phase = 0, width = 0.5 } = {}) {
  const wave = SHAPES[shape];
  if (!wave) throw new Error(`No oscillator "${shape}". There are: ${Object.keys(SHAPES).join(', ')}`);
  const pitch = control(hz), still = typeof hz === 'number', out = new Float32Array(samplesIn(seconds));
  let p = phase % 1, step = pitch(0) / RATE;
  for (let i = 0; i < out.length; i++) {
    if (!still) step = pitch(i) / RATE;
    out[i] = wave(p, step, width);
    p += step;
    if (p >= 1) p -= Math.floor(p);
  }
  return out;
}

/** Several detuned oscillators across the stereo field: wide pads and leads. `cents` is the distance of the outer voices from `hz`. */
export function unison(random, shape, hz, seconds, { voices = 5, cents = 12, spread = 0.8 } = {}) {
  const pitch = control(hz), out = [silence(seconds), silence(seconds)];
  for (let v = 0; v < voices; v++) {
    const place = voices === 1 ? 0 : (2 * v) / (voices - 1) - 1, ratio = 2 ** ((cents * place) / 1200); // place: -1..1
    const voice = osc(shape, typeof hz === 'number' ? hz * ratio : (t) => pitch(t * RATE) * ratio, seconds, { phase: random() });
    const angle = ((spread * place * (v % 2 ? -1 : 1) + 1) * Math.PI) / 4, level = Math.SQRT2 / Math.sqrt(voices);
    const toLeft = level * Math.cos(angle), toRight = level * Math.sin(angle);
    for (let i = 0; i < voice.length; i++) { out[0][i] += voice[i] * toLeft; out[1][i] += voice[i] * toRight; }
  }
  return out;
}

/** Noise: `white` hisses, `pink` is even to the ear like rain, `brown` rumbles. */
export function noise(random, seconds, color = 'white') {
  const out = new Float32Array(samplesIn(seconds));
  const white = () => random() * 2 - 1;
  if (color === 'white') return out.map(white);
  if (color === 'brown') {
    let level = 0;
    return out.map(() => { level = (level + 0.02 * white()) / 1.02; return level * 3.5; });
  }
  if (color !== 'pink') throw new Error(`No noise "${color}". There are: white, pink, brown`);
  let a = 0, b = 0, c = 0; // the economy filter of Paul Kellet
  return out.map(() => {
    const w = white();
    a = 0.99765 * a + w * 0.099046;
    b = 0.963 * b + w * 0.2965164;
    c = 0.57 * c + w * 1.0526913;
    return (a + b + c + w * 0.1848) * 0.25;
  });
}

/** Two sines, one bends the other: bells, electric pianos, metal. `ratio` of the bending one (whole = in tune), `index` = brightness, a control. */
export function fm(hz, seconds, { ratio = 1, index = 2 } = {}) {
  const pitch = control(hz), depth = control(index), out = new Float32Array(samplesIn(seconds));
  let carrier = 0, bender = 0;
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.sin(carrier + depth(i) * Math.sin(bender));
    const step = (2 * Math.PI * pitch(i)) / RATE;
    carrier += step;
    bender += step * ratio;
  }
  return out;
}

/** A plucked string (Karplus-Strong). `ring`: seconds to -60 dB. `bright` 0..1: how slowly its high tones die. */
export function pluck(random, hz, seconds, { ring = 2, bright = 0.6 } = {}) {
  const period = RATE / hz, soft = 0.7 * (1 - bright), keep = 0.001 ** (1 / (hz * ring));
  const delay = period - soft / (1 - soft); // the filter in the loop delays too
  const whole = Math.floor(delay), part = delay - whole;
  const out = new Float32Array(samplesIn(seconds));
  let last = 0;
  for (let i = 0; i < out.length; i++) {
    const back = (out[i - whole] ?? 0) * (1 - part) + (out[i - whole - 1] ?? 0) * part;
    last = last * soft + back * (1 - soft);
    out[i] = last * keep + (i < period ? random() * 2 - 1 : 0);
  }
  return out;
}

/**
 * A struck thing: a list of its tones as `[ratio, level, ring]`, where `ring` is in seconds to -60 dB. Ratios that are not whole sound
 * like metal, wood or glass, and short rings like wood.
 */
export function modes(hz, seconds, tones) {
  const out = new Float32Array(samplesIn(seconds));
  for (const [ratio, level, ring] of tones) {
    const step = (2 * Math.PI * hz * ratio) / RATE, keep = 0.001 ** (1 / (ring * RATE));
    if (step >= Math.PI) continue; // too high for the sample rate
    let loud = level;
    for (let i = 0; i < out.length; i++) { out[i] += loud * Math.sin(step * i); loud *= keep; }
  }
  return out;
}
