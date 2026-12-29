// He stands and waves with the right hand.
import { keys } from 'llm-anim';

const bend = keys([[0, 70], [0.4, 100]], { loop: 0.8 });

export default {
  duration: 2.4,
  loop: true,
  pose: (t) => ({ hips: { y: -0.02 }, armL: { out: 8, bend: 12 }, armR: { swing: 10, out: 95, twist: -90, bend: bend(t) } }),
};
