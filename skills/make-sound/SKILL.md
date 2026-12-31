---
name: make-sound
description: Use when you make or change music or a sound effect.
---

# Sounds as scripts

If the work needs a capability that the studio lacks, follow [extend-creative-studio](../extend-creative-studio/SKILL.md) without waiting for a separate request.

How to make music and sound effects for Creative Studio. Every sound is a script. The user listens and says what is wrong, you edit the script, and the viewer plays the new version.

**Make also a small or simple sound this way**, and not with a program of your own, such as a Python script. The user can open, comment and change only a work of Creative Studio.

ENGINE in this guide is the folder `../../viewers/sound` from this file. Write it as a full path. **Run every command in the folder of the project**, such as `node ENGINE/tools/look.mjs NAME`. The project needs no install: a work imports the engine by its name.

## The project

A project is a folder with works of one kind. If there is none for this work, make one: a folder with `sounds/` and a `package.json` that has this field:

```json
{ "private": true, "type": "module", "creativeStudio": { "kind": "sound", "files": "sounds" } }
```

The user looks at the works in the viewer, a page in the browser. It shows a changed file at once. Run `node ENGINE/server.mjs` in the background in the folder of the project, and give the user the address that it prints. If the port is taken, set `PORT`. An app that shows the viewer itself starts it itself, and a comment of the user there comes to you as a message with a picture and the place that it means.

The tools need a browser for pictures. In WSL some of them use Edge or Chrome of Windows, because a browser of Linux gets no graphics card there. Elsewhere run `npx playwright-core install chromium` once in ENGINE, or name a browser in `CHROME`. A browser of Linux draws these pictures on the processor, which is slower. The pictures and other results go to `.local/` of the project. Keep this folder out of Git.

## Principles

- **One piece is one file** in `sounds/`: a song, a loop, an explosion. Everything is calculated, sample by sample. There are no recordings and no plugins.
- **The same script gives the same samples.** Chance comes only from `random`, which has a seed. Never use `Math.random()`.
- **The user hears the file that you measured.** One tool renders for both.
- An instrument that two pieces need goes into a file of its own in the project, and both import it.

## Work on a sound

1. Edit the script. The viewer renders it again and keeps the place, the selection and the mutes. A broken script shows its error, and the last good version goes on.
2. Look: `node ENGINE/tools/look.mjs NAME [--from 4] [--to 6]` prints the numbers and takes a picture of the viewer to `.local/NAME.png`. `node ENGINE/tools/render.mjs NAME` prints only the numbers. Both need `ffmpeg` for the loudness.
3. Correct what the numbers and the picture show, then ask the user to listen. Say what to listen for.

**You cannot hear.** The numbers find faults and the spectrogram shows structure, but neither says if it sounds good. Only the ear of the user decides that, so do not call a sound good. Ask after the first draft, not after ten rounds alone.

A comment of the user names the track, the time and the beats.

The viewer shows each entry of `tracks` as a layer with a mute button and a solo button. The layer opens to show when its notes play. The name of the entry is the name of the layer and its ID:

- Give each part that the user can want to hear alone a track of its own, such as the crack and the tail of an explosion. Name it after what it is.
- Keep the name when you change a track. The viewer then keeps its mute, its solo and its selection. Do not add an empty track only to show a layer.
- With a mute or a solo the user hears the tracks without the `master`. `/state` tells you the selected track (`track`), the track in solo (`solo`) and all tracks that the user does not hear (`muted`).

When the computer is busy, `node ENGINE/tools/away.mjs look NAME` does the same on another one, also for `render`. It copies the engine and the project there over SSH and brings the results back. Write the place to `.local/away` as `HOST:FOLDER`.

## A piece

```js
import { chords, compress, limit, pattern, repeat, reverb } from 'llm-sound';
import { bass, kick, pad } from 'llm-sound/kit';

export default {
  bpm: 100,        // default 60: then a beat is a second, which suits effects
  length: 32,      // beats. Needed for a loop. Otherwise the piece ends when it is silent
  loop: true,      // what sounds after the end goes on at the start
  seed: 1,         // another number: another chance
  tracks: {
    kick: { play: kick(), notes: repeat(pattern('X...X...X...X...'), 8, 4), gain: -5 },
    pad: {
      play: pad({ tone: 1200 }), notes: chords('Am F C G', { each: 8, octave: 3 }),
      at: 0,                                       // beats: moves the whole track
      effects: [(sound, { beat, random }) => reverb(sound, { decay: 2 })],   // beat is in seconds
      gain: -14, pan: -0.2,                        // dB, and -1 left to 1 right
      duck: { by: 'kick', depth: 6, release: 0.2 },  // steps back when the kick is loud
    },
  },
  master: [(sound) => compress(sound), (sound) => limit(sound, { push: 2 })],   // the default is [limit]
};
```

- A note is `{ at, hold, note, velocity }`: `at` and `hold` in beats, `note` a name or a MIDI number, `velocity` 0 to 1. A track without `notes` plays once at 0.
- An instrument is a function `(n) => sound`. It gets `n.hz`, `n.midi`, `n.seconds`, `n.velocity`, `n.beat`, `n.index` and `n.random`, its own stream of chance. Write one in the piece when the kit has none.
- A sound is a `Float32Array` of 48000 samples per second, or `[left, right]`.
- A parameter that moves is a **control**: a number, a function of the seconds, or another sound. `lowpass(s, sweep(200, 8000, 2))` opens a filter.
- An unknown field, a missing track or a sample that is not a number is refused with the reason.

See `ENGINE/tests/project/sounds/` for a small loop and a small effect.

**The user moves files in `sounds/`.** Look where a file is before you open it. Folders are groups in the list, and a name is unique in all folders.

## Building blocks

`core`, imported from `llm-sound`. The comment above each function in `ENGINE/core/` explains its options.

| Need | Functions |
| --- | --- |
| A tone | `osc` (sine, triangle, saw, square), `unison` (wide), `fm` (bells, electric pianos), `pluck` (strings), `modes` (struck wood, metal, glass) |
| Noise | `noise(random, seconds, 'white' or 'pink' or 'brown')` |
| Any formula | `make(seconds, (t) => …)` |
| A shape in time | `decay`, `adsr`, `line`, `sweep`, `drop`, `lfo`. Use it with `gain`, or as a pitch or a cutoff |
| Colour | `lowpass`, `highpass`, `bandpass`, `bell`, `drive` |
| Space | `reverb`, `echo`, `chorus`, `pan`, `width`, `mono` |
| Level | `gain` (a factor: `db(-6)`), `compress`, `duck`, `limit`, `peakTo`, `fade` |
| Put together | `mix`, `later`, `silence` |
| Notes | `pattern('x..X')`, `melody('A4 C5:2 - E5+G5')`, `chords('Am7 F')`, `chord`, `scale`, `midi`, `hz` |
| Change notes | `repeat`, `shift`, `transpose`, `swing`, `humanize` |
| Chance | `random(seed)`: `r()`, `r.between(a, b)`, `r.pick(list)` |

`kit`, imported from `llm-sound/kit`. Each is `name(options)` and gives an instrument. Its peak is the velocity, so the gains of tracks mean the same everywhere.

| Group | Instruments |
| --- | --- |
| Drums | `kick`, `snare`, `hat` (`ring: 0.35` is open), `clap` |
| Synths | `bass`, `pad`, `stab`, `lead`, `keys`, `chime`, `string` |
| Effects | `boom` (push), `blast` (fire, air), `crack` (first hit), `whoosh`, `clang`, `debris`, `zap` |

## The numbers

| Number | Meaning |
| --- | --- |
| `LUFS` | How loud it is to the ear. Streaming services play at about -14 |
| range | The difference between quiet and loud parts, in LU |
| true peak | The highest point, also between samples. Over 0 dB it distorts |
| balance | How much of the energy each band has, in dB of the whole |
| centre | Bright or dark, in hertz |
| table | Peak, RMS and centre of each track. A track far under the others is not heard |
| `!` | A technical fault: clipping, a click, silence, a cut end, an offset, a track that nobody hears, a mix that vanishes in mono |

In the spectrogram, time goes to the right and pitch goes up. A hit is a vertical line, a held note a horizontal one. A closer view is calculated again and shows more.

## Rules of sound

These are lessons from the numbers and from common practice. When the user explains why something is wrong, write the rule in the same turn into the `AGENTS.md` of the project, not only the fix in the work: in general terms, with the reason and with numbers that worked. A rule of the project wins over a rule here.

- **Layers make an effect.** A hit is a crack (milliseconds), a body, a tail and small pieces that follow. Offset the layers by some milliseconds.
- **Too dense is a problem of the mix, not of the limiter.** At -9.5 LUFS a loop was a brick. Quieter bass and pad brought the hits back at -12.7. Lower the tracks first and `push` last.
- **Bass stays in the middle.** Wide sounds go through `highpass` first.
- **The kick needs a place.** `duck` the bass and the pad under it.
- **Slow attack on a compressor keeps the hit**, a fast one flattens it.
- **A repeat needs a change**: `humanize`, other velocities, a fill at the end of the phrase.
