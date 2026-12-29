// Layers of sound effects. A good effect is two to five of them: an attack, a body, a tail.
import { RATE, addInto, bandpass, decay, drive, drop, gain, highpass, line, lowpass, mix, modes, noise, osc, pan, peakTo, samplesIn, sweep } from 'llm-sound';

/** The deep push of an explosion or a heavy landing. `low` in hertz. */
export const boom = ({ low = 38, from = 120, ring = 1.2 } = {}) => (n) =>
  peakTo(drive(gain(osc('sine', drop(from, low, 0.08), ring), decay(ring, { attack: 0.004 })), 2.2), n.velocity);

/** Air and fire: noise that darkens from `open` to `closed` hertz. */
export const blast = ({ ring = 1.5, open = 9000, closed = 250, dirt = 3 } = {}) => (n) =>
  peakTo(gain(lowpass(drive(noise(n.random, ring, 'pink'), dirt), drop(open, closed, ring * 0.16)), decay(ring, { attack: 0.003 })), n.velocity);

/** The first millisecond of a hit: it says how hard it was. */
export const crack = ({ ring = 0.03, tone = 3000 } = {}) => (n) =>
  peakTo(gain(highpass(noise(n.random, ring), tone), decay(ring, { attack: 0.0005 })), n.velocity);

/** Something passes: noise that rises until `top` (a part of `seconds`), then falls. It flies from `pan[0]` to `pan[1]`. */
export const whoosh = ({ seconds = 0.6, low = 300, high = 2600, top = 0.6, across = [-0.6, 0.6] } = {}) => (n) => {
  const peak = seconds * top;
  const pitch = (t) => (t < peak ? sweep(low, high, peak)(t) : sweep(high, low * 1.5, seconds - peak)(t - peak));
  const loud = line([[0, 0], [peak * 0.5, 0.2], [peak, 1], [seconds, 0]]);
  return peakTo(pan(gain(bandpass(noise(n.random, seconds, 'pink'), pitch, { q: 1.4 }), loud), line([[0, across[0]], [seconds, across[1]]])), n.velocity);
};

/** Struck metal. `hz` is used when the note has no pitch. */
export const clang = ({ hz = 420, ring = 0.9 } = {}) => (n) => {
  const tones = [1, 1.51, 2.32, 2.76, 4.07, 5.4, 6.81].map((ratio, i) => [ratio * n.random.between(0.99, 1.01), 1 / (1 + i * 0.5), ring / (1 + i * 0.45)]);
  return peakTo(gain(modes(n.hz ?? hz, ring, tones), (t) => Math.min(1, t / 0.0005)), n.velocity);
};

/** Many small pieces that fall: dense at first, then rare. `hz`: their mean pitch, 900 is stone and 3500 glass. */
export const debris = ({ seconds = 1.6, count = 40, hz = 1100, ring = 0.05 } = {}) => (n) => {
  const out = [0, 1].map(() => new Float32Array(samplesIn(seconds + ring * 2)));
  for (let i = 0; i < count; i++) {
    const at = seconds * n.random() ** 2, pitch = hz * 2 ** n.random.between(-1, 1);
    const piece = mix(modes(pitch, ring * 2, [[1, 1, ring], [1.63, 0.6, ring * 0.7], [2.41, 0.4, ring * 0.4]]), gain(noise(n.random, ring * 2), decay(ring * 0.3)));
    addInto(out, pan(gain(piece, n.random.between(0.2, 1) * (1 - at / seconds / 1.3)), n.random.between(-0.8, 0.8)), Math.floor(at * RATE));
  }
  return peakTo(out, n.velocity);
};

/** A tone that slides: lasers, power-ups, interface. */
export const zap = ({ from = 1800, to = 180, seconds = 0.25, shape = 'square' } = {}) => (n) =>
  peakTo(gain(osc(shape, sweep(from, to, seconds), seconds), decay(seconds)), n.velocity);
