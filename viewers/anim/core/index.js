// The library for clips and simulations: `import { poses, springs } from 'llm-anim'`, from any folder. Like the name `three`, the name
// is resolved by the import map in the browser and by package.json in Node. Every function is described where it is written.

// Keys and poses over time, cycles, sequences, steps, takes.
export * from './motion.js';
// Corrections of a motion: feet that stand, a body that follows its hands, soft parts, other times and places.
export * from './plant.js';
export * from './solve.js';
export * from './springs.js';
export * from './warp.js';
// The body, the scene and their physics: for a clip that measures itself, and for simulations.
export * from './rig.js';
export * from './world.js';
export * from './layers.js';
export * from './physics.js';
export * from './forces.js';
export * from './constraints.js';
export * from './trails.js';
