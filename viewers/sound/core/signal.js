// A sound is a Float32Array (mono) or an array of two of them (left, right), at 48000 samples a second. 1 is full scale.
// Functions return a new sound and never change the one that they get.

export const RATE = 48000;

export const samplesIn = (seconds) => Math.max(0, Math.round(seconds * RATE));
export const channels = (sound) => (sound instanceof Float32Array ? [sound] : sound);
export const lengthOf = (sound) => channels(sound)[0].length;
export const secondsOf = (sound) => lengthOf(sound) / RATE;

/** Decibels to a factor: `db(-6)` is about 0.5. */
export const db = (decibels) => 10 ** (decibels / 20);
/** A factor to decibels. Silence is -180. */
export const toDb = (factor) => 20 * Math.log10(Math.max(Math.abs(factor), 1e-9));

/** Does `change(channel, index)` with each channel. */
export function each(sound, change) {
  const changed = channels(sound).map(change);
  return changed.length === 1 ? changed[0] : changed;
}

/**
 * A control is what moves a parameter: a number, a function of the time in seconds, or a mono sound.
 * This makes a function of the sample index out of any of them.
 */
export function control(value) {
  if (typeof value === 'number') return () => value;
  if (typeof value === 'function') return (i) => value(i / RATE);
  return (i) => value[i] ?? 0;
}

/** A mono sound out of a function of the time in seconds: `make(1, (t) => Math.sin(2 * Math.PI * 440 * t))`. */
export function make(seconds, fn) {
  return Float32Array.from({ length: samplesIn(seconds) }, (_, i) => fn(i / RATE));
}

export const silence = (seconds) => new Float32Array(samplesIn(seconds));

/** Multiplies by a control: a factor (`db(-6)`), an envelope, or another sound for ring modulation. */
export function gain(sound, amount) {
  const at = control(amount), still = typeof amount === 'number';
  return each(sound, (channel) => {
    const out = new Float32Array(channel.length);
    if (still) for (let i = 0; i < out.length; i++) out[i] = channel[i] * amount;
    else for (let i = 0; i < out.length; i++) out[i] = channel[i] * at(i);
    return out;
  });
}

/** Adds `sound` into `target`, from sample `offset` on. Changes `target`, which must be long enough. A mono sound goes to all channels. */
export function addInto(target, sound, offset = 0) {
  const from = channels(sound);
  channels(target).forEach((out, c) => {
    const source = from[c] ?? from[0];
    for (let i = 0; i < source.length; i++) out[offset + i] += source[i];
  });
}

/** Sounds at the same time. The result is as long as the longest, and stereo if one of them is. */
export function mix(...sounds) {
  const width = Math.max(...sounds.map((s) => channels(s).length)), length = Math.max(...sounds.map(lengthOf));
  const out = Array.from({ length: width }, () => new Float32Array(length));
  for (const sound of sounds) addInto(out, sound);
  return width === 1 ? out[0] : out;
}

/** The sound, `seconds` later. */
export function later(sound, seconds) {
  const offset = samplesIn(seconds);
  return each(sound, (channel) => {
    const out = new Float32Array(channel.length + offset);
    out.set(channel, offset);
    return out;
  });
}

/** Puts a sound between left (-1) and right (1). The power stays the same. `position` can move. */
export function pan(sound, position) {
  const at = control(position), [left, right = left] = channels(sound);
  const angle = (i) => ((Math.min(1, Math.max(-1, at(i))) + 1) * Math.PI) / 4;
  const toLeft = (i) => Math.SQRT2 * Math.cos(angle(i)), toRight = (i) => Math.SQRT2 * Math.sin(angle(i));
  if (typeof position === 'number') return [gain(left, toLeft(0)), gain(right, toRight(0))];
  return [left.map((x, i) => x * toLeft(i)), right.map((x, i) => x * toRight(i))];
}

export const stereo = (sound) => { const [left, right = left] = channels(sound); return [left, right]; };

/** The largest sample. */
export function peakOf(sound) {
  let peak = 0;
  for (const channel of channels(sound)) for (let i = 0; i < channel.length; i++) peak = Math.max(peak, Math.abs(channel[i]));
  return peak;
}

/** Scales a sound so that its largest sample is `peak`. The kit ends with it, so that track gains mean the same everywhere. */
export function peakTo(sound, peak = 1) {
  const now = peakOf(sound);
  return now ? gain(sound, peak / now) : sound;
}

/** Straight fades at the start and at the end, in seconds. */
export function fade(sound, { from = 0, to = 0 }) {
  const start = samplesIn(from), end = samplesIn(to), length = lengthOf(sound);
  return each(sound, (channel) => {
    const out = channel.slice();
    for (let i = 0; i < Math.min(start, length); i++) out[i] *= i / start;
    for (let i = 0; i < Math.min(end, length); i++) out[length - 1 - i] *= i / end;
    return out;
  });
}
