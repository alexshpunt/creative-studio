// Envelopes: functions of the time in seconds, for loudness (`gain(sound, decay(0.3))`), pitch, cutoff and any other control.

const SIXTY_DB = Math.log(1000);

/** Falls to -60 dB in `seconds`: drums, plucks, hits. `attack` is the rise before it; 0.002 avoids a click. */
export const decay = (seconds, { attack = 0.002 } = {}) => (t) =>
  t < attack ? t / attack : Math.exp((-SIXTY_DB * (t - attack)) / seconds);

/**
 * The envelope of a held note: up in `attack`, down to `sustain` (0..1) in `decay`, then down in `release` after `hold` seconds.
 * The sound needs `hold + release` seconds.
 */
export function adsr(hold, { attack = 0.005, decay: fall = 0.1, sustain = 0.7, release = 0.1 } = {}) {
  const held = (t) => (t < attack ? t / attack : sustain + (1 - sustain) * Math.exp((-4 * (t - attack)) / fall));
  const atRelease = held(hold);
  return (t) => (t < hold ? held(t) : atRelease * Math.exp((-SIXTY_DB * (t - hold)) / release));
}

/** Straight lines through points `[seconds, value]`. Holds the first and the last value outside. */
export function line(points) {
  return (t) => {
    const next = points.findIndex(([at]) => at > t);
    if (next === 0) return points[0][1];
    if (next < 0) return points.at(-1)[1];
    const [t0, a] = points[next - 1], [t1, b] = points[next];
    return a + ((b - a) * (t - t0)) / (t1 - t0);
  };
}

/** From one pitch or cutoff to another in `seconds`, even to the ear (the same number of octaves in the same time). */
export const sweep = (from, to, seconds) => (t) => from * (to / from) ** Math.min(1, Math.max(0, t / seconds));

/** Drops from `from` towards `to`, fast at first: the pitch of a kick, the cutoff of a pluck. After `rate` seconds, 37 % are left. */
export const drop = (from, to, rate) => (t) => to + (from - to) * Math.exp(-t / rate);

/** A slow wave around `centre`: vibrato (`lfo(440, 4, 5)`), wobble, tremolo. */
export const lfo = (centre, depth, hz, phase = 0) => (t) => centre + depth * Math.sin(2 * Math.PI * (hz * t + phase));
