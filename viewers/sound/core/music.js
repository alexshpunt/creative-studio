// Notes. A note is `{ at, hold, note, velocity }`: `at` and `hold` in beats, `note` a MIDI number, `velocity` 0..1. All helpers take and
// return plain lists of them, so they combine: `swing(repeat(pattern('x.x.'), 4, 4), 0.1)`.

const LETTERS = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const SHIFT = { '#': 1, b: -1 };
const CHORDS = {
  '': [0, 4, 7], m: [0, 3, 7], 5: [0, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], 7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10],
  9: [0, 4, 7, 10, 14], maj9: [0, 4, 7, 11, 14], m9: [0, 3, 7, 10, 14], add9: [0, 4, 7, 14], sus2: [0, 2, 7], sus4: [0, 5, 7],
  dim: [0, 3, 6], dim7: [0, 3, 6, 9], m7b5: [0, 3, 6, 10], aug: [0, 4, 8],
};
const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], harmonic: [0, 2, 3, 5, 7, 8, 11], dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10],
  pentatonic: [0, 2, 4, 7, 9], blues: [0, 3, 5, 6, 7, 10],
};

const named = (table, name, kind) => {
  if (!(name in table)) throw new Error(`No ${kind} "${name}". There are: ${Object.keys(table).join(', ')}`);
  return table[name];
};

/** 'A4' is 69, 'C4' is 60. A number stays as it is. */
export function midi(note) {
  if (typeof note === 'number') return note;
  const [, letter, sign, octave] = note.match(/^([A-G])([#b]?)(-?\d)$/) ?? [];
  if (!letter) throw new Error(`"${note}" is not a note. Write a letter, # or b, and an octave, such as A4 or Bb2`);
  return LETTERS[letter] + (SHIFT[sign] ?? 0) + 12 * (Number(octave) + 1);
}

/** The pitch of a note in hertz: `hz('A4')` is 440. */
export const hz = (note) => 440 * 2 ** ((midi(note) - 69) / 12);

/** The MIDI numbers of a chord by its name: `chord('Am7', 3)`. */
export function chord(name, octave = 4) {
  const [, root, kind] = name.match(/^([A-G][#b]?)(.*)$/) ?? [];
  if (!root) throw new Error(`"${name}" is not a chord. Write a letter and a kind, such as Am7`);
  const base = midi(root + octave);
  return named(CHORDS, kind, 'chord').map((step) => base + step);
}

/** A function from steps of a scale to MIDI numbers: `const s = scale('A', 'minor', 4); s(0)` is A4, `s(7)` A5, `s(-1)` G4. */
export function scale(root, kind, octave = 4) {
  const steps = named(SCALES, kind, 'scale'), base = midi(root + octave);
  return (step) => base + 12 * Math.floor(step / steps.length) + steps[((step % steps.length) + steps.length) % steps.length];
}

const HITS = { x: 0.8, X: 1, o: 0.4 };

/** Drums: one sign for each `step` (in beats). `X` loud, `x` normal, `o` soft, `.` nothing; spaces and `|` are for the eye. */
export function pattern(text, { step = 0.25, note } = {}) {
  const signs = [...text.replace(/[\s|]/g, '')], wrong = signs.find((s) => s !== '.' && !(s in HITS));
  if (wrong) throw new Error(`"${wrong}" is not a sign of a pattern. Use X, x, o and .`);
  return signs.flatMap((sign, i) => (sign === '.' ? [] : [{ at: i * step, hold: step, note, velocity: HITS[sign] }]));
}

/** A line of notes: `melody('A4 C5:2 -:1 E5+G5')`. `:2` is the length in beats (otherwise `each`), `-` a rest, `+` notes together. */
export function melody(text, { each = 1, velocity = 0.8 } = {}) {
  let at = 0;
  return text.trim().split(/\s+/).flatMap((token) => {
    const [names, length] = token.split(':'), hold = length === undefined ? each : Number(length), start = at;
    if (!(hold > 0)) throw new Error(`"${token}" has no length in beats`);
    at += hold;
    return names === '-' ? [] : names.split('+').map((name) => ({ at: start, hold, note: midi(name), velocity }));
  });
}

/** Chords by name, each for `each` beats: `chords('Am7 F C G', { each: 4, octave: 3 })`. */
export function chords(text, { each = 4, octave = 3, velocity = 0.8 } = {}) {
  return text.trim().split(/\s+/).flatMap((name, i) => chord(name, octave).map((note) => ({ at: i * each, hold: each, note, velocity })));
}

export const shift = (notes, beats) => notes.map((n) => ({ ...n, at: n.at + beats }));
export const transpose = (notes, steps) => notes.map((n) => ({ ...n, note: n.note + steps }));
/** The same notes `times` times, `every` so many beats. */
export const repeat = (notes, times, every) => Array.from({ length: times }, (_, i) => shift(notes, i * every)).flat();

/** Delays every second `step` by `amount` (0..0.5) of a step: the groove. */
export const swing = (notes, amount, { step = 0.25 } = {}) =>
  notes.map((n) => (Math.round(n.at / step) % 2 ? { ...n, at: n.at + amount * step } : n));

/** Small mistakes of a hand: `time` in beats, `velocity` as a part. */
export const humanize = (notes, random, { time = 0.01, velocity = 0.1 } = {}) => notes.map((n) => ({
  ...n, at: n.at + random.between(-time, time), velocity: Math.min(1, n.velocity * (1 + random.between(-velocity, velocity))),
}));
