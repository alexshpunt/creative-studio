---
name: model-3d
description: Use when you make or change a 3D model or a 3D scene.
---

# 3D models as scripts

If the work needs a capability that the studio lacks, follow [extend-creative-studio](../extend-creative-studio/SKILL.md) without waiting for a separate request.

How to model for Creative Studio. You model by writing scripts, not by clicking tools. The user watches the result and says what to change.

**Make also a small or simple model this way**, and not with a program of your own, such as a Python script. The user can open, comment and change only a work of Creative Studio.

ENGINE in this guide is the folder `../../viewers/3d` from this file. Write it as a full path. **Run every command in the folder of the project**, such as `node ENGINE/tools/check.mjs NAME`. The project needs no install: a work imports the engine by its name.

## The project

A project is a folder with works of one kind. If there is none for this work, make one: a folder with `scenes/` and a `package.json` that has this field:

```json
{ "private": true, "type": "module", "creativeStudio": { "kind": "3d", "files": "scenes" } }
```

The user looks at the works in the viewer, a page in the browser. It shows a changed file at once. Run `node ENGINE/server.mjs` in the background in the folder of the project, and give the user the address that it prints. If the port is taken, set `PORT`. An app that shows the viewer itself starts it itself, and a comment of the user there comes to you as a message with a picture and the place that it means.

The tools need a browser for pictures. In WSL some of them use Edge or Chrome of Windows, because a browser of Linux gets no graphics card there. Elsewhere run `npx playwright-core install chromium` once in ENGINE, or name a browser in `CHROME`. The Python tools need `pillow`, `numpy` and `scipy`; a tool that needs more says so at its top. The pictures and other results go to `.local/` of the project. Keep this folder out of Git.

## Principles

- **The script is the source.** One file in `scenes/` is one scene. It runs and gives the geometry, the materials, the light and the camera. No binary sources, no editor data, no hidden state.
- **You make your own tools, and they stay.** Look in `core/`, `kit/` and `tools/` of ENGINE first, then in `kit/` of the project. When the work needs a tool that does not exist, make it in `kit/` of the project from the start, not as a one-off in a scene: general, with its sizes as options. A scene holds only the numbers of its own object.
- **Keep the palette clean.** One tool for one job, tools that combine, no two ways to do the same. When a new tool makes an old one needless, remove the old one in the same change.
- **Model in the form that is easiest to generate.** Quads for what is soft or alive, solids for what is hard or cut. Triangles and export formats are not a concern of a model: they are made from it.
- **You check by eye and by numbers.** You have full access to geometry, materials and shaders, and nobody proves your picture for you: render it and look at it before you report.

## Work on a scene

1. For a real object, find references first, and take its proportions and sizes from them. Write the main sizes as constants at the top of the scene. For a character or anything with a shape that matters, make flat references first: see [References](#references).
2. Write `scenes/NAME.js`. The viewer shows a changed scene by itself and keeps the camera. A broken script shows its error there, and the last good picture stays.
3. `node ENGINE/tools/check.mjs NAME` prints the size, the height and the triangles of every part, and must print `PASSED`. It also prints the time of `build`: keep it under 2 s, the user waits for it after every change. It finds parts that nothing connects to the floor: the most common mistake of a model that is written blind.
4. `python3 ENGINE/tools/sheet.py NAME "OPTIONS" "OPTIONS" …` puts several pictures with their own cameras and modes into `.local/sheet.png`: the whole, the head, the hands, the wire at once. `"--around 12 --to 0,0.92,0 --away 6 --fov 19"` is a turntable. For one, `node ENGINE/tools/shot.mjs NAME`, then open `.local/NAME.png` with the read tool. Wait until the command ends before you read the file. Look first at the whole, then at the details with `--focus`, and at the shape alone with `--mode clay`.

A comment of the user names the part and the point in metres.

Work from large to small: the main volumes in `clay`, then the details, then materials and light. Do not polish a material on a wrong shape.

### Pictures

`node ENGINE/tools/shot.mjs NAME [options]` draws in a headless browser, in about 6 s, or in 2 s when `node ENGINE/tools/eye.mjs` runs in the background and keeps the browser open. `.local/eye.json` sends the work to another machine: see the top of `ENGINE/tools/shot.mjs`.

| Option | Meaning |
| --- | --- |
| `--views scene,front,right,top` | `scene` is the camera of the file. Flat, without perspective: `front` `back` `left` `right` `top` `bottom`. With perspective: `quarter` `low` `rear` |
| `--reference off\|behind\|over` | The reference pictures on the walls behind the model (default), or over it with `--opacity 0.5`, in a flat view |
| `--compare` | Paints where the silhouette is outside the reference (orange) and where it is missing (blue), and prints the match and the edges in cm for each flat view |
| `--region head` | Works only inside a region of the reference, with its large pictures: the camera, the comparison, the marks |
| `--blink` | The model and the reference side by side, in the same frame. In the viewer they take turns (key B): what jumps is wrong |
| `--grid` | A grid in metres on the walls and the floor |
| `--proportions` | The box, its middle lines and the named heights of the reference |
| `--focus PART` | Frames one part, by name or path, such as `lamp/tank` |
| `--from x,y,z --to x,y,z --fov 32` | Any camera |
| `--mode material` | Or `clay` (shape), `normals` (broken shading), `wire`: quads as quads, strong lines for the cage and fine ones for what `smooth` added |
| `--times 0,0.5,1` | Moments of a moving scene, side by side |
| `--size 640x640` `--out FILE` | Size of one cell, and where to write |

It also prints errors and warnings of the page, such as a shader that does not compile.

## Scene file

```js
import { box, cut, cylinder, group, part, stone } from 'llm-3d';

export default {
  light: 'studio',                                   // 'studio', 'soft' (even, as in reference photos), 'dark', 'day', or an object like those in LIGHTS of ENGINE/src/stage.js
  look: { tone: 'neutral', exposure: 1, bloom: 0.25, ao: true },  // tone: 'neutral' keeps colours, 'film' is soft, 'aces' has contrast
  camera: { from: [2, 1.4, 3], to: [0, 0.5, 0], fov: 32 },        // without it the viewer finds a view
  floor: true,
  animated: false,                                   // true when a shader uses `clock`; still scenes are drawn only on a change
  build: () => group({}, part(cut(box([1, 1, 1], { bevel: 0.02 }), cylinder(0.2, 3).translate(0, -1, 0)), stone(), { name: 'block' })),
  update(time, root) {},                             // optional: moves parts, a pure function of the time
};
```

- Metres and degrees. Y is up, +Z is the front, the floor is y = 0. Use real sizes: patterns, bevels and light depend on them.
- `build` returns any Object3D of Three.js, so everything of Three.js works: own geometries, lights, instances. Import it from `three/webgpu`, `three/tsl` and `three/addons/…`, never a second copy.
- Name every part and every group: the names are the layers of the viewer, see [Layers](#layers). `check` and `--focus` use them too.
- The result must be the same in every run: `random(seed)`, never `Math.random`; `clock`, never `time` of TSL or `Date`.
- A scene can import other files by a relative path, except its own library functions: those come from `llm-3d` and `llm-3d/kit`.

### Layers

The viewer shows the parts and groups of a scene as a tree. The user selects a part in the picture or in the tree, hides it, shows it alone or moves the camera to it. The tree comes from the names in the script, so build it for the user:

```js
build: () => group({ name: 'stool' }, seat(), group({ name: 'legs' }, ...[0, 1, 2].map(leg))), // stool/seat, stool/legs/leg 1, …
```

- Put what belongs together into a `group` with a name: the legs, the lid with its knob. The user can then hide or examine it as one thing. A group without a name has no row.
- The path of names is the ID of a layer. Give the parts of one group different names, and keep a name when you change its part: the viewer then keeps what is hidden and selected, and a comment stays on its part. A second part with the same name gets `~2`, such as `stool/leg~2`, and this number can go to another part when the order changes.
- `copies` is one layer. Use `part` for each copy that the user must select or hide alone.
- A model has no timeline, also when `update` moves it. If the motion is the work, make it with [animate-character](../animate-character/SKILL.md) or [animate-2d](../animate-2d/SKILL.md).
- Do not hide a part in the script because the user hid it in the viewer. The viewer changes only what it shows. `/state` has the selected layer (`picked`), the hidden ones (`hidden`) and the one that shows alone (`solo`).

## Library: `ENGINE/core/`

The head of each function explains its arguments.

**Solids** (`core/solids.js`) are closed shapes of [Manifold](https://github.com/elalish/manifold). They have methods that return a new solid: `translate(x, y, z)`, `rotate(x, y, z)` in degrees, `scale`, `mirror`, `warp((v) => { v[0] += … })`, `refineToLength`, `trimByPlane`, `split`, `volume`, `boundingBox`.

| Need | Function |
| --- | --- |
| Basic bodies, standing on y = 0 | `box([w, h, d], { bevel })`, `cylinder(r, h, { top, bevel })` |
| Centred ones | `sphere(r)`, `torus(r, thickness)` |
| Round things: vases, lamps, wheels | `lathe([[radius, y], …], { wall, degrees })`, bottom to top |
| Flat shapes in XY | `rect(w, h, { round })`, `circle(r)`, `polygon(points)`, with `add`, `subtract`, `offset` |
| Plates, letters, gears | `extrude(shape, depth, { bevel, twist })`, depth along Z, centred |
| Wires, pipes, mouldings | `tube(path, r)`, `sweep(shape, path, { closed, scale })`; `bend(points, radius)` makes a path with round corners |
| Hulls, bodies, blades | `loft(sections)`, `hull(...solids)` |
| Organic shapes | `sdf(([x, y, z]) => distance, { min, max, detail })`, positive inside |
| Smooth profile through a few points | `smooth(points, { count, closed })` |
| Join and cut | `union`, `cut(from, ...tools)`, `intersect` |
| Another material inside a cut | `cut(paint(body, red), paint(hole, wood))` |
| Any closed geometry of Three.js | `solid(geometry)` |

**Quads** (`core/quads.js`) are surfaces of four-sided faces for bodies, clothes, shoes, everything soft. You build a coarse cage from tables of measured numbers, change it, and make it smooth. Every method returns a new surface.

| Need | Function |
| --- | --- |
| A cage around an axis | `skin(rings, { tag, caps })`. Rings: `hoop({ x, y, z })` around a body with sizes as read from the pictures, also slanted; `ring({ axis, at, size, square })` around any axis; `bar` for a palm whose end becomes fingers |
| Numbers between the rows of a table | `track(rows)` |
| Holes and joints | `.drop(tag)`, `.bridge(near, other)` joins two rims with the same number of points, `.fork` splits a rim in two (trousers), `.fill(near, { tag, rows })`, `.join`, `.weld` |
| Pull a piece out: finger, thumb, pocket | `.push(select, steps)` with `spin(axis, degrees)` for a bend; `.pull(select, stations)` along a path with a round ring at each place, or with the outline `edge` that `Scan.slice` gives |
| Grow a rim ring by ring: a socket, the back of a head | `.grow(near, steps)`, then `.fill()` |
| A surface that a tool measured, from a file in `assets/` | `Quads.measured(json)` |
| Mirror | `.reflect()` |
| Soft shapes: nose, cheek, tongue of a shoe | `.sculpt([{ at, radius, push, mirror }])`, brushes as in a sculpting program |
| Folds, seams, dents | `.fold([{ path, width, height, mirror }])` along rough points; the fold finds the surface itself |
| A zip, a lace, a cord on the surface | `tube(quads.trace(roughPoints), r)` |
| Any rule for each point | `.move((point, normal, tag) => point)`, `.offset((point, normal, tag) => metres)` |
| Hard edges | `.crease('tags', 1)` at the borders of submeshes, or a function of the edge |
| Round it | `.smooth(2)`. Sculpt and fold after it, where there are enough points, and `.smooth(1)` again rounds the folds |
| Submeshes | A tag on each face. `part(quads, { sole: rubber, upper: leather })` makes one mesh with a run of indices for each tag, so no gap appears between them. A click names the submesh: `runner/left shoe:sole` |
| A solid for `cut` and `union` | `solidOf(quads)` |

- Close every surface: turn the end of a sleeve or a collar inwards and cap it there. `check` finds open rims.
- A hole of a × b faces has a rim of 2(a + b) points. Choose the points of the sleeve first, then the hole.
- Take the sizes from `reference.py measure`, row by row.
- A fold needs a ridge of at least one and a half faces, or it becomes a staircase: `smooth` once more before it.

**Parts** (`core/parts.js`): `part(solid or quads, material, { name, at, turn, scale, crease })`, `pair(left, material, 'shoe')` for the left and the mirrored right one, `group({ name, at, turn }, ...children)`, `copies(part, places)` for ten and more of a kind, `around(count, (angle, i) => …)`, `random(seed)`.

**Materials** (`core/materials.js`) are physical materials with patterns computed from the position in metres. There are no UVs and no textures to manage, except for the paint of `bake.py`.

- Ready ones: `metal`, `painted`, `wood`, `glass`, `stone`, `plastic`, `cloth`, `glow`. All take `color`, `roughness`, `seed`, and any option of `MeshPhysicalMaterial`.
- `pbr({ … })` takes every option of `MeshPhysicalMaterial` as a value or as a node of TSL: `pbr({ color: mix(a, b, noise(0.02)), clearcoat: 1 })`. Also `position` (moves the surface), `normal`, `emissive` and `opacity`.
- Patterns for own shaders: `noise(size)`, `cells(size)`, `ramp(value, from, to)`, `edges(radius)` finds bevels for wear, `relief((place) => height)` gives a normal from a height in metres, `grain(size, { deep, on })` a fine one of threads or pores over another normal. A painted picture is flat from near: the grain is what makes it cloth.
- **Numbers and colours go into a shader through `input(number)` and `tint(colour)`**, as the library does by itself. A constant in the code makes a new shader for each value, and the graphics card compiles each for 1 to 5 s while the picture stands still. Four planks with their own `seed` took a minute before this.
- `clock` is the time for shaders that move. See `ENGINE/kit/flame.js`.
- Write shaders in TSL (`Fn` of `three/tsl`), which becomes WGSL or GLSL. The viewer draws with WebGPU, the pictures of `shot` with WebGL 2, and both must show the same picture. So `glslFn`, `wgslFn` and compute shaders work only on one side. `ShaderMaterial` and `onBeforeCompile` do not work at all.
- For a picture as a texture put the file into `assets/` with its source and licence, and use `triplanarTexture`.
- **Paint from pictures** (`core/projection.js`), for skin and everything that a pattern cannot say: `await picture(url)` loads one at the top of a scene, `projected({ front, right, back }, { size, at })` throws them on the part from their sides, in the same box as a region of the reference, `engraved` makes a fine relief from their dark and bright places, `graded` corrects the colour. The pictures must have no light in them: `tools/paint.py` takes it out. `baked(url)` loads the paint and the relief that `tools/bake.py` made for one surface with `unwrap`: use it for a part that is seen from all sides, because thrown pictures smear where the surface turns away. Compare the colours under `light: 'soft'`.

## References

A reference is six flat pictures that fit one box. The scene names the box, and the model must fill it:

```js
reference: { size: [1.881, 1.83, 0.367], pictures: 'runner', marks: { y: { chin: 1.58 }, x: { 'left wrist': 0.74 } } },
build: () => null, // a scene may have only a reference
```

`pictures` is a folder in `assets/` with `front.webp`, `back`, `left`, `right`, `top`, `bottom`. `views: ['front', 'right']` if there are fewer. `at` moves the box. A view has the name of the side of the camera: `right` is seen from +X, so the nose points to the left there, and it shows the left hand of a person.

To make one:

1. Generate one sheet with all views on a plain background: the same thing, the same scale, orthographic. One sheet keeps the views alike, single pictures do not.
2. `python3 ENGINE/tools/reference.py cut SHEET NAME --grid 2x3 --views front,back,right,left,top,bottom` cuts it.
3. Generate each view again in high resolution from its cut, with a transparent background and "keep the silhouette exactly".
4. The image model draws `top` and `bottom` with perspective: the shoes stick out far in front. Draw a flat layout of coloured shapes from the sizes of the front and the side, and generate these two from it.
5. `python3 ENGINE/tools/reference.py fit NAME --height 1.83 front=FILE …` trims them, prints `size` and says which views do not agree.
6. `python3 ENGINE/tools/reference.py measure NAME front --size 1.881,1.83,0.367 --at 0.5,1.2` prints the spans of the silhouette in metres. Take the sizes of the model from here, not by eye.

A part that must be exact, such as a face, needs its own larger pictures: 1.88 m on 2048 pixels leave 200 for a head. That is a region:

```js
regions: { head: { size: [0.34, 0.34, 0.34], at: [0, 1.5, 0], pictures: 'runner/head', views: ['front', 'right', 'back'] } }, // inside `reference`
```

`python3 ENGINE/tools/reference.py zoom NAME head --size … --box=…` cuts it from the views, you draw each cut again with more detail, and `place` lays the drawing exactly over the cut. The viewer gets a button for each region.

While you model, draw `--compare` from all sides after each large step. The match says how good the outline is, not the shape inside it: look at `--reference over` too.

### A likeness: a scan as a measure

Brushes and tables of numbers do not reach the likeness of a person, of worn clothes or of a shoe. Make a dense scan of each part from its pictures, lay a light cage of your own quads on it, and paint the cage from the pictures. The scan is a measure and never the model. 

1. **Pictures of one part alone**, from the front, right, back and left, and from above for what looks up. A jacket is drawn as if nobody wears it, but filled as by a body: whole hems, nothing in front. `ENGINE/tools/reference.py frame` brings the pictures to one height and one axis.
2. `ENGINE/tools/scan.py make assets/NAME/scan/PART.npz --height H 0=front.webp 90=right.webp 180=back.webp 270=left.webp` makes the scan on a machine with an NVIDIA card, which `ENGINE/tools/scan-install.sh` prepares. `scan.py see` draws a scan or a cage from all sides, to read numbers from it.
3. For a face, `ENGINE/tools/marks.py` finds the landmarks on the scan, and with `--pictures` the same ones in the pictures.
4. Write the recipe: `parts: { name: { scan, cage: (scan, read) => Quads, trust, free, paint } }`. Build the cage for movement: loops around eyes and mouth, three rings at every joint, rings along the limbs. `Scan.slice` gives the middle and the outline of a limb for the stations of `pull`, `Scan.outermost` a point of its outside. `trust` says where the scan shows this part, `free` what may move.
5. `node ENGINE/tools/cover.mjs scenes/NAME/covers.js assets/NAME/scan [PART …]` lays the cages on the scans, unwraps them and writes `assets/NAME/shape/PART.json` for `Quads.measured`. It prints how far each is from its scan: 0.5 mm in the middle is good.
6. `ENGINE/tools/bake.py assets/NAME/scan assets/NAME [PART …]` paints: the colour from the pictures without their light, and the relief of the scan as a map of normals. Run it on a machine with an NVIDIA card and bring `PART-color.webp` and `PART-normal.webp` into `shape/`. The scene loads them with `await baked(url)`. The head of the file explains the options of `paint`.
7. Look at it from all sides: `python3 ENGINE/tools/sheet.py NAME "--around 12 --to 0,1.68,0 --away 1.6 --fov 12.5"`, for the whole and for each part. An angle that no picture shows is where it breaks.

- **Never change a file of `shape/` by hand.** Change the recipe or the tool and run it again.
- **A scan never has quite the proportions of its pictures.** Lay the picture on it by landmarks or by pairs of places (`match`), or the eyes land on the cheeks. `bake.py` softens the pairs by itself until no skin is twisted.
- **One picture owns a pattern.** Two views never agree to the millimetre: stripes, a zip or a pocket that both paint become double. Give the pattern to one view with `where` and `through`, and draw the other views without it (`plain/`).
- **An image model draws everything anew**, also what it should keep. `ENGINE/tools/reference.py merge` takes only the change from its picture, such as the bare neck instead of a collar.
- **Light is taken out by one form over the whole part.** Where the form changes, such as from the neck to the collar of the scan, a line stays in the paint. `trust` of `paint` says where the pictures show the part itself.
- **A single point that caught a wrong place of the scan is a spike.** `calm` takes it back; set it to 0 where thin things such as ears must stay.
- **An eyeball stands in the middle between the corners of the eye**, and a gaze turns it. An eyeball behind the iris of a man who looks aside pushes through the lid.

**Without a scan**, a face alone can come from two pictures: `ENGINE/tools/depth.py` reads their relief on a machine with an NVIDIA card, `ENGINE/tools/wrap.mjs` lays `face()` on it, `ENGINE/tools/paint.py` takes the light out of the pictures for `projected`. The heads of these files explain their recipes. It is quicker and good from the front, but nothing is measured from three quarters and behind: prefer the scan.

## Kit: `ENGINE/kit/`

Ready things that scenes share, built from the library. Each takes its sizes and material as options and stands on y = 0.

| Function | What it is |
| --- | --- |
| `knob({ radius, height, teeth, material })` | A knurled knob or cap |
| `slots({ count, radius, y, width, height })` | Tools for `cut`: a ring of air slots in a round wall |
| `face({ points, eyes })` | The quads of a face with loops around eyes, nose and mouth, open at its oval. `points` are the 468 landmarks of MediaPipe, `MEAN` by default; `MARKS` names them and `MIRROR` gives the other side. The mesh is from MediaPipe, Apache License 2.0 |
| `head({ points, eyes, skull, center, back, neck })` | A whole head: `face`, the lids around the eyes, rings back to a rough `skull`, and rings of the neck |
| `eyeball({ radius, iris, pupil })` | It looks to +z and has a submesh for each part |
| `hand({ y, wrist, knuckles, back, front, fingers, thumb })` | A flat left hand without a scan. `quads.reflect()` makes the right one |
| `flame({ height, power, strength })` | A swaying flame with its light; the scene needs `animated: true` |

## Rules of modelling

When the user explains why something is wrong, write the rule in the same turn into the `AGENTS.md` of the project, not only the fix in the work: in general terms, with the reason and with numbers that worked. A rule of the project wins over a rule here.

- **Nothing has a sharp edge.** A bevel of 0.5 to 3 mm on small things, 1 to 2 % of the size on large ones. The highlight on it is what makes an edge visible, and worn paint needs it too.
- **Draw a profile with `smooth` where the real thing is curved.** A lathe of straight pieces looks like a low-poly model however many segments it has.
- **Let parts overlap by 0.5 to 2 mm.** Faces that only touch leave gaps or flicker, and faces of a cut that lie in one plane leave a skin: let the tool stick out.
- **Things of one kind differ.** Give each plank or stone its own `seed`, and small changes of size, turn and colour.
- **Segments follow the size on the screen.** 48 are enough for small things, 96 for a large round silhouette.
- **`glass` shows only opaque things behind it.** What is inside a glass must be opaque, a flame too.
