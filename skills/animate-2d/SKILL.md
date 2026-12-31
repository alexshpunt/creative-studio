---
name: animate-2d
description: Use to make or change a 2D animation, such as an SVG object on a curve, a moving illustration or a diagram with keyframes.
---

# 2D Animation

Build a scene with named layers, not a single flattened drawing. Use the shared player even for a short clip. Do not write a player in the work. For a missing capability, follow [extend-creative-studio](../extend-creative-studio/SKILL.md) without waiting for a separate request.

In Circus, use the installed `viewers/motion` as ENGINE. Otherwise use `../../viewers/motion` relative to the real path of this file. Use its absolute path. Read [the paper plane](../../viewers/motion/tests/project/animations/flight.js) for an example.

## Animation edits

- Before each edit, reread this skill. Apply each change to animation or scene organization rules to the source skill immediately. Follow [rule changes](../extend-creative-studio/SKILL.md#rule-changes).
- Give each agent in the scene its own named SVG group. Nest related parts in named groups. For example, put all lamps in a Lights group with a separate layer for each lamp.
- After the edit, open Layers. Hide each group and each child separately. Check that the other branches stay visible. Restore visibility.

## Rules of motion

- **Shape the speed as well as the path.** A curved path with linear progress still starts and stops abruptly. Ease into motion and out of it. Apply this to the camera, position, scale, rotation and changes of opacity. The leaf below uses one curve for the whole trip from rest to rest.
- **Carry motion through a key.** Mark where a movement starts, what it passes and where it settles. At a passing point, match the position, direction and speed on both sides. Join curves along a common tangent. Do not start a new ease from rest at each key. Let the next action begin while the previous one still has momentum.
- **Leave room for inertia.** After the main movement, let the object travel a short distance in the same direction. Bring both speed and deceleration smoothly to zero. Do not cut the motion at the target, add a bounce or fade the object out to hide a stop.
- **Anchor contact to the floor.** Keep a contact shadow in floor coordinates, outside the transforms that bend, tilt or stretch the subject. When a foot plants, hold its contact point still and bend the knee as the hips move. Check the contacts relative to the floor, not the screen, if the camera moves.
- **Watch at normal speed, then step through the joins and stops.** Compare the position or size on screen at equal time intervals. The gaps must change smoothly through a join and shrink to zero at a stop. A last big step followed by identical frames looks abrupt even if the final speed is zero. Start braking earlier or extend the settling time, then play it again.

## Depth in a 2D scene

- **Use one camera.** Set the horizon, the vanishing point for the direction of travel and the depth of each layer. Move the camera along one smooth path. Keep objects at the same depth in one transform. Draw nearer layers over farther ones and let openings reveal what is behind them.
- **Keep each object on its surface.** In SVG, put the surface, the objects on it and their contact shadows under one camera group (`<g>`). Animate each object inside that group. A separate zoom makes fixed objects slide, especially near the frame edges. During the camera move, map a fixed contact point near an edge back to surface coordinates. Its position must not change.
- **Project the layers instead of animating separate zooms.** For a straight move forward with a fixed lens, start the camera at `Z = 0`. For a layer parallel to the screen at depth `D`, multiply its initial size and its offsets from the vanishing point by `D / (D - Z(t))`. Near layers grow faster than distant ones. Make sure a foreground frame clears the view before the camera reaches it. Stop drawing it once clear, before the denominator reaches zero.
- **Move through an opening without a second start.** The room beyond a doorway must already grow as the camera approaches. Keep the same camera speed across the threshold. Check the frames just before and after the doorway leaves the view. Nothing behind it should freeze, jump or restart.
- **Time a cue by what the viewer sees.** If the subject should be halfway through its enlargement when the doorway clears, measure its height in that frame. It must be halfway between the initial and final heights, not halfway through the camera distance or the duration. Check the final slowdown in screen space too: perspective magnifies the last part of the move.

## Make the work

1. Use a project of kind `motion`. If there is none, make a folder in the working project with an `animations/` folder and this `package.json`. Do not replace the package of a different project.

   ```json
   { "private": true, "type": "module", "creativeStudio": { "kind": "motion", "files": "animations" } }
   ```

2. Write one file per work, such as `animations/leaf.js`. No install is needed. The viewer imports the engine by name.

   ```js
   import { animation, follow } from 'llm-motion';

   function ease(t) {
     const u = Math.max(0, Math.min(1, t));
     return u ** 3 * (10 - 15 * u + 6 * u ** 2);
   }
   const drift = time => ease(time / 3);

   export default animation({
     width: 400, height: 240, duration: 3,
     svg: '<path id="leaf" d="M-16 0Q0-18 16 0Q0 18-16 0" fill="#709e42"/>',
     layers: {
       leaf: { name: 'Leaf', tracks: [
         { id: 'drift', name: 'Drift', keys: [0, 3] },
         { id: 'fade', name: 'Fade', start: 2, end: 3, keys: [2, 3] },
       ] },
     },
     tracks: {
       leaf: {
         transform: follow('M30 30 C220 10 100 200 370 210', drift),
         opacity: time => 1 - ease(time - 2),
       },
     },
   });
   ```

3. Keep the SVG self-contained. Put the **contents** of the SVG in `svg`. Each track names an element by ID and an attribute by its SVG name. Use a group to put the pivot at its local origin. Nest groups to combine transforms.
   Give every object and group a stable, unique SVG ID. Name it in `layers` or with `aria-label`. Keep definitions in `<defs>`. Give each `<use>` its own ID so that the viewer can select and hide each instance. A layer can have an inclusive `start` and `end` in seconds. The engine hides the object outside that interval.

4. A track returns the value at a time in seconds. Use no clock, random state or incremental motion. `keyframes` takes pairs of seconds and numbers in time order. It interpolates linearly and holds the ends. Use it for raw values, not for the timing of a finished motion. `follow(d, progress)` uses a fraction of path length from 0 to 1 and turns the positive x axis along the path. Pass `{ turn: false }` as its third argument to keep the drawing upright.
   The engine shows each attribute as a motion. It takes key times from `keyframes`, also through `follow`. For a custom function that combines motions, list the separate motions on its layer, for example `layers: { wheel: { name: 'Wheel', tracks: [{ id: 'spin', name: 'Spin', start: 1, end: 2, keys: [1, 1.5, 2] }] } }`. Give each custom track a stable `id` unique within its layer. These labels describe the function, not commands to move the object. Use the same times as the script. Omit keys that do not exist.

5. Check the first, middle and last frames. Seek back and compare the same frame. Check for clipping at the tightest turn and for jumps at keyframes. Use the actual work, not only the sample. Select a nested object, expand its row, scrub across a key, hide it with V, and try solo with S. F frames the selection and 0 fits the scene. In an app switch to Comment to mark a point.

## See the result

An app with this viewer starts it itself. Otherwise run `node ENGINE/server.mjs` in the project folder in the background. Use the address that it prints. Set `PORT=0` for a free port. Append `#leaf` or `#folder/leaf` to select the script. The page shows a saved change at the same time. Space plays or pauses. Drag to seek, use ← and → to step by 1/60 s and [ and ] to reach comments. A comment gives seconds and a point in SVG units. Seek there before you change the work.

The viewer uses `tools/project.mjs` to read the project. If a browser and Playwright are available, `CHROME=<browser> node ENGINE/../../checks/motion.mjs <project-folder>` checks playback of the first work in a temporary viewer and closes it.
