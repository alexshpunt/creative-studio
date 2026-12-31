---
name: animate-2d
description: Use to make or change a 2D animation, such as an SVG object on a curve, a moving illustration or a diagram with keyframes.
---

# 2D Animation

Build a scene with named layers, not a single flattened drawing. Use the shared player even for a short clip. Do not write a player in the work. For a missing capability, follow [extend-creative-studio](../extend-creative-studio/SKILL.md) without waiting for a separate request.

ENGINE is `../../viewers/motion` from this file. Use its absolute path. Read [the paper plane](../../viewers/motion/tests/project/animations/flight.js) for an example.

## Make the work

1. Use a project of kind `motion`. If there is none, make a folder in the working project with an `animations/` folder and this `package.json`. Do not replace the package of a different project.

   ```json
   { "private": true, "type": "module", "creativeStudio": { "kind": "motion", "files": "animations" } }
   ```

2. Write one file per work, such as `animations/leaf.js`. No install is needed. The viewer imports the engine by name.

   ```js
   import { animation, follow, keyframes } from 'llm-motion';

   const drift = keyframes([[0, 0], [1, 0.7], [3, 1]]);
   export default animation({
     width: 400, height: 240, duration: 3,
     svg: '<path id="leaf" d="M-16 0Q0-18 16 0Q0 18-16 0" fill="#709e42"/>',
     layers: { leaf: { name: 'Leaf', start: 0, end: 3 } },
     tracks: {
       leaf: {
         transform: follow('M30 30 C220 10 100 200 370 210', drift),
         opacity: keyframes([[0, 1], [2, 1], [3, 0]]),
       },
     },
   });
   ```

3. Keep the SVG self-contained. Put the **contents** of the SVG in `svg`. Each track names an element by ID and an attribute by its SVG name. Use a group to put the pivot at its local origin. Nest groups to combine transforms.
   Give every object and group a stable, unique SVG ID. Name it in `layers` or with `aria-label`. Keep definitions in `<defs>`. Give each `<use>` its own ID so that the viewer can select and hide each instance. A layer can have an inclusive `start` and `end` in seconds. The engine hides the object outside that interval.

4. A track returns the value at a time in seconds. Use no clock, random state or incremental motion. `keyframes` takes pairs of seconds and numbers in time order. It interpolates linearly and holds the ends. `follow(d, progress)` uses a fraction of path length from 0 to 1 and turns the positive x axis along the path. Pass `{ turn: false }` as its third argument to keep the drawing upright.
   The engine shows each attribute as a motion. It takes key times from `keyframes`, also through `follow`. For a custom function that combines motions, list the separate motions on its layer, for example `layers: { wheel: { name: 'Wheel', tracks: [{ id: 'spin', name: 'Spin', start: 1, end: 2, keys: [1, 1.5, 2] }] } }`. Give each custom track a stable `id` unique within its layer. These labels describe the function, not commands to move the object. Use the same times as the script. Omit keys that do not exist.

5. Check the first, middle and last frames. Seek back and compare the same frame. Check for clipping at the tightest turn and for jumps at keyframes. Use the actual work, not only the sample. Select a nested object, expand its row, scrub across a key, hide it with V, and try solo with S. F frames the selection and 0 fits the scene. In an app switch to Comment to mark a point.

## See the result

An app with this viewer starts it itself. Otherwise run `node ENGINE/server.mjs` in the project folder in the background. Use the address that it prints. Set `PORT=0` for a free port. Append `#leaf` or `#folder/leaf` to select the script. The page shows a saved change at the same time. Space plays or pauses. Drag to seek, use ← and → to step by 1/60 s and [ and ] to reach comments. A comment gives seconds and a point in SVG units. Seek there before you change the work.

The viewer uses `tools/project.mjs` to read the project. If a browser and Playwright are available, `CHROME=<browser> node ENGINE/../../checks/motion.mjs <project-folder>` checks playback of the first work in a temporary viewer and closes it.
