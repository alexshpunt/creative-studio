// Pictures of numbers: the depth and the normals that tools/depth.py reads from a flat picture.
import { readFileSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';

const TYPES = { '<f4': Float32Array, '<f8': Float64Array, '<i4': Int32Array, '|b1': Uint8Array, '|u1': Uint8Array };

/** The arrays of a file that numpy.savez_compressed made: { name: { shape, data } }. */
export function readNpz(file) {
  const bytes = readFileSync(file), arrays = {};
  let at = bytes.readUInt32LE(bytes.length - 22 + 16); // the list of the files, at the end of the archive
  while (bytes.readUInt32LE(at) === 0x02014b50) {
    const [method, size, long, extra, note, start] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 20), bytes.readUInt16LE(at + 28), bytes.readUInt16LE(at + 30), bytes.readUInt16LE(at + 32), bytes.readUInt32LE(at + 42)];
    const from = start + 30 + bytes.readUInt16LE(start + 26) + bytes.readUInt16LE(start + 28), packed = bytes.subarray(from, from + size), raw = method ? inflateRawSync(packed) : packed;
    const body = 10 + raw.readUInt16LE(8), header = raw.toString('latin1', 10, body), type = /'descr': '([^']+)'/.exec(header)[1];
    if (!TYPES[type]) throw new Error(`${file}: numbers of the type ${type} are not supported`);
    arrays[bytes.toString('utf8', at + 46, at + 46 + long).replace('.npy', '')] = { shape: /'shape': \(([^)]*)\)/.exec(header)[1].split(',').filter((n) => n.trim()).map(Number), data: new TYPES[type](new Uint8Array(raw.subarray(body)).buffer) };
    at += 46 + long + extra + note;
  }
  return arrays;
}

/** A square of numbers over a square of metres. NaN means: not known. `left` is the first coordinate at the left edge, `top` the height at the top edge, and
 * `turn` is -1 when the first coordinate falls to the right, as z does in a picture from the right. */
export class Relief {
  constructor(side, { size, left, top, turn = 1 }, data = new Float32Array(side * side).fill(NaN)) {
    Object.assign(this, { side, size, left, top, turn, data });
  }

  /** The metres of a pixel. */
  place(px, py) { return [this.left + (this.turn * (px + 0.5) * this.size) / this.side, this.top - ((py + 0.5) * this.size) / this.side]; }
  /** The pixel, with its fraction, of a place in metres. */
  pixel(a, y) { return [((a - this.left) * this.turn * this.side) / this.size - 0.5, ((this.top - y) * this.side) / this.size - 0.5]; }

  /** A new relief: (value, a, y, index) => number. */
  map(make, side = this.side) {
    const made = new Relief(side, this);
    for (let py = 0, i = 0; py < side; py++) for (let px = 0; px < side; px++, i++) { const [a, y] = made.place(px, py); made.data[i] = make(side === this.side ? this.data[i] : this.at(a, y), a, y, i); }
    return made;
  }

  /** The number at a place, between the pixels too. NaN outside, and next to what is not known. */
  at(a, y) {
    const [px, py] = this.pixel(a, y), [x, z] = [Math.floor(px), Math.floor(py)], [s, t] = [px - x, py - z], { side, data } = this;
    if (x < 0 || z < 0 || x + 1 >= side || z + 1 >= side) return NaN;
    const i = z * side + x;
    return (data[i] * (1 - s) + data[i + 1] * s) * (1 - t) + (data[i + side] * (1 - s) + data[i + side + 1] * s) * t;
  }

  /** Small forms from the normals, large ones from the numbers: `slope` gives [metres per metre to the right, up] at a pixel, and `reach` is the size in pixels
   * from which on the numbers are right. */
  detail(slope, reach = 12, rounds = 160) {
    const { side, data } = this, step = this.size / side, made = Float32Array.from(data), pull = 1 / reach ** 2, right = new Float32Array(side * side), down = new Float32Array(side * side);
    for (let i = 0; i < data.length; i++) if (!Number.isNaN(data[i])) { const [a, up] = slope(i); right[i] = a * step; down[i] = -up * step; }
    for (let round = 0; round < rounds; round++) for (let i = side; i < data.length - side; i++) {
      if (Number.isNaN(data[i])) continue;
      const here = data[i], edge = 6 * step; // a jump: something lies behind
      let sum = here * pull, all = pull;
      if (Math.abs(data[i - 1] - here) < edge) { sum += made[i - 1] + (right[i - 1] + right[i]) / 2; all++; }
      if (Math.abs(data[i + 1] - here) < edge) { sum += made[i + 1] - (right[i + 1] + right[i]) / 2; all++; }
      if (Math.abs(data[i - side] - here) < edge) { sum += made[i - side] + (down[i - side] + down[i]) / 2; all++; }
      if (Math.abs(data[i + side] - here) < edge) { sum += made[i + side] - (down[i + side] + down[i]) / 2; all++; }
      made[i] += (sum / all - made[i]) * 1.5;
    }
    return new Relief(side, this, made);
  }

  /** Smooth numbers for all pixels that are not known, from those around them. */
  fill(rounds = 40) {
    const { side, data } = this, half = side >> 1, made = Float32Array.from(data);
    if (side > 4) {
      const small = new Relief(half, this);
      for (let y = 0; y < half; y++) for (let x = 0; x < half; x++) {
        const known = [0, 1, side, side + 1].map((d) => data[2 * y * side + 2 * x + d]).filter((n) => !Number.isNaN(n));
        if (known.length) small.data[y * half + x] = known.reduce((a, b) => a + b) / known.length;
      }
      const rough = small.fill(rounds).data;
      made.forEach((n, i) => { if (Number.isNaN(n)) made[i] = rough[Math.min(half - 1, Math.floor(i / side) >> 1) * half + Math.min(half - 1, (i % side) >> 1)]; });
    } else {
      const known = data.filter((n) => !Number.isNaN(n)), mean = known.length ? known.reduce((a, b) => a + b) / known.length : NaN;
      made.forEach((n, i) => { if (Number.isNaN(n)) made[i] = mean; });
    }
    for (let round = 0; round < rounds; round++) for (let y = 0, i = 0; y < side; y++) for (let x = 0; x < side; x++, i++) {
      if (Number.isNaN(data[i])) made[i] = (made[x ? i - 1 : i] + made[x + 1 < side ? i + 1 : i] + made[y ? i - side : i] + made[y + 1 < side ? i + side : i]) / 4;
    }
    return new Relief(side, this, made);
  }
}

/** If a place is inside a polygon. */
export function inside(polygon, x, y) {
  let odd = false;
  polygon.forEach(([ax, ay], i) => { const [bx, by] = polygon.at(i - 1); if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) odd = !odd; });
  return odd;
}
