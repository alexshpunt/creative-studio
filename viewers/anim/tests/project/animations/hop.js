// A small jump on the spot. Between the push and the landing the body flies: only gravity moves it.
import { keys } from 'llm-anim';

const G = 9.81, HEIGHT = 0.2, SPEED = Math.sqrt(2 * G * HEIGHT), TALL = -0.03, LOW = -0.23; // TALL: the knees are still bent when the feet leave the floor
const from = 0.4, off = from + (2 * (TALL - LOW)) / SPEED, land = off + (2 * SPEED) / G, to = land + (2 * (TALL - LOW)) / SPEED, duration = to + 0.6;

const hips = keys([[0, TALL], [from, LOW, 'in'], [off, TALL, 'hold'], [land, TALL, 'out'], [to, LOW], [duration, TALL]]);
const arms = keys([[0, 0], [from, -40], [off, 90], [land, 40], [duration, 0]]);

export default {
  duration,
  loop: true,
  marks: { from, off, land, to }, // for `warp`
  pose(t) {
    const s = t - off, air = t > off && t < land ? SPEED * s - (G * s * s) / 2 : 0;
    const arm = { swing: arms(t), out: 10, bend: 15 }, foot = { y: air, out: 0.03 };
    return { hips: { y: hips(t) + air }, armL: arm, armR: arm, footL: foot, footR: foot };
  },
};
