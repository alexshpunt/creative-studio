import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RATE, chord, chords, db, hz, limit, lowpass, melody, midi, noise, osc, pattern, peakOf, pluck, random, scale, toDb } from 'llm-sound';

/** The pitch of a sound: the distance at which it repeats itself best, near `near` hertz. */
function pitchOf(sound, near) {
  const from = Math.round(sound.length / 4), size = Math.round(RATE / 5), middle = RATE / near;
  const alike = (lag) => { let sum = 0; for (let i = from; i < from + size; i++) sum += sound[i] * sound[i + lag]; return sum; };
  let best = Math.round(middle * 0.94);
  for (let lag = best; lag < middle * 1.06; lag++) if (alike(lag) > alike(best)) best = lag;
  const [a, b, c] = [alike(best - 1), alike(best), alike(best + 1)];
  return RATE / (best + (a - c) / (2 * (a - 2 * b + c)));
}
const cents = (a, b) => 1200 * Math.log2(a / b);

for (const shape of ['sine', 'saw', 'square', 'triangle']) {
  test(`a ${shape} is in tune`, () => assert.ok(Math.abs(cents(pitchOf(osc(shape, 220, 1), 220), 220)) < 2));
}

test('a plucked string is in tune, high and low', () => {
  for (const note of ['A2', 'A4', 'A5']) {
    const off = cents(pitchOf(pluck(random(1), hz(note), 1), hz(note)), hz(note));
    assert.ok(Math.abs(off) < 5, `${note} is ${off.toFixed(1)} cents off`);
  }
});

test('a filter takes the highs away and keeps the lows', () => {
  const level = (pitch) => toDb(peakOf(lowpass(osc('sine', pitch, 1), 1000).subarray(RATE / 2)));
  assert.ok(Math.abs(level(100)) < 0.2);
  assert.ok(level(8000) < -30);
});

test('nothing goes over the ceiling of the limiter, from the first sample on', () => {
  for (const loud of [osc('square', 90, 0.5).map((x) => x * 4), noise(random(1), 0.5).map((x) => x * 6)]) {
    assert.ok(peakOf(limit(loud, { ceiling: -1 })) <= db(-1) + 1e-6);
  }
});

test('the limiter does not touch a quiet sound', () => {
  const quiet = osc('sine', 440, 0.2).map((x) => x * 0.2), out = limit(quiet);
  assert.equal(out.length, quiet.length);
  assert.ok(quiet.every((x, i) => Math.abs(x - out[i]) < 1e-6));
});

test('notes by name', () => {
  assert.deepEqual([midi('A4'), midi('C4'), midi('F#3'), midi('Bb3'), midi(61)], [69, 60, 54, 58, 61]);
  assert.equal(hz('A4'), 440);
  assert.throws(() => midi('H4'), /H4/);
});

test('chords and scales', () => {
  assert.deepEqual(chord('Am', 3), [57, 60, 64]);
  assert.deepEqual(chord('Cmaj7', 4), [60, 64, 67, 71]);
  assert.throws(() => chord('Cwrong'), /wrong/);
  const s = scale('A', 'minor', 4);
  assert.deepEqual([s(0), s(2), s(7), s(-1)], [69, 72, 81, 67]);
  assert.throws(() => scale('A', 'wrong'), /wrong/);
});

test('a melody has rests, lengths and notes together', () => {
  const at = (notes) => notes.map((n) => [n.at, n.hold, midi(n.note)]);
  assert.deepEqual(at(melody('A4 C5:2 - E5+G5')), [[0, 1, 69], [1, 2, 72], [4, 1, 76], [4, 1, 79]]);
  assert.deepEqual(at(chords('Am F', { each: 4, octave: 3 })).map((n) => n[0]), [0, 0, 0, 4, 4, 4]);
});

test('a pattern has one sign for each step', () => {
  const hits = pattern('x..X | o.x.');
  assert.deepEqual(hits.map((n) => n.at), [0, 0.75, 1, 1.5]);
  assert.ok(hits[2].velocity < hits[0].velocity && hits[0].velocity < hits[1].velocity);
  assert.throws(() => pattern('x.q.'), /q/);
});
