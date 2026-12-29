// The library for sounds: `import { osc, lowpass, melody } from 'llm-sound'`, from any folder. Ready instruments are in 'llm-sound/kit'.
// Every function is described where it is written.

// What a sound is, levels, mixing, controls over time.
export * from './signal.js';
export * from './random.js';
// Where sound comes from, how its loudness and pitch move, and what is done to it.
export * from './sources.js';
export * from './envelopes.js';
export * from './filters.js';
export * from './effects.js';
export * from './dynamics.js';
// Notes, chords, patterns.
export * from './music.js';
// From a script to samples.
export * from './render.js';
