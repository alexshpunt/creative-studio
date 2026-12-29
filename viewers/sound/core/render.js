// From a script to samples. The format of a piece is in the skill make-sound.
import { limit, duck } from './dynamics.js';
import { hz, midi } from './music.js';
import { random } from './random.js';
import { RATE, addInto, channels, db, each, fade, gain, lengthOf, pan, samplesIn, stereo } from './signal.js';

const PIECE = ['length', 'loop', 'bpm', 'seed', 'tracks', 'master'];
const TRACK = ['play', 'notes', 'at', 'effects', 'gain', 'pan', 'duck'];
const NO_CLICK = 0.002; // seconds: every note ends with this fade, whatever its envelope does
const SILENT = db(-80); // a tail below it is cut

function refuseUnknown(object, known, where) {
  const wrong = Object.keys(object).find((key) => !known.includes(key));
  if (wrong) throw new Error(`${where} has an unknown field "${wrong}". There are: ${known.join(', ')}`);
}

/** Refuses a piece that cannot be played, with the reason. */
export function validate(piece) {
  if (!piece || typeof piece !== 'object') throw new Error('A piece is `export default { tracks: { … } }`');
  refuseUnknown(piece, PIECE, 'The piece');
  if (!Object.keys(piece.tracks ?? {}).length) throw new Error('The piece has no tracks');
  if (piece.loop && !(piece.length > 0)) throw new Error('A loop needs `length` in beats');
  for (const [name, track] of Object.entries(piece.tracks)) {
    refuseUnknown(track, TRACK, `Track "${name}"`);
    if (typeof track.play !== 'function') throw new Error(`Track "${name}" needs \`play\`, a function that returns a sound`);
    if (track.duck && !(track.duck.by in piece.tracks)) throw new Error(`Track "${name}" ducks under "${track.duck.by}", which is not a track`);
  }
}

function refuseBroken(sound, where) {
  const list = Array.isArray(sound) || sound instanceof Float32Array ? channels(sound) : [];
  if (!list.length || list.length > 2 || !list.every((c) => c instanceof Float32Array)) throw new Error(`${where} did not return a sound`);
  for (const channel of list) {
    let sum = 0; // one sample that is not a number spoils it, so only a broken sound is searched
    for (let i = 0; i < channel.length; i++) sum += channel[i];
    if (Number.isFinite(sum)) continue;
    const bad = channel.findIndex((x) => !Number.isFinite(x));
    throw new Error(`${where} has a sample that is not a number, at ${(bad / RATE).toFixed(3)} s`);
  }
  return sound;
}

const applyEffects = (sound, effects, context, where) =>
  effects.reduce((input, effect, i) => refuseBroken(effect(input, context), `${where}, effect ${i + 1},`), sound);

/** Puts what sounds after the end of a loop back to its start, as it would sound at the second time. */
function fold(sound, length) {
  return each(sound, (channel) => {
    const out = new Float32Array(length);
    for (let i = 0; i < channel.length; i++) out[i % length] += channel[i];
    return out;
  });
}

/**
 * Plays notes. Two notes with the same pitch, length and velocity are the same sound, unless the instrument reads `random` or `index`,
 * so such a note is played once and used again.
 */
function player(play, name, { beat, seed }) {
  const known = new Map();
  return (note, i) => {
    const key = `${note.midi} ${note.seconds} ${note.velocity}`;
    if (known.has(key)) return known.get(key);
    let own = false;
    const sound = refuseBroken(play({
      ...note, beat, hz: note.midi === undefined ? undefined : hz(note.midi),
      get index() { own = true; return i; },
      get random() { own = true; const stream = random(`${seed}/${name}/${i}`); Object.defineProperty(this, 'random', { value: stream }); return stream; },
    }), `Track "${name}"`);
    const faded = fade(sound, { to: NO_CLICK });
    if (!own) known.set(key, faded);
    return faded;
  };
}

const timesOf = (piece) => {
  const beat = 60 / (piece.bpm ?? 60), wanted = piece.length === undefined ? undefined : samplesIn(piece.length * beat);
  return { beat, wanted, seed: piece.seed ?? 1, loopLength: piece.loop ? wanted : 0 };
};

/** Plays one track of a piece: `{ sound, notes }`, with its effects and its gain, but without `duck`, which needs the other track. */
export function playTrack(piece, name) {
  validate(piece);
  const track = piece.tracks[name], { beat, seed, loopLength } = timesOf(piece);
  const where = `Track "${name}"`, play = player(track.play, name, { beat, seed });
  const notes = (track.notes ?? [{ at: 0 }]).map((n, i) => {
    const start = (n.at + (track.at ?? 0)) * beat, number = n.note === undefined ? undefined : midi(n.note);
    const seconds = (n.hold ?? 1) * beat, velocity = n.velocity ?? 1;
    const sound = play({ midi: number, seconds, velocity }, i), offset = Math.round(start * RATE);
    return { start, seconds, midi: number, velocity, sound, offset: loopLength && offset < 0 ? offset + loopLength : Math.max(0, offset) };
  });
  const length = Math.max(1, ...notes.map((n) => n.offset + lengthOf(n.sound)));
  const dry = [new Float32Array(length), new Float32Array(length)];
  for (const n of notes) addInto(dry, n.sound, n.offset);

  let sound = applyEffects(dry, track.effects ?? [], { beat, random: random(`${seed}/${name}/effects`) }, where);
  sound = gain(pan(sound, track.pan ?? 0), db(track.gain ?? 0));
  if (loopLength) sound = fold(sound, loopLength);
  return { sound, notes: notes.map(({ start, seconds, midi: number, velocity }) => ({ start, seconds, midi: number, velocity })) };
}

function withoutSilence(sound) {
  const list = channels(sound);
  let end = lengthOf(sound);
  while (end > 1 && list.every((channel) => Math.abs(channel[end - 1]) < SILENT)) end--;
  return list.map((channel) => channel.slice(0, end));
}

/**
 * Brings the played tracks together: `{ seconds, loop, beat, tracks: { name: { sound, notes } }, mix }`. All sounds are stereo and have the
 * same length. The tracks do not have the master.
 */
export function mixdown(piece, played) {
  const { beat, wanted, seed } = timesOf(piece), loop = Boolean(piece.loop);
  const tracks = Object.fromEntries(Object.entries(piece.tracks).map(([name, { duck: by }]) => {
    const { sound, notes } = played[name];
    return [name, { notes, sound: by ? duck(sound, played[by.by].sound, by) : sound }];
  }));

  // A loop goes through the master twice and keeps the second time: then a compressor or a reverb is already in motion at the start.
  const sounds = Object.values(tracks).map((t) => t.sound), times = loop ? 2 : 1;
  const length = wanted ?? Math.max(...sounds.map(lengthOf));
  const sum = [new Float32Array(length * times), new Float32Array(length * times)];
  for (const sound of sounds) for (let t = 0; t < times; t++) addInto(sum, sound.map((channel) => channel.subarray(0, length)), t * length);
  const master = stereo(applyEffects(sum, piece.master ?? [(s) => limit(s)], { beat, random: random(`${seed}/master`) }, 'The master'));
  const mixed = loop ? master.map((channel) => channel.slice(length, 2 * length)) : wanted ? master.map((channel) => channel.slice(0, length)) : withoutSilence(master);
  const end = lengthOf(mixed);
  const finish = (sound) => stereo(each(sound, (channel) => { const out = new Float32Array(end); out.set(channel.subarray(0, end)); return out; }));
  for (const track of Object.values(tracks)) track.sound = finish(track.sound);
  return { seconds: end / RATE, loop, beat, tracks, mix: finish(mixed) };
}

/** Plays a whole piece in one go. `tools/render.mjs` does the same with one thread for each track. */
export function render(piece) {
  validate(piece);
  return mixdown(piece, Object.fromEntries(Object.keys(piece.tracks).map((name) => [name, playTrack(piece, name)])));
}
