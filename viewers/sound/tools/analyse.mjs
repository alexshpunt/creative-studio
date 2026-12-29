// The ears of the agent: numbers out of samples.
import { spawn } from 'node:child_process';
import FFT from 'fft.js';
import { RATE, channels, lengthOf, mono, peakOf, toDb } from 'llm-sound';

export const BANDS = { sub: [20, 60], bass: [60, 250], 'low mid': [250, 500], mid: [500, 2000], 'high mid': [2000, 6000], air: [6000, 20000] };

/** The mean power of each frequency. A sine at full scale has the power 1. */
function spectrum(sound, size) {
  const fft = new FFT(size), list = channels(sound), length = lengthOf(sound), half = size / 2;
  const shape = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
  const input = new Array(size), output = fft.createComplexArray(), power = new Float64Array(half);
  for (let middle = 0; middle < length; middle += size) {
    for (const channel of list) {
      for (let i = 0; i < size; i++) input[i] = (channel[middle + i - half] ?? 0) * shape[i];
      fft.realTransform(output, input);
      for (let b = 0; b < half; b++) power[b] += (output[2 * b] ** 2 + output[2 * b + 1] ** 2) / (size / 4) ** 2 / list.length;
    }
  }
  return power;
}

/** The mean spectrum as one number per band, in dB of the whole, and its centre in hertz (what the ear calls bright or dark). */
export function balance(sound) {
  const size = 4096, mean = spectrum(sound, size);
  const hzOf = (b) => (b * RATE) / size, all = mean.reduce((a, p, b) => (hzOf(b) < 20 ? a : a + p), 0) || 1e-18;
  const inBand = ([from, to]) => mean.reduce((a, p, b) => (hzOf(b) >= from && hzOf(b) < to ? a + p : a), 0);
  return {
    bands: Object.fromEntries(Object.entries(BANDS).map(([name, range]) => [name, 10 * Math.log10(Math.max(inBand(range) / all, 1e-9))])),
    centre: mean.reduce((a, p, b) => a + p * hzOf(b), 0) / (mean.reduce((a, p) => a + p, 0) || 1),
  };
}

export function rmsOf(sound) {
  const list = channels(sound);
  return Math.sqrt(list.reduce((sum, channel) => sum + channel.reduce((a, x) => a + x * x, 0), 0) / (lengthOf(sound) * list.length));
}

/** Loudness as the ear weighs it (EBU R128), by ffmpeg. `lufs` is null for a sound that is too short or too quiet for it. */
export async function loudness(file) {
  const ffmpeg = spawn('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  ffmpeg.stderr.on('data', (d) => { log += d; });
  await new Promise((resolve, reject) => {
    ffmpeg.on('error', (error) => reject(new Error(`ffmpeg measures the loudness: ${error.message}`)));
    ffmpeg.on('close', (code) => (code ? reject(new Error(`ffmpeg: ${log.trim().split('\n').at(-1)}`)) : resolve()));
  });
  const last = (pattern) => { const found = [...log.matchAll(pattern)].at(-1); return found ? Number(found[1]) : null; };
  const lufs = last(/I:\s+(-?[\d.]+) LUFS/g);
  return { lufs: lufs === null || lufs <= -70 ? null : lufs, range: last(/LRA:\s+(-?[\d.]+) LU/g), truePeak: last(/Peak:\s+(-?[\d.]+|-inf) dBFS/g) };
}

/** What is technically wrong. It does not say if a sound is good. */
export function faults({ mix, tracks, loop }, { truePeak }) {
  const found = [], [left, right] = mix, last = left.length - 1, whole = rmsOf(mix);
  if (truePeak > 0) found.push(`it clips: the true peak is ${truePeak} dB over full scale`);
  if (peakOf(mix) < 0.001) found.push('it is silent');
  for (const [name, { sound }] of Object.entries(tracks)) {
    const under = toDb(rmsOf(sound) / whole);
    if (under < -40) found.push(`track "${name}" is ${(-under).toFixed(0)} dB under the mix: nobody hears it`);
  }
  const step = (a, b) => Math.max(Math.abs(left[a] - left[b]), Math.abs(right[a] - right[b]));
  if (loop) {
    let usual = 0;
    for (let i = 1; i < Math.min(last, RATE / 20); i++) usual = Math.max(usual, step(i, i - 1), step(last - i, last - i + 1));
    if (step(0, last) > 0.02 && step(0, last) > 1.5 * usual) found.push('the loop clicks where its end meets its start');
  } else {
    if (Math.max(Math.abs(left[0]), Math.abs(right[0])) > 0.05) found.push('it clicks at the start: the first sample is not near 0');
    if (Math.max(Math.abs(left[last]), Math.abs(right[last])) > 0.01) found.push('it is cut at the end: the last sample is not near 0');
  }
  const offset = Math.max(...mix.map((channel) => Math.abs(channel.reduce((a, x) => a + x, 0) / channel.length)));
  if (offset > 0.01) found.push(`it does not swing around 0 (offset ${offset.toFixed(3)}): use a highpass at 20 Hz`);
  const lost = toDb(whole / Math.max(rmsOf(mono(mix)), 1e-9));
  if (lost > 3) found.push(`it loses ${lost.toFixed(1)} dB on one speaker: left and right cancel each other`);
  return found;
}
