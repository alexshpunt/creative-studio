// Loudness that depends on the sound itself. Left and right always get the same gain, so the stereo picture stands still.
import { RATE, channels, db, gain, lengthOf, peakOf, samplesIn, toDb } from './signal.js';

const loudest = (sound, i) => { let peak = 0; for (const channel of channels(sound)) peak = Math.max(peak, Math.abs(channel[i] ?? 0)); return peak; };
const pace = (seconds) => Math.exp(-1 / (seconds * RATE));

/**
 * Pulls down what is over `threshold` (dB), by `ratio`. A slow `attack` keeps the punch of a hit, a fast one tames it.
 * `makeup` (dB) brings the level back.
 */
export function compress(sound, { threshold = -18, ratio = 3, attack = 0.01, release = 0.12, makeup = 0 } = {}) {
  const down = pace(attack), up = pace(release), envelope = new Float32Array(lengthOf(sound));
  let cut = 0;
  for (let i = 0; i < envelope.length; i++) {
    const wanted = Math.max(0, toDb(loudest(sound, i)) - threshold) * (1 - 1 / ratio);
    const speed = wanted > cut ? down : up;
    cut = cut * speed + wanted * (1 - speed);
    envelope[i] = db(makeup - cut);
  }
  return gain(sound, envelope);
}

/** Makes a sound step back by `depth` dB whenever `key` is loud: the bass under the kick. A track does it with its field `duck`. */
export function duck(sound, key, { depth = 8, release = 0.15 } = {}) {
  const top = peakOf(key), rise = pace(0.003), fall = pace(release), envelope = new Float32Array(lengthOf(sound));
  let follow = 0;
  for (let i = 0; i < envelope.length; i++) {
    const now = top ? loudest(key, i) / top : 0, speed = now > follow ? rise : fall;
    follow = follow * speed + now * (1 - speed);
    envelope[i] = db(-depth * follow);
  }
  return gain(sound, envelope);
}

// The curve that a speaker draws can go higher than the samples. These weights give its value at 1/4, 1/2 and 3/4 of the way
// between two samples, the same points that a loudness meter checks.
const REACH = 8;
const BETWEEN = [0.25, 0.5, 0.75].map((part) => Float64Array.from({ length: 2 * REACH }, (_, k) => {
  const x = k - REACH + 1 - part;
  return (Math.sin(Math.PI * x) / (Math.PI * x)) * Math.cos((Math.PI * x) / (2 * REACH)) ** 2;
}));
function truePeaks(sound) {
  const length = lengthOf(sound), out = new Float32Array(length);
  for (const channel of channels(sound)) {
    const padded = new Float32Array(length + 2 * REACH); // silence around the sound: a hard start also swings over
    padded.set(channel, REACH);
    for (let i = 0; i < length; i++) {
      let peak = Math.abs(channel[i]);
      for (const weights of BETWEEN) {
        let before = 0, after = 0;
        for (let k = 0; k < 2 * REACH; k++) {
          before += padded[i + k] * weights[k];
          after += padded[i + 1 + k] * weights[k];
        }
        peak = Math.max(peak, Math.abs(before), Math.abs(after));
      }
      if (peak > out[i]) out[i] = peak;
    }
  }
  return out;
}

/**
 * The sound does not go over `ceiling` (dB), also not between two samples. It looks 5 ms ahead, so it does not distort. `push` (dB)
 * drives the sound into it: louder and denser.
 * This is the last step of each piece.
 */
export function limit(sound, { ceiling = -1, push = 0, release = 0.08 } = {}) {
  const loud = gain(sound, db(push)), top = db(ceiling), ahead = samplesIn(0.005), length = lengthOf(sound), up = pace(release);
  const need = truePeaks(loud).map((peak) => Math.min(1, top / Math.max(peak, 1e-9)));

  // The smallest gain that the next 5 ms need, then a slow way back up.
  const held = new Float32Array(length), waiting = [];
  let first = 0, next = 0, now = 1;
  for (let i = 0; i < length; i++) {
    for (; next < Math.min(length, i + ahead + 1); next++) {
      while (waiting.length > first && need[waiting.at(-1)] >= need[next]) waiting.pop();
      waiting.push(next);
    }
    while (waiting[first] < i) first++;
    now = Math.min(need[waiting[first]], 1 - (1 - now) * up);
    held[i] = now;
  }

  // The mean of the last 5 ms rounds the steps, and is never over what a sample needs. Before the start, the gain was that of the start.
  const envelope = new Float32Array(length);
  let sum = (ahead + 1) * held[0];
  for (let i = 0; i < length; i++) {
    sum += held[i] - (held[i - ahead - 1] ?? held[0]);
    envelope[i] = sum / (ahead + 1);
  }
  return gain(loud, envelope);
}
