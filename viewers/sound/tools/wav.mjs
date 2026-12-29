// Samples to a WAV file with 32-bit floats: nothing is lost, and a browser and ffmpeg both read it.
import { RATE, channels, lengthOf } from 'llm-sound';

const FLOAT = 3, BYTES = 4, HEADER = 44;

export function wav(sound) {
  const list = channels(sound), size = lengthOf(sound) * list.length * BYTES, out = Buffer.alloc(HEADER + size);
  out.write('RIFF', 0); out.writeUInt32LE(HEADER - 8 + size, 4); out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(FLOAT, 20); out.writeUInt16LE(list.length, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * list.length * BYTES, 28); out.writeUInt16LE(list.length * BYTES, 32); out.writeUInt16LE(BYTES * 8, 34);
  out.write('data', 36); out.writeUInt32LE(size, 40);
  const samples = new Float32Array(out.buffer, out.byteOffset + HEADER, size / BYTES); // little-endian, as every machine here
  for (let c = 0; c < list.length; c++) for (let i = 0; i < list[c].length; i++) samples[i * list.length + c] = list[c][i];
  return out;
}
