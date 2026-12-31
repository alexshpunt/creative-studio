// Plays a piece into files and says what is in it. The server runs the same tool, so the user hears the file that the agent measured.
//   node tools/render.mjs steps
// Files: .local/renders/NAME/mix.wav, one WAV for each track in tracks/ and report.json.
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mixdown, peakOf, toDb, validate } from 'llm-sound';
import { balance, faults, loudness, rmsOf } from './analyse.mjs';
import { home, nameOf, pathOf, rendersOf } from './pieces.mjs';
import { project } from './project.mjs';
import { playTracks } from './threads.mjs';
import { wav } from './wav.mjs';

// The viewer can read while this writes: a file appears whole or not at all.
async function save(file, data) {
  await writeFile(`${file}.${process.pid}`, data);
  await rename(`${file}.${process.pid}`, file);
}

async function renderPiece(name) {
  const path = await pathOf(name), folder = rendersOf(nameOf(path));
  const from = Date.now(), started = performance.now();
  const url = pathToFileURL(join(home, path)).href, { default: piece } = await import(url);
  validate(piece);
  const played = mixdown(piece, await playTracks(url, Object.keys(piece.tracks))), took = performance.now() - started;

  await mkdir(join(folder, 'tracks'), { recursive: true });
  await save(join(folder, 'mix.wav'), wav(played.mix));
  await rm(join(folder, 'tracks'), { recursive: true });
  await mkdir(join(folder, 'tracks'));
  const tracks = await Promise.all(Object.entries(played.tracks).map(async ([track, { sound, notes }], i) => {
    const file = `tracks/${i}.wav`;
    await save(join(folder, file), wav(sound));
    return { name: track, file, notes, scored: Boolean(piece.tracks[track].notes), peak: toDb(peakOf(sound)), rms: toDb(rmsOf(sound)), centre: balance(sound).centre };
  }));
  const { seconds, loop, beat } = played, loud = await loudness(join(folder, 'mix.wav'));
  const report = {
    name: nameOf(path), from, seconds, loop, bpm: piece.bpm ?? null, beat, took,
    peak: toDb(peakOf(played.mix)), rms: toDb(rmsOf(played.mix)), ...loud, ...balance(played.mix), faults: faults(played, loud), tracks,
  };
  await save(join(folder, 'report.json'), JSON.stringify(report));
  return { report, folder };
}

function print({ report: r, folder }) {
  const n = (x, digits = 1) => (x === null ? '—' : x.toFixed(digits));
  console.log(`${r.name}: ${r.seconds.toFixed(2)} s${r.loop ? ', loop' : ''}${r.bpm ? `, ${r.bpm} bpm` : ''}. Played in ${r.took.toFixed(0)} ms`);
  console.log(`loudness ${n(r.lufs)} LUFS, range ${n(r.range)} LU, true peak ${n(r.truePeak)} dB, rms ${n(r.rms)} dB, centre ${r.centre.toFixed(0)} Hz`);
  console.log(`balance  ${Object.entries(r.bands).map(([band, level]) => `${band} ${n(level, 0)}`).join('   ')}  (dB of the whole)`);
  console.table(Object.fromEntries(r.tracks.map((t) => [t.name, { notes: t.notes.length, 'peak dB': n(t.peak), 'rms dB': n(t.rms), 'centre Hz': t.centre.toFixed(0) }])));
  for (const fault of r.faults) console.log(`! ${fault}`);
  console.log(join(folder, 'mix.wav').slice(project.length + 1));
}

try {
  if (!process.argv[2]) throw new Error('Which piece? node tools/render.mjs NAME');
  print(await renderPiece(process.argv[2]));
} catch (error) {
  // The stack without Node itself: the line of the script that failed is what the reader needs.
  console.error(error.stack.split('\n').filter((line) => !line.includes('node:internal')).join('\n').replaceAll(pathToFileURL(project).href, '').replaceAll(project, ''));
  process.exitCode = 1;
}
