// Plays the tracks of a piece at the same time, one thread for each. Every thread loads the script itself: functions cannot be sent.
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { playTrack } from 'llm-sound';
import './project.mjs'; // each thread needs it for the imports of the piece

/** `{ name: { sound, notes } }` for the tracks of the piece at `url`, as `mixdown` takes them. */
export async function playTracks(url, names) {
  const waiting = [...names], played = {};
  const work = () => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: url });
    const next = () => { if (waiting.length) worker.postMessage(waiting.shift()); else { worker.terminate(); resolve(); } };
    worker.on('message', ({ name, ...track }) => { played[name] = track; next(); });
    worker.on('error', reject);
    next();
  });
  await Promise.all(Array.from({ length: Math.min(names.length, availableParallelism()) }, work));
  return played;
}

if (!isMainThread) {
  const { default: piece } = await import(workerData);
  parentPort.on('message', (name) => {
    const { sound, notes } = playTrack(piece, name);
    parentPort.postMessage({ name, sound, notes }, sound.map((channel) => channel.buffer));
  });
}
