// Eight notes up and down, in a loop.
import { decay, gain, osc } from 'llm-sound';

const SCALE = ['C4', 'D4', 'E4', 'G4', 'A4', 'G4', 'E4', 'D4'];

export default {
  length: 4,
  loop: true,
  tracks: {
    lead: { play: ({ hz }) => gain(osc('triangle', hz, 0.4), decay(0.4)), notes: SCALE.map((note, i) => ({ at: i / 2, note })) },
    bass: { play: () => gain(osc('sine', 131, 0.5), decay(1)), notes: [{ at: 0 }, { at: 2 }] },
  },
};
