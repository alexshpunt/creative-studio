// A stool with three legs.
import { cylinder, group, part, wood } from 'llm-3d';

const HEIGHT = 0.45, SEAT = 0.03;

function leg(i) {
  const angle = (i / 3) * 2 * Math.PI;
  return part(cylinder(0.016, HEIGHT - SEAT), wood({ seed: i, color: '#8a5c35' }), { name: `leg ${i + 1}`, at: [0.12 * Math.sin(angle), 0, 0.12 * Math.cos(angle)] });
}

export default {
  build: () => group({ name: 'stool' }, part(cylinder(0.16, SEAT), wood({ seed: 4, color: '#a0734a' }), { name: 'seat', at: [0, HEIGHT - SEAT, 0] }), group({ name: 'legs' }, ...[0, 1, 2].map(leg))),
};
