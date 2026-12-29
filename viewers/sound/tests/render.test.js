import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RATE, decay, echo, gain, noise, osc, peakOf, random, render } from 'llm-sound';
import * as kit from 'llm-sound/kit';

const blip = (n) => gain(osc('sine', n.hz ?? 440, 0.3), decay(0.1));

test('the same script gives the same samples', () => {
  const piece = { bpm: 120, length: 4, tracks: { hats: { play: kit.hat(), notes: [{ at: 0 }, { at: 1 }] }, hiss: { play: (n) => noise(n.random, 0.2) } } };
  assert.deepEqual(render(piece).mix, render(piece).mix);
});

test('two notes that use chance are not the same', () => {
  const { sound } = render({ length: 2, tracks: { hiss: { play: (n) => noise(n.random, 0.2), notes: [{ at: 0 }, { at: 1 }] } } }).tracks.hiss;
  assert.notDeepEqual(sound[0].slice(0, 1000), sound[0].slice(RATE, RATE + 1000));
});

test('the tail of a loop goes on at its start', () => {
  const { mix, seconds } = render({ length: 1, loop: true, master: [], tracks: { long: { play: () => osc('sine', 100, 1), notes: [{ at: 0.5 }] } } });
  assert.equal(seconds, 1);
  const step = Math.abs(mix[0][0] - mix[0][RATE - 1]);
  assert.ok(peakOf(mix.map((c) => c.subarray(0, RATE / 4))) > 0.5, 'the start has the tail');
  assert.ok(step < 0.02, `no jump at the seam, but there is one of ${step}`);
});

test('a piece without a length ends with its sound', () => {
  const { seconds } = render({ tracks: { a: { play: blip, notes: [{ at: 1 }], effects: [(s) => echo(s, { time: 0.25 })] } } });
  assert.ok(seconds > 1.3 && seconds < 10, `${seconds} s`);
});

test('a mistake in a script is refused with a reason', () => {
  const play = blip;
  for (const [piece, reason] of [
    [{ tracks: {} }, /no tracks/],
    [{ tempo: 90, tracks: { a: { play } } }, /unknown field "tempo".*bpm/],
    [{ tracks: { a: { play, volume: 3 } } }, /Track "a".*"volume".*gain/],
    [{ loop: true, tracks: { a: { play } } }, /length/],
    [{ tracks: { a: { play, duck: { by: 'kick' } } } }, /"kick"/],
    [{ tracks: { a: { play: () => undefined } } }, /did not return a sound/],
    [{ tracks: { a: { play: () => new Float32Array([0, NaN]) } } }, /not a number/],
  ]) assert.throws(() => render(piece), reason);
});

for (const [name, make] of Object.entries(kit)) {
  test(`${name} plays at the wanted level`, () => {
    for (const velocity of [1, 0.4]) {
      const sound = make()({ midi: 57, hz: 220, seconds: 0.5, velocity, beat: 0.5, index: 0, random: random(1) });
      const peak = peakOf(sound);
      assert.ok(Math.abs(peak - velocity) < 0.03 * velocity, `peak ${peak} for the velocity ${velocity}`);
    }
  });
}
