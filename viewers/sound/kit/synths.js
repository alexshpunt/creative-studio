// Instruments that play notes. `n.seconds` is how long the key is held; a release or a ring comes after it.
import { adsr, decay, drive, drop, fm, gain, lfo, lowpass, mix, osc, peakTo, pluck, unison } from 'llm-sound';

/** Saw and sine, in the middle of the field. `open`: the cutoff at the start of a note, in hertz. */
export const bass = ({ open = 1400, closed = 220, fall = 0.09, dirt = 1.6 } = {}) => (n) => {
  const seconds = n.seconds + 0.06;
  const tone = mix(gain(osc('saw', n.hz, seconds), 0.6), osc('sine', n.hz, seconds));
  const shaped = lowpass(tone, drop(open, closed, fall), { q: 1.2 });
  return peakTo(drive(gain(shaped, adsr(n.seconds, { attack: 0.004, decay: 0.3, sustain: 0.75, release: 0.06 })), dirt), n.velocity);
};

/** Wide and slow. `tone`: the cutoff in hertz. */
export const pad = ({ tone = 1500, attack = 0.5, release = 1.2, cents = 14, shape = 'saw' } = {}) => (n) => {
  const voices = unison(n.random, shape, n.hz, n.seconds + release, { voices: 5, cents });
  const moving = lowpass(voices, lfo(tone, tone * 0.25, 0.13, n.random()), { q: 0.8 });
  return peakTo(gain(moving, adsr(n.seconds, { attack, decay: 1, sustain: 0.85, release })), n.velocity);
};

/** A short synthetic pluck for arpeggios. `open`: the cutoff at the start, in hertz. */
export const stab = ({ open = 5000, closed = 350, fall = 0.07, ring = 0.5 } = {}) => (n) => {
  const tone = mix(osc('saw', n.hz, ring), osc('square', n.hz * 1.003, ring, { width: 0.35 }));
  return peakTo(gain(lowpass(tone, drop(open, closed, fall), { q: 1.5 }), decay(ring)), n.velocity);
};

/** A singing voice for melodies. The vibrato comes after the start of the note, as with a real player. */
export const lead = ({ tone = 2600, vibrato = 0.006, cents = 7 } = {}) => (n) => {
  const pitch = (t) => n.hz * (1 + vibrato * Math.min(1, Math.max(0, (t - 0.25) / 0.4)) * Math.sin(2 * Math.PI * 5.2 * t));
  const voices = unison(n.random, 'saw', pitch, n.seconds + 0.25, { voices: 3, cents, spread: 0.5 });
  const shaped = lowpass(lowpass(voices, tone), tone * 1.6);
  return peakTo(gain(shaped, adsr(n.seconds, { attack: 0.02, decay: 0.3, sustain: 0.75, release: 0.25 })), n.velocity);
};

/** An electric piano. A louder note is brighter. */
export const keys = ({ ring = 2.5, bright = 1.6 } = {}) => (n) => {
  const seconds = Math.min(ring, n.seconds + 0.3);
  const tone = mix(fm(n.hz, seconds, { ratio: 1, index: (t) => bright * n.velocity * Math.exp(-3 * t) }),
    gain(fm(n.hz, seconds, { ratio: 14, index: (t) => 0.5 * Math.exp(-14 * t) }), 0.25));
  return peakTo(gain(gain(tone, decay(ring)), adsr(n.seconds, { attack: 0.002, sustain: 1, release: 0.3 })), n.velocity);
};

/** A bell. `ratio` 3.5 is a church bell, 2 a music box. */
export const chime = ({ ring = 2, ratio = 3.5, bright = 2.5 } = {}) => (n) =>
  peakTo(gain(fm(n.hz, ring, { ratio, index: (t) => bright * Math.exp(-4 * t) }), decay(ring, { attack: 0.001 })), n.velocity);

/** A plucked string. */
export const string = ({ ring = 2.5, bright = 0.6 } = {}) => (n) =>
  peakTo(gain(pluck(n.random, n.hz, n.seconds + 0.3, { ring, bright }), adsr(n.seconds, { attack: 0.001, sustain: 1, release: 0.3 })), n.velocity);
