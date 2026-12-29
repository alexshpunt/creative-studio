// Drums. They need no `note` and ignore `hold`.
import { bandpass, decay, drive, drop, gain, highpass, later, mix, modes, noise, osc, peakTo } from 'llm-sound';

/** `low`: the pitch of the body in hertz. `punch`: how far it falls from above, in hertz. `ring`: seconds. */
export const kick = ({ low = 48, punch = 160, ring = 0.4, dirt = 1.6 } = {}) => (n) => {
  const body = gain(osc('sine', drop(low + punch, low, 0.028), ring), decay(ring));
  const click = gain(highpass(noise(n.random, 0.012), 2500), decay(0.01, { attack: 0.0005 }));
  return peakTo(drive(mix(body, gain(click, 0.35)), dirt), n.velocity);
};

/** `body`: the pitch of the skin in hertz. `snap`: the level of the wires. */
export const snare = ({ body = 185, ring = 0.2, snap = 0.8 } = {}) => (n) => {
  const skin = modes(body, ring, [[1, 1, 0.13], [1.78, 0.5, 0.09]]);
  const wires = gain(bandpass(noise(n.random, ring), 4200, { q: 0.6 }), decay(ring));
  return peakTo(drive(mix(gain(skin, 0.6), gain(wires, snap)), 1.8), n.velocity);
};

/** `ring`: 0.05 is closed, 0.35 open. */
export const hat = ({ ring = 0.05, tone = 8000 } = {}) => (n) => {
  const metal = mix(...[205, 304, 370, 523, 540, 800].map((hz) => osc('square', hz * 1.6, ring, { phase: n.random() })));
  return peakTo(gain(highpass(highpass(mix(gain(metal, 0.12), gain(noise(n.random, ring), 0.6)), tone), tone), decay(ring, { attack: 0.001 })), n.velocity);
};

/** Several hands that do not hit at once. */
export const clap = ({ ring = 0.18, tone = 1300 } = {}) => (n) => {
  const hand = (seconds) => gain(noise(n.random, seconds), decay(seconds, { attack: 0.001 }));
  const hands = mix(...[0, 0.011, 0.023].map((at) => later(hand(0.02), at)), later(hand(ring), 0.032));
  return peakTo(bandpass(hands, tone, { q: 0.9 }), n.velocity);
};
