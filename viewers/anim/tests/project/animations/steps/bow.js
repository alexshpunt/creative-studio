// A slow bow.
import { poses } from 'llm-anim';

const stand = { hips: { y: -0.02, z: 0, pitch: 0 }, spine2: { pitch: 0 }, head: { pitch: 0 } };

export default {
  duration: 2.5,
  loop: true,
  pose: poses([[0, stand], [1, { hips: { y: -0.03, z: -0.08, pitch: 35 }, spine2: { pitch: 15 }, head: { pitch: 10 } }], [1.5, { hips: { y: -0.03, z: -0.08, pitch: 35 } }], [2.5, stand]]),
};
