// Filters. The cutoff is a control, so it can move: `lowpass(sound, drop(4000, 300, 0.1))`. `q` 0.7 is flat, 2 to 10 sings at the cutoff.
// A slope is 12 dB per octave; use a filter twice for 24. This is the state variable filter of Andrew Simper, stable while it moves.
import { RATE, control, each } from './signal.js';

const STEP = 8; // samples between two looks at the cutoff: 0.17 ms, which nobody hears and which costs an eighth

function filter(sound, cutoff, q, output) {
  const at = control(cutoff);
  return each(sound, (channel) => {
    const out = new Float32Array(channel.length), k = 1 / q;
    let s1 = 0, s2 = 0, last = NaN, a1 = 0, a2 = 0, a3 = 0;
    for (let i = 0; i < channel.length; i++) {
      const hz = i % STEP ? last : Math.min(RATE * 0.49, Math.max(10, at(i)));
      if (hz !== last) {
        const g = Math.tan((Math.PI * hz) / RATE);
        a1 = 1 / (1 + g * (g + k));
        a2 = g * a1;
        a3 = g * a2;
        last = hz;
      }
      const x = channel[i], v3 = x - s2, band = a1 * s1 + a2 * v3, low = s2 + a2 * s1 + a3 * v3;
      s1 = 2 * band - s1;
      s2 = 2 * low - s2;
      out[i] = output(x, low, band, k);
    }
    return out;
  });
}

/** Keeps what is below the cutoff: darker, further away. */
export const lowpass = (sound, cutoff, { q = 0.707 } = {}) => filter(sound, cutoff, q, (x, low) => low);
/** Keeps what is above the cutoff: thinner. Clears the bass for other tracks. */
export const highpass = (sound, cutoff, { q = 0.707 } = {}) => filter(sound, cutoff, q, (x, low, band, k) => x - k * band - low);
/** Keeps what is around the cutoff. A larger `q` is narrower. */
export const bandpass = (sound, cutoff, { q = 1 } = {}) => filter(sound, cutoff, q, (x, low, band, k) => k * band);
/** Makes the place around the cutoff louder or quieter by `decibels`. */
export function bell(sound, cutoff, decibels, { q = 1 } = {}) {
  const a = 10 ** (decibels / 40);
  return filter(sound, cutoff, q * a, (x, low, band, k) => x + k * (a * a - 1) * band);
}
