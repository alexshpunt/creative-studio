// A small bell, three seconds long.
import { decay, gain, osc } from 'llm-sound';

const partial = (hz, level, ring) => () => gain(osc('sine', hz, level), decay(ring));

export default {
  length: 3,
  tracks: {
    strike: { play: partial(1760, 0.2, 0.2), notes: [{ at: 0 }] },
    tone: { play: partial(880, 0.4, 1.2), notes: [{ at: 0 }] },
  },
};
