// A walk with the usual defects of a recorded motion: a foot that stands hovers and slides on.
const FPS = 30, COUNT = 178, STEP = 1.2, REST = 0.6; // s for two steps, and the share of it that a foot stands
const WAY = 0.6, SLIP = 0.04; // m for two steps, and how far a foot slides while it stands

/** Where a foot is after `t` seconds. In `late` seconds it is where the other foot was. */
function foot(t, late) {
  const turns = (t + late) / STEP, n = Math.floor(turns), u = turns - n, swing = Math.max(0, (u - REST) / (1 - REST));
  const ease = swing * swing * (3 - 2 * swing);
  return { z: n * WAY + SLIP * Math.min(1, u / REST) + (WAY - SLIP) * ease - (late / STEP) * WAY, y: 0.01 + 0.1 * Math.sin(Math.PI * swing) };
}
const list = (value) => Array.from({ length: COUNT }, (_, i) => value(i / FPS));
const channels = (late) => ({ z: list((t) => foot(t, late).z), y: list((t) => foot(t, late).y) });

export default {
  fps: FPS,
  channels: {
    hips: { z: list((t) => (t / STEP) * WAY), y: list(() => -0.04) },
    footL: channels(0),
    footR: channels(STEP / 2),
  },
};
