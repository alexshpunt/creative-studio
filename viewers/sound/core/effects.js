// Colour and space. The dry sound keeps its level, and `wet` is what comes on top. Echo and reverb make a sound longer by their tail.
import { RATE, channels, control, each, lengthOf, mix, samplesIn, stereo } from './signal.js';

/** Soft distortion: warmth at 1.5, dirt from 4 on. The peak stays near full scale, so it also makes a sound louder. */
export function drive(sound, amount = 2) {
  const top = Math.tanh(amount);
  return each(sound, (channel) => channel.map((x) => Math.tanh(x * amount) / top));
}

const TAIL = 0.001; // -60 dB: below it a tail counts as silence

/** Repeats of a sound. `time` in seconds, `cross` lets them jump between left and right, `tone` is the cutoff that darkens each repeat. */
export function echo(sound, { time = 0.3, feedback = 0.4, wet = 0.3, tone = 4000, cross = true } = {}) {
  const delay = samplesIn(time), dry = stereo(sound), repeats = Math.ceil(Math.log(TAIL) / Math.log(feedback)) + 1;
  const lines = [0, 1].map(() => new Float32Array(lengthOf(sound) + delay * repeats)), dark = [0, 0];
  const soft = Math.exp((-2 * Math.PI * tone) / RATE);
  for (let i = 0; i < lines[0].length; i++) {
    for (const side of [0, 1]) {
      const back = lines[cross ? 1 - side : side][i - delay] ?? 0;
      dark[side] = dark[side] * soft + back * (1 - soft);
      const input = cross ? (side ? 0 : ((dry[0][i] ?? 0) + (dry[1][i] ?? 0)) / 2) : dry[side][i] ?? 0;
      lines[side][i] = input + dark[side] * feedback;
    }
  }
  return mix(dry, lines.map((line) => line.map((_, i) => wet * (line[i - delay] ?? 0))));
}

const ROOM = [0.0297, 0.0371, 0.0411, 0.0437, 0.053, 0.0599, 0.0677, 0.0731]; // seconds of each delay line, without common factors
const SMEAR = [0.0047, 0.0036, 0.0127, 0.0093]; // allpass filters that turn one hit into a dense cloud
const smeared = (channel, stretch) => SMEAR.reduce((input, seconds) => {
  const delay = samplesIn(seconds * stretch), out = new Float32Array(input.length);
  for (let i = 0; i < out.length; i++) out[i] = -0.6 * input[i] + (input[i - delay] ?? 0) + 0.6 * (out[i - delay] ?? 0);
  return out;
}, channel);

/**
 * A room: `decay` is the seconds to -60 dB (0.4 room, 1.5 hall, 4 cathedral), `size` 0.3..2 stretches the space between reflections,
 * `tone` the cutoff of the walls, `before` the seconds until the room answers. A feedback delay network of eight lines.
 */
export function reverb(sound, { decay = 1.5, size = 1, wet = 0.25, tone = 5000, before = 0.01 } = {}) {
  const dry = stereo(sound), length = lengthOf(sound) + samplesIn(decay + before), offset = samplesIn(before);
  const input = dry.map((channel, side) => {
    const padded = new Float32Array(length);
    padded.set(channel, offset);
    return smeared(padded, side ? 1.07 : 1);
  });
  const lines = ROOM.map((seconds) => new Float32Array(samplesIn(seconds * size)));
  const keep = lines.map((line) => TAIL ** (line.length / (decay * RATE)));
  const soft = Math.exp((-2 * Math.PI * tone) / RATE), dark = new Float64Array(ROOM.length);
  const out = [new Float32Array(length), new Float32Array(length)];
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (let l = 0; l < lines.length; l++) {
      const heard = lines[l][i % lines[l].length];
      dark[l] = dark[l] * soft + heard * (1 - soft);
      sum += dark[l] * keep[l];
      out[l % 2][i] += l % 4 < 2 ? heard : -heard;
    }
    // Every line feeds all lines (a Householder matrix): no energy is lost or won there.
    for (let l = 0; l < lines.length; l++) lines[l][i % lines[l].length] = dark[l] * keep[l] - (sum * 2) / lines.length + input[l % 2][i];
  }
  return mix(dry, each(out, (channel) => channel.map((x) => x * wet * 0.5)));
}

/** A second voice that drifts in time, against the first one on the other side: width and shimmer. `depth` in seconds. */
export function chorus(sound, { rate = 0.6, depth = 0.003, wet = 0.5 } = {}) {
  const middle = 0.012;
  return stereo(sound).map((channel, side) => channel.map((x, i) => {
    const wave = Math.sin(2 * Math.PI * (rate * (i / RATE) + side / 2));
    const from = i - (middle + depth * wave) * RATE, whole = Math.floor(from), part = from - whole;
    return x + wet * ((channel[whole] ?? 0) * (1 - part) + (channel[whole + 1] ?? 0) * part);
  }));
}

/** Changes the stereo width: 0 is mono, 1 leaves it, 2 is very wide. Bass belongs in the middle. */
export function width(sound, amount) {
  const at = control(amount), [left, right] = stereo(sound);
  const side = left.map((x, i) => ((x - right[i]) / 2) * at(i)), middle = left.map((x, i) => (x + right[i]) / 2);
  return [middle.map((x, i) => x + side[i]), middle.map((x, i) => x - side[i])];
}

/** Both channels in one. */
export const mono = (sound) => { const [left, right = left] = channels(sound); return left.map((x, i) => (x + right[i]) / 2); };
