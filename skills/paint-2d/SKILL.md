---
name: paint-2d
description: Use when you paint or change a 2D picture, an illustration or a background.
---

# Pictures as scripts

If the work needs a capability that the studio lacks, follow [extend-creative-studio](../extend-creative-studio/SKILL.md) without waiting for a separate request.

How to paint 2D pictures for Creative Studio. Every picture is a set of scripts: no image model, no hand-made assets. The user looks at the picture and says what is wrong, you change the layer, and the viewer paints it again.

**Make also a small or simple picture this way**, and not with a program of your own, such as a Python script. The user can open, comment and change only a work of Creative Studio.

ENGINE in this guide is the folder `../../viewers/2d` from this file. Write it as a full path. **Run every command in the folder of the project**, such as `node ENGINE/tools/shot.mjs NAME`. The project needs no install: a work imports the engine by its name.

## The project

A project is a folder with works of one kind. If there is none for this work, make one: a folder with `scenes/` and a `package.json` that has this field:

```json
{ "private": true, "type": "module", "creativeStudio": { "kind": "2d", "files": "scenes" } }
```

The user looks at the works in the viewer, a page in the browser. It shows a changed file at once and lists the layers of the picture: the user selects one there or in the picture, hides it, or shows it alone. Run `node ENGINE/server.mjs` in the background in the folder of the project, and give the user the address that it prints. If the port is taken, set `PORT`. An app that shows the viewer itself starts it itself, and a comment of the user there comes to you as a message with a picture and the place that it means.

The tools need a browser for pictures. In WSL some of them use Edge or Chrome of Windows, because a browser of Linux gets no graphics card there. Elsewhere run `npx playwright-core install chromium` once in ENGINE, or name a browser in `CHROME`. A browser of Linux draws these pictures on the processor, which is slower. The Python tools need `pillow`. The pictures and other results go to `.local/` of the project. Keep this folder out of Git.

## Principles

- **One picture is one folder**, `scenes/NAME/`. Every element is a layer of its own, and every layer is a file of its own. `scene.js` joins them.
- **A picture is made in stages**, never in one go. What is written is on the disk and in Git before the next piece begins, so a session that breaks off loses one piece and not the picture.
- **Build the palette while you paint.** A picture leaves more behind than itself: every brush, pencil, material and way of mixing that it needed stays as a tool for the next one. See [Tools of your own](#tools-of-your-own).
- **`ENGINE/core/` is the paint box, `ENGINE/kit/` the palette**: tools that paint, and motifs. The project can have its own palette beside them.
- **The same files give the same picture**, on every machine and at every scale. All chance comes from `rng` or a seed, never from `Math.random()` or the time.
- **Look before you say that it is good.** Code that runs is not a picture. Take a shot after every change that can be seen.
- Everything is painted on the graphics card with WebGPU. Canvas2D is there for exact shapes.

## Work on a picture

1. Edit the file of the layer. The viewer shows it as soon as the file is saved. It keeps the zoom.
2. Take a shot and look at it (below). First the whole, then the places that changed at `--scale 2` or `3`.
3. Commit at every state that is worth keeping.

A comment of the user names the point in the units of the picture. Outside of an app, `/state` of the viewer tells what the user looks at: `pin` is the last point that the user clicked, `selected` the layer, `only` the layer that shows alone, and `hidden` the layers that the user has hidden.

### A new picture, stage by stage

1. **Plan**: write `scene.js` with the size and the names of all layers from the back to the front. The list is the plan. A layer without a file is left out of the picture; the viewer and the shot list it as not painted yet.
2. **What the layers share**: `palette.js` (the light, the colours, the materials), then the contours, a file for each part of the picture (`contours/head.js`, `contours/clothes.js`). Shadows, overlaps and reflections between layers come from these shared numbers, so no layer has to guess where another one is.
3. **Layers, one after another**: write one file, take a shot, look, correct, commit. Then the next one. Begin with the large ones that decide the light and the composition, and leave small details for the end.
4. **Together**: the whole picture, then the places where layers meet.

- The user sees the names of the layers in the viewer. Name each one after the thing that it paints, such as `roof`, and not `layer2`. What the user must select or hide alone is a layer of its own.
- One write is one file, and one file is one element. Never write several layers, or a whole picture, in one answer. If a file would become long, it holds more than one element: split it (the head is `face`, `eyes`, `mouth`, `brows`, `fringe`).
- After an interruption, a shot tells what is left: `Not painted yet: …`. Read `scene.js` and the shared files, and go on with the next missing layer.
- To change one element, read and edit only its file. Edit the lines that change; do not write the file again.
- Do not write a tool and layers in the same step.

### Tools of your own

Making tools is part of painting, not a detour. Do it without being asked.

1. **Read the style first.** Before the first layer, say what makes it: how the light falls, what the edges do, how colours mix, which surface shows through. Every answer is a tool.
2. **Look into the palette**: the tables below and the `kit/` of the project. Combine what is there: a tool, a surface, a way of mixing, a blend mode, a filter.
3. **Missing? Make it**, now, as a tool and not as a trick inside a layer: a function in `kit/` of the project. All of it is maths: no images, no loaded brushes. Colours, light, surface and sizes are arguments with good defaults, never constants of one picture. The comment above it explains them.
4. **Give it a sample**: a layer in a scene `toolbox` of the project.
5. **Then paint with it.** When the picture asks for more, improve the tool and not the layer, and look at the samples again.

### Shots

```
node ENGINE/tools/shot.mjs NAME                    the whole picture → .local/NAME.png
    --crop 300,200,400,300 --scale 3               a part, painted again at 3 pixels per unit
    --only sea                                     one layer alone on a checkerboard
    --sheet                                        every layer side by side
    --width 800    --out FILE
```

It prints the time of every layer, the graphics card and the layers that have no file yet, or the error with the file or the layer and the line.

`.local/eye.json`, such as `{"host": "workstation"}`, sends the work to another machine: the tool copies the engine and the project there over SSH, paints, and brings the picture back. `--on HOST` names another one, and `--on here` paints on this one.

### After a sketch

The picture stays code: the sketch is only read, never loaded by a scene. Keep it in `.local/ref/`.

1. Take `size` from the pixels of the sketch, so that one unit is one pixel.
2. `python3 ENGINE/tools/look.py SKETCH OUT.png --crop 420,220,230,230 --scale 5 --grid 10` shows a part with a grid. Read the contours from it as points: a face at grid 10, clothes and props at 25.
3. Write each contour into `contours/` as `outline([[x, y], [x, y, 1], …])`; the 1 makes a corner. Finish hidden parts of a shape under the thing that covers them, and paint from the back to the front.
4. `python3 ENGINE/tools/look.py SKETCH OUT.png --over .local/NAME.png` lays the lines of the sketch in red over the shot. `--beside` puts the two next to each other, which shows differences of light and colour. For a finished reference, read its colours with numbers and not by eye.

## Scene format

```
scenes/NAME/
  scene.js          size, seed, the list of the layers
  palette.js        shared colours, materials, the light
  contours.js       shared shapes and places; a folder contours/ when there are many
  tools.js          helpers that several layers of this picture use, if there are any
  sky.js house.js   one file per layer, with the name of the layer
```

```js
// scene.js
export default {
  size: [1600, 1000],               // units; x to the right, y DOWN
  seed: 3,                          // optional, changes all chance in the picture
  layers: ['glow', 'house', 'grass'], // from the back to the front
};
```

```js
// house.js: gets `art` and makes the layer 'house'. Layers that only it needs, such as a study, are in the same file.
import { css, shape } from 'llm-2d';
import { WALL } from './contours.js';
import { STONE } from './palette.js';

export default (art) => {
  art.draw('houseStudy', (c) => { c.fillStyle = css(STONE); c.fill(shape(WALL)); }, { visible: false });
  art.repaint('house', 'houseStudy', { sizes: [12, 6, 3] });
};
```

The other two kinds of layers:

```js
export default (art) => art.shader('glow', { values: { tint: '#ffd9a0', at: [800, 400] }, code: `fn paint(p: vec2f) -> vec4f { return vec4f(tint, soft(circle(p, at, 200.0), 80.0)); }` });
export default (art) => art.strokes('grass', (brush, { rng }) => { brush([[100, 900], [104, 860]], { width: 4, color: '#3a6650', pressure: 'blade' }); });
```

A small example is `ENGINE/tests/project/scenes/hut/`.

| Layer | For | Notes |
| --- | --- | --- |
| `art.shader(name, { code, values })` | light, skies, water, textures, anything soft or endless | WGSL, `p` in units, the answer is sRGB with alpha, not premultiplied |
| `art.draw(name, (c, { rng, read, size }) => …)` | exact shapes: buildings, silhouettes, gradients | Canvas2D in units |
| `art.strokes(name, (brush, { rng, read, size }) => …)` | grass, foam, birds, hair: marks that you place | tens of thousands are cheap |
| `art.repaint(name, source, options)` | turning a smooth study into a painting | compute shader, follows the edges of the source |

Options of every layer:

| Option | Meaning |
| --- | --- |
| `uses: ['sky']` | layers under it that it reads. A shader calls `sky(p)`; `draw` and `strokes` call `read('sky')`. `'below'` is everything painted so far |
| `blend` | light: `screen add dodge lighten`; dark: `multiply burn subtract darken`; contrast: `overlay hard soft`; `color` changes only hue and vividness, `luminosity` only light and dark; `pigment` mixes like wet paint, blue on yellow gives green; `difference`, `normal` |
| `opacity` | 0..1 |
| `clip: 'land'` | shows only where that layer has paint |
| `filters: [blur(6), roughen(3, 16)]` | change the finished layer. An own filter is `{ code, values }` whose code reads `layer(p)` |
| `visible: false` | a helper: others read it, the picture does not show it. In the viewer it is marked "(helper)" and starts hidden |

A layer name is one word such as `farHills`, not `below`, `layer` or a reserved word of WGSL (`self`, `from`, `shared` …).

### Shader code

Each entry of `values` becomes a variable of that name: a number is `f32`, a colour `vec3f`, a point `vec2f`, a list of more than four numbers or a list of points an array, with its length in `<name>Count`. Give what differs between two uses of a tool as `values` and not inside `code`: the same code is compiled once, about 0.2 s, for all of them. Colours are `'#rrggbb'` everywhere.

Without an import, every shader and filter has (`ENGINE/core/wgsl.js`):

| | |
| --- | --- |
| Numbers | `size`, `pixel` (size of a pixel in units), `PI` |
| Chance | `hash(p)`, `hash2(p)`, `noise(p)`, `fbm(p, octaves)` about -1..1, `ridges(p, octaves)` sharp crests 0..1, `cells(p)` distance to the point, to the border, and the number of the cell. One wave is one unit: divide `p` by the wanted size |
| Shapes | signed distances in units, negative inside: `circle(p, at, r)`, `box(p, at, half, r)`, `segment(p, a, b)`; `join(a, b, k)` melts two together; `cover(d)` gives a sharp edge, `soft(d, width)` a soft one |
| Tools | `turn(p, degrees)`, `remap(v, a, b)` to 0..1, `square(v)` |
| Colour | `mixColor(a, b, t)`, `mixPigment(a, b, t)`, `shiftColor(c, light, vivid)`, `luma`, `toOklab`, `fromOklab` |

### Brush

`brush(points, { width, color, end, alpha, pressure, dry, texture })`. `pressure` is `even`, `taper` (a stroke of a painter), `blade` (grass, hair), `leaf` or a function of 0..1. `dry` 0 is wet paint, 1 an almost empty brush. `end` is the colour at the end of the stroke.

`repaint` options: `sizes` of the brushes from large to small, `length` in widths, `angle` (degrees or a function of x, y; without it strokes follow the edges, and `calm` is the direction where there are none), `detail` 0..1, `unrest` in lightness, `inside(x, y)`, and `alpha dry texture pressure` of the brush. Sizes that work: large quiet areas `[84, 40, 19, 9]`, rocks `[30, 14, 7]`, a small object `[12, 6, 3]` with `detail: 0.95`.

### Helpers for JavaScript (`llm-2d`)

| Need | Helper |
| --- | --- |
| Colour | `mix(a, b, t)` and `ramp(stops)` through OKLab, `mixPigment(a, b, t)` as paint that is stirred, `shift(color, { light, vivid, turn })`, `css(color, alpha)` for Canvas2D, `rgb` |
| Lines | `spline(points, step)`, `outline(points, { closed, step })` through points that are read off a drawing, with corners `[x, y, 1]`, `subdivide(points, step, closed)`, `wobble(points, noise, amount, size)`, `heightAt(line, x)`, `shape(points, closed)` as a Path2D |
| Chance | `noiseField(seed)` gives `noise(x, y)`; `random(seed)` gives an `rng` with `range spread pick shuffle` |
| Places | `scatter(rng, box, gap, inside)` for things that must not touch, such as flowers; `jitter(rng, box, gap)` for things that overlap |

### Tools (`llm-2d/kit`)

The comment above each function in `ENGINE/kit/` explains all its options. The layer options work on every one of them.

| Tool | What it does |
| --- | --- |
| `materials.skin(color, changes)`, also `clay cloth velvet satin enamel wax metal` | what a surface does with light: shade, light through skin, highlight, light from behind. Plain numbers, change any of them |
| `sculpt(art, name, contour, material, { round, swell, marks, from, edge })` | a volume out of a contour, lit as a material. `marks` raise, press in and tint it |
| `locks(art, name, [{ first, last, shine, tint, fade }], material, { grooves, hairs, overlap })` | hair as broad locks between two edge lines, one over another |
| `iris(art, name, { at, r, color, light, dark, glint, clip })` | a glossy eye: pupil, threads, light that gathers opposite the reflection |
| `airbrush(art, name, marks, options)` | soft spots and lines. A line with `cut` has one sharp side, as along a mask: eyelids, folds, nostrils |
| `shadow(art, name, contours, { by, soft, color, alpha, clip })` | what things drop on the layer `clip` |
| `apply(art, name, media.pencil, (c, { rng }) => …, { surface })`, also `chalk charcoal marker watercolor gouache spray` | a Canvas2D drawing in a medium that shows its surface: `paper canvas wood plaster smooth` |
| `ground(art, name, { surface, color, within })` | the bare surface itself |
| `hatch(c, contour, { gap, angle, width, color, rng })` | lines of a hand that fill a contour |
| `art.strokes`, `art.repaint` | the bristle brush, see [Brush](#brush) |

### Motifs (`llm-2d/kit`)

| Motif | What it paints |
| --- | --- |
| `cloudySky(art, name, { horizon, sun, colors, amount, drift })` | a sky with cumulus clouds, lit from the side |
| `sea(art, name, { sky, horizon, sun, deep, glitter, swell })` | water that mirrors the layer `sky` |
| `rockFace(art, name, { land, light, colors, turf, grain })` | cracked rock with turf out of a silhouette layer |
| `meadow`, `blade`, `flower` | grass and flowers, inside `art.strokes` |
| `form(c, contour, { color, shade, light, line }, { depth, dark, lit, rim, width, paint })` | a solid thing with shade, light and an ink contour, inside `art.draw` |
| `ink(c, points, { width, color, closed, thin })` | an ink line that swells; a closed one is heavy in the shade |
| `strands(c, first, last, { count, width, colors, rng })` | hair, paper grain or pages between two lines |
| `edge`, `inside`, `blurred` | light along a contour, painting inside a contour, soft paint |
| `gull(brush, at, { span, bank, lift, color, tip })` | a gliding gull |
| `finish(art, name, { bloom, vignette, weave })` | the last layer: glow, darker corners, canvas |

**A new motif** is a function in `kit/` of the project. It takes `art` and a layer name, or `brush` and a place. Move a motif out of a scene when a second scene needs it, not before.

## Rules of the picture

When the user explains why something is wrong, write the rule in the same turn into the `AGENTS.md` of the project, not only the fix in the picture: in general terms, with the reason and with numbers that worked. A rule of the project wins over a rule here.

- **Decide the light first**: one source, its direction and its colour, and one colour for the shade. Then give the same two colours to every layer. At a sunset, for example, everything warm comes from the sun and everything cold from the sky.
- **Three depths**: a dark near ground, the subject in the middle, a pale far ground. Far things lose contrast and take the colour of the sky.
- **Study, then paint.** Make a smooth study with a shader or shapes, and `repaint` it. Keep the study visible under the strokes as the underpainting, so that no bare canvas shows. A study of a cut-out object is a helper (`visible: false`).
- **Large strokes for quiet areas, small ones only where the eye should stop.** The same brush everywhere looks like a filter.
- **A vector edge betrays the computer.** Use `wobble` for outlines, `roughen` for finished layers, or a repaint.
- **Shade is a colour, not black.** Mix towards the colour of the sky, and use `mix` or `mixColor`, because plain RGB mixing goes grey.
- **An illustration has coloured ink**: a dark tone of the thing itself, never black, thin towards the light and heavy in the shade. Each material is four colours (colour, shade, light, line), and all shades lean to the same violet. Shadows that one thing casts on another tie the props to the figure.
- **Soft art without lines**: form comes from `sculpt` alone, so every overlap needs its shadow, one wide and faint and one narrow and dark. Skin turns red towards its edges, not dark, and hair stays warm in the shade. A sharp edge stays only where two things meet; inside a form use marks, and `cut` for folds. Break up the seams, such as cheek and ear, with the airbrush.
- **Hair is a few broad locks**, each with its own light band, and then one soft shade over the whole mass. Many thin locks look like rope.
- The weave of `finish` looks like a grid on skin. Use `weave: 0` for figures.
- One `finish` at the very end ties the layers together. Keep it weak.

## Traps

- `pow()` of a negative number is NaN and gives black holes: use `square()`. `smoothstep(low, high, v)` needs `low < high`.
- The chance of a layer comes from its name: a new name gives other strokes, hairs and flowers.
- A layer file imports shared files, never another layer: that would tie the layers to each other.
- `scatter` with a tiny gap over a large area takes seconds. Use `jitter` where the things overlap anyway.
- The first paint of a changed shader is slower, because the browser compiles it. That is not the cost of the layer: take the shot twice before you optimise.
- Reading a layer in JavaScript (`read`) waits for the graphics card. A shader with `uses` does not.
