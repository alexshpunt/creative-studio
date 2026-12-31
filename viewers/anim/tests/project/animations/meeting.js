// Two friends wave to each other, a crate slides and a lamp comes and goes. It shows the layers of a scene: names, groups, two instances
// of one motion, motions that overlap, and an object that is there only for a while.
import { add, moves, poses } from 'llm-anim';

const DOWN = { swing: 5, out: 10, twist: 0, bend: 12 }, UP = { swing: 10, out: 100, twist: -90, bend: 80 };
const STAND = { hips: { y: -0.02 }, armL: { swing: 3, out: 8, bend: 12 } };

/** A greeting that starts at `from`: the arm waves, and the nod begins before the arm is down again. */
function greeting(from) {
  const wave = poses([
    [from, { armR: DOWN }], [from + 0.5, { armR: UP }], [from + 0.75, { armR: { ...UP, bend: 105 } }], [from + 1, { armR: UP }],
    [from + 1.25, { armR: { ...UP, bend: 105 } }], [from + 1.8, { armR: DOWN }],
  ], { name: 'Wave' });
  const nod = poses([[from + 1.1, { head: { pitch: 0 } }], [from + 1.5, { head: { pitch: 18 } }], [from + 2, { head: { pitch: 0 } }]], { name: 'Nod' });
  return { pose: (t) => add(STAND, wave(t), nod(t)), tracks: [...wave.tracks, ...nod.tracks] };
}

const crate = { size: [0.4, 0.4, 0.4], color: 0xa87f4f, group: 'crates' };

export default {
  duration: 4,
  loop: true,
  camera: { from: [2.6, 1.9, 5.2], to: [0, 0.8, 0] },
  groups: { set: { name: 'Set' }, crates: { name: 'Crates', group: 'set' } },
  actors: {
    host: { name: 'Host', at: [-0.8, 0, 0], yaw: 60, ...greeting(0.3) },
    guest: { name: 'Guest', at: [0.8, 0, 0], yaw: -60, color: 0x9fb58f, ...greeting(1.2) },
  },
  props: {
    left: {
      ...crate, name: 'Left crate', at: [-0.6, 0, -1.2],
      move: moves([[0.5, { x: 0 }], [1.5, { x: 0.4 }], [2.5, { x: 0.4 }], [3.5, { x: 0 }]], { name: 'Slide' }),
    },
    right: { ...crate, name: 'Right crate', at: [0.9, 0, -1.2] },
    lamp: { name: 'Lamp', size: [0.12, 1.4, 0.12], at: [0.3, 0, -1.8], color: 0xe0b040, group: 'set', from: 1, to: 3 },
  },
};
