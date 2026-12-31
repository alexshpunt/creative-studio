---
name: animate-character
description: Use when you make or change an animation of a character, a scene with characters, or its video or FBX.
---

# Character animation as scripts

If the work needs a capability that the studio lacks, follow [extend-creative-studio](../extend-creative-studio/SKILL.md) without waiting for a separate request.

How to animate a character for Creative Studio. Every animation is a script. The user watches the character and says what is wrong, you edit the script, and the viewer picks up the change.

**Make also a small or simple animation this way**, and not with a program of your own, such as a Python script. The user can open, comment and change only a work of Creative Studio.

In Circus, use the installed `viewers/anim` as ENGINE. Otherwise use `../../viewers/anim` relative to the real path of this file. Write it as a full path. **Run every command in the folder of the project**, such as `node ENGINE/tools/check.mjs NAME`. The project needs no install: a work imports the engine by its name.

## Animation edits

- Before each edit, reread this skill. Apply each change to animation or scene organization rules to the source skill immediately. Follow [rule changes](../extend-creative-studio/SKILL.md#rule-changes).
- Give each agent in the scene its own actor layer. Nest related props in named groups. For example, put each lamp in a separate prop layer under Lights.
- After the edit, open Layers. Hide each group and each child separately. Check that the other branches stay visible. Restore visibility.

## The project

A project is a folder with works of one kind. If there is none for this work, make one: a folder with `animations/` and a `package.json` that has this field:

```json
{ "private": true, "type": "module", "creativeStudio": { "kind": "anim", "files": "animations" } }
```

The user looks at the works in the viewer, a page in the browser. It shows a changed file at once. Run `node ENGINE/server.mjs` in the background in the folder of the project, and give the user the address that it prints. If the port is taken, set `PORT`. An app that shows the viewer itself starts it itself, and a comment of the user there comes to you as a message with a picture and the place that it means.

The tools need a browser for pictures. In WSL some of them use Edge or Chrome of Windows, because a browser of Linux gets no graphics card there. Elsewhere run `npx playwright-core install chromium` once in ENGINE, or name a browser in `CHROME`. The pictures and other results go to `.local/` of the project. Keep this folder out of Git.

## Principles

- **An animation is a script.** One file in `animations/`, in any folder, is one clip or one scene: transforms over time, written as code. No binary formats, no editor data, no hidden state.
- **The character is a plain biped** made of cubes: pelvis, three spine bones, neck, head, clavicles, arms, hands, legs, feet and toes. No fingers. Left is blue, right is orange.
- **A new work has layers.** Give each object a name and each motion a track, see [Layers and tracks](#layers-and-tracks). The user finds, hides and comments on the parts by them.

## Work on an animation

1. Edit the clip. The viewer keeps the time and the camera. A broken script shows its error there.
2. **Look at the result before you report it**: `node ENGINE/tools/sheet.mjs NAME --views side,front --frames 8` writes `.local/NAME.png`, a contact sheet to open with the read tool. It also prints the checks of `node ENGINE/tools/check.mjs NAME`: collisions, limbs that miss their targets, feet that slide, jolts, and how the script meets each flight. Views: `side`, `front`, `back`, `quarter`, `top`. Use `--from`, `--to` and `--size` to zoom in on a moment.
3. Work until `check` prints `PASSED`. The only exception is what the user calls style: `style: [{ check: /shin[LR] stops at once/, why: 'the words of the user', from, to }]` in the clip. Never add an entry on your own.

A comment of the user names the body part, the time and the camera.

**A motion that exists in real life starts with references, not with a guess.** Find a side view in video and a study with joint angles and times. Name the key positions of the motion with their angles and times, set the keys from them, and compare the clip with them: `node ENGINE/tools/leg.mjs CLIP` prints the real angles of a leg, `node ENGINE/tools/land.mjs CLIP` where the foot lands. The style of the user wins over the reference.

A contact sheet shows poses, not motion. Judge timing by the numbers in the script and by the eye of the user.

## Where a clip lives

- A clip is known by its name, which is unique over all folders. Tools take the name. `node ENGINE/tools/clips.mjs` prints all paths. The user can move files too, so look there before you open one.
- Move or rename with `node ENGINE/tools/clips.mjs move basics/jump.js scenes/jump.js` (folders too), never with `mv`: it corrects the imports in all files that import the clip.
- Helpers come from the library by its name, from any folder: `import { poses, springs } from 'llm-anim'`. `ENGINE/core/index.js` lists all of it. Other clips, takes and simulations are imported by a relative path.

## Clip format

```js
export default {
  duration: 1,    // seconds
  loop: true,
  speed: 1.25,    // optional, m/s: the clip stays in place and the ground moves under it
  pose(t) {       // t is 0..duration; returns only the channels that differ from rest
    return { hips: { y: -0.03 }, armL: { swing: 20, bend: 15 }, footL: { z: 0.3, pitch: -20 } };
  },
};
```

Units are metres and degrees. Y is up, the character faces +Z and its left is +X. Missing channels are 0. Limb channels are anatomical: the same number means the same motion on both sides.

| Part | Channels |
| --- | --- |
| `hips` | `x y z` offset from standing; `pitch` forward, `yaw` to the left, `roll` lean to the right (left hip up) |
| `spine1` `spine2` `spine3` `neck` `head` | `pitch` `yaw` `roll` as above, relative to the parent |
| `clavicleL/R` | `lift` up, `forward` |
| `armL/R` | `swing` forward, `out` to the side, `twist` inwards, `bend` elbow. With `ik: 1` the wrist goes to the world position `x y z`, and `elbow` opens the elbow outwards |
| `handL/R` | `flex` towards the palm, `tilt` thumb side up, `twist` inwards |
| `footL/R` | The foot is placed in the world by IK: `x y z` offset of the sole from standing, `out` to its side, `turn` toes out, `pitch` heel up (rolls over the ball) or, when negative, toes up (rolls over the heel), `roll`, `toe` bend (automatic near the ground), `knee` outwards |
| `legL/R` | Used when `foot.ik` is 0, for flips and other moves without ground contact: `swing` `out` `twist` `bend`, and `ankleYaw` `ankleRoll` of the foot against the shin. `ik` from 0 to 1 blends the two |

Helpers in `ENGINE/core/motion.js`: `poses` (pose to pose, with `lag` for overlap), `moves` (the same for `move`), `keys` (one channel), `mirror`, `add` and `wave`. A clip can also use plain math. Small examples are in `ENGINE/tests/project/animations/`.

## Scenes

Some animations only make sense in a place or with a partner. Such a file is a scene: it replaces `pose` with `actors` and adds `props`, which are boxes.

```js
export default {
  duration: 4,
  loop: true,
  camera: { from: [3.9, 3.1, 6.2], to: [0, 1.85, 0] },  // optional start view; the scene then keeps its own camera
  props: {
    wall: { size: [3, 2, 0.4], at: [0, 0, 0] },          // width, height, depth
    crate: { size: [0.4, 0.4, 0.4], at: [1, 2, 0], yaw: 20, color: 0xa87f4f, move: (t) => ({ x: -0.1 * t }) },
  },
  actors: {
    hero: { at: [0, 2, 0], pose: (t) => idle.pose(t) },
    guest: { at: [2, 0, 1], yaw: -90, color: 0x9fb58f, move: (t) => ({ x: -1.25 * t }), pose: (t) => walk.pose(t) },
  },
};
```

- `at` is the point on the ground under an actor and the centre of the bottom face of a box. A box with `at` y = 0 stands on the floor.
- `yaw`, `pitch` and `roll` turn an actor or a box around that point. `move(t)` returns offsets on top of the placement: `x y z pitch yaw roll`.
- Pose channels, hand and foot targets included, are relative to the actor. A pose stays the same wherever the actor stands.
- A scene can import other clips and layer over them with `add`.
- An actor who crosses the scene uses `move`. `speed` is only for cycles on the empty floor: it scrolls the floor, not the props.
- The contact sheet frames the whole scene. Add `--focus hero` to frame one actor. The checks also report a foot that stands on nothing.

### Layers and tracks

The viewer lists the groups, actors, limbs, bones and props of a clip, with the time of each motion. Write a new work so that this list tells what happens. `ENGINE/tests/project/animations/meeting.js` is a full example.

```js
import { moves, poses } from 'llm-anim';

const DOWN = { out: 10, bend: 12 }, UP = { out: 100, bend: 80 };
const wave = poses([[0.3, { armR: DOWN }], [0.8, { armR: UP }], [1.5, { armR: DOWN }]], { name: 'Wave' });

export default {
  duration: 4,
  groups: { set: { name: 'Set' }, crates: { name: 'Crates', group: 'set' } },   // an outer group comes first
  actors: { host: { name: 'Host', pose: (t) => ({ hips: { y: -0.02 }, ...wave(t) }), tracks: [...wave.tracks] } },
  props: {
    left: { name: 'Left crate', group: 'crates', size: [0.4, 0.4, 0.4], at: [-1, 0, -1], move: moves([[0.5, { x: 0 }], [1.5, { x: 0.4 }]], { name: 'Slide' }) },
    lamp: { name: 'Lamp', group: 'set', size: [0.1, 1.4, 0.1], at: [1, 0, -1], from: 1, to: 3 },   // there only from second 1 to 3
  },
};
```

- The keys in `actors`, `props` and `groups` are the IDs of the layers. Do not change them when you edit the work: the viewer keeps the selection and the hidden layers by them. Change `name` instead. Two instances of one thing are two entries, each with its own key and name.
- `from` and `to` of an actor or a prop say when it is there. Outside of this time it is not in the picture and touches nothing.
- `poses` and `moves` know their keys. When such a function is itself the `pose` or the `move`, its tracks appear without more work. A function around it hides them: pass them on in `tracks`, as above. Without `name`, a track has the name of its part and channel.
- For `keys` and plain math, write the track yourself: `tracks: [{ id: 'swing', name: 'Swing', part: 'armL', keys: swing.times }]`, or with `from` and `to` when there are no keys. Give each custom track a stable `id` unique within its layer. `part` is a part of the pose, and without it the track belongs to the whole actor. Take the times from the script. If a motion has no times of its own, give it no track.
- Flights, rolls, contacts and forces get their tracks from their own windows.
- In the viewer, a click on a thing or on its row selects it. `V` hides it, `S` shows only it, `F` frames it, `0` shows the whole scene, `+` and `-` zoom. This does not change the script, but a video of the Record button does not show what is hidden.

## Cameras and video

- Three cameras, keys 1 to 3: `side` stands still, `default` is the orbit camera of the user, `follow` runs low behind the actor like in a parkour video. The outline in the viewer is the 16:9 frame of the video.
- A scene tunes them in `cameras: { side: { from, to, fov }, follow: { actor, offset: (t) => [left, above the floor, ahead] } }`. Without it they find their place from the bounds of the clip.
- `follow` has lenses: `fisheye` (the default), 18, 24, 35 and 50 mm. The operator comes closer with a short lens and goes further away with a long one, so the actor keeps about the same size and the space around him changes. The fisheye is a real one: it draws the scene in all directions and bends it, it is not a flat picture with a distortion.
- The Record button writes `videos/CLIP-CAMERA.mp4`, for `follow` also with the lens in the name (1920×1080, 60 fps, not in Git) frame by frame, at the playback speed: 0.25× gives a smooth slow motion. `node ENGINE/tools/record.mjs CLIP --camera follow --lens '24 mm' --from 6 --to 7` does the same, but slowly without a graphics card. With `--size 480x270 --fps 4` it is a quick look at a camera.

## Export to FBX

- `node ENGINE/tools/export.mjs CLIP` writes `exports/CLIP.fbx` (not in Git), a scene with more actors gives `CLIP.ACTOR.fbx`. It has one skinned mesh, the skeleton with the bone names of Mixamo in a T-pose, and one take: the script with all its layers, a key on every frame (`--fps`, 60 by default). Centimetres, Y up, face to +Z. The hips carry the way through the scene; a cycle with `speed` stays in place. Props are not in the file.
- The tool reads the file back and prints the largest distance to the script. On the keys it must stay near 0. Between the keys it shows how fast the script turns or jumps there, not a mistake of the file.

## Environments

- An environment is a place around a clip: `environments/NAME.js` in the project. **It stays apart from the animation**: a clip only names it (`environment: 'NAME'`), and the poses, the contacts, the checks and the contact sheets never see it. The Environment button (key E) shows it.
- A file exports `solids` (boxes that no camera goes through), `covers` (the props of the clip that it shows in its own way), `look` (fog, light) and by default a function that builds the group and the sky.
- The fisheye draws everything six times for each frame: put pieces of one material into one mesh.
- `node ENGINE/tools/record.mjs CLIP --environment` records with it.

A render of a clip with its environment can be the reference for an AI video model. `node --env-file=.env ENGINE/tools/generate.mjs videos/NAME.mp4 --prompt FILE.txt --image FILE.jpg` makes a take through Runway with the key `RUNWAYML_API_SECRET`. **A take costs money**: make one, show it to the user, and wait for an answer before the next one.

## Physics, contacts and collisions

The script always comes first. Three layers can correct it, and each works only where the script asks for it, so one clip can mix stylised and physical motion. All three are fields of an actor (or of a plain clip).

```js
physics: [
  { from: 2.5, to: 3.6, twist: (t) => 0 },     // flight
  { kind: 'roll', from: 10.4, to: 11.3 },      // roll over the ground
],
contacts: [
  { limb: 'handL', on: 'shinL', at: [0.06, -0.13, 0.09], from: 2.7, to: 3.2, ease: 0.15 },
  { limb: 'footR', from: 5, to: 6 },           // no `at`: stays where it is at `from`
],
collide: true,                                 // the default; false, a window or a list of windows
```

- Every entry has a window `from`, `to` and a `weight` (a number or a function of time): 0 is the pure script, 1 is the pure layer. `ease` (one number or `[in, out]`, in seconds) fades contacts and collisions at the edges.
- **Flight**: `move` at `from` and `to` gives the start, the landing and the total turn (the change of `pitch`; -360 is one back somersault). In between the centre of mass follows a parabola and the angular momentum is constant, so a tuck turns faster than a layout. `twist` is in degrees around the long axis; `tilt` limits how far it tilts the body. `pace` (a function of time, 0 to 1) holds the turn back for style: the body goes up first and turns once it tucks.
- **Roll**: `move` gives `pitch` over time. The body rests on its lowest point and travels as far as it rolls. A dive roll begins above the floor, on the hands: `ease: [0.2, 0.08]` is the time in which the arms lower the body, `carry: [x, z]` is the speed of the flight in m/s. The rest of the way to the scripted end is a slide where the body would stall; the check reports it, and how evenly the pelvis moves out of the roll. End the roll while the seat is still on the floor and let the script carry the pelvis up: turned to the end on the hull, the foot throws the body up like a pole.
- **Seams**: where a flight begins, and where a roll ends, the body goes on at its old speed and settles into the new motion over 0.15 s. `seam` in the entry sets that time, 0 turns it off. The check lists the parts that still jump: over 8° or 2 cm in a frame, at an impact (a landing, the start of a roll) over 25° for joints only.
- **Contacts**: `limb` is `handL/R` (the wrist) or `footL/R` (the sole). `on` is a prop, a bone of the own body, or `actor.bone`; without it `at` is in the world. Feet take `yaw pitch lift knee`, hands take `fingers palm` (directions) and `elbow`. A foot with `aim: true` is not placed: the leg and the toes point at `at`, by default the point under the ball of the foot at `from`. Use it after a push-off.
- **Collisions** (`ENGINE/core/collide.js`): the body is solid. Every part is a box and is tested against the props, the floor, the other actors and the own body. The script leads, and the body follows it as far as it can: a limb stops at a surface, slides along it and goes back to the script when it is free (0.06 s).
  - Between two frames the way is cut into steps of 1 cm (continuous collision detection), and a part remembers from which side it came. A kick through a board of 2 mm within one frame stops at the board.
  - A trunk part in a prop or in another actor moves the whole actor. A limb moves its hand or foot, or swings its elbow or knee. In the own body an arm gives way to a leg, a foot on the floor and a limb in a contact stay, and 1 cm of overlap is allowed.
  - It is solved once for the whole clip and softened in time, then every moment is only looked up. It corrects positions. There are no forces: a prop does not move when he hits it, and the body does not lose its balance.
  - Neighbours at a joint are not tested, and neither are the thighs and the upper arms against the trunk.
  - It repairs small mistakes. When it has to move a limb by more than about 5 cm, correct the script: a limb that is held back far from its path does not look like a decision of the body.
- The user switches a layer off for everything at the top right of the viewer. The dot is lit while the layer works. Parts inside a prop, the floor, another actor or the own body are red.

More helpers: `blend`, `ramp`, `stance` and `footsteps` (steps in the world for a turn on the spot).

## Helpers for the agent

Plain functions that take over work which is hard to do in numbers. They have no controls in the viewer. The head of each file explains its arguments.

| Need | Helper |
| --- | --- |
| See the motion and not only poses | `trails: ['handR', 'com']` in an actor or a clip, or `node ENGINE/tools/sheet.mjs CLIP --trail handR,com`, which also prints the length, the top speed and the hardest jolt. A dot every 1/30 s, blue is slow, red is the fastest |
| A hand reaches a point, the body follows | `solve(pose, { handR: [x, y, z], look })` for one pose, `follow(script, (t) => goals, { duration })` for a goal that moves (`ENGINE/core/solve.js`). The feet stay and the weight stays over them |
| Arms, hands and head that lag and settle | `springs(script, { armL: {}, head: { rate: 0.7 } }, { duration, loop })` (`ENGINE/core/springs.js`) |
| Feet of a take that slide | `plant(actor, { duration })`, and `stands(actor, …)` for the list of the supports (`ENGINE/core/plant.js`) |
| The same jump onto another place | `warp(script, { from, off, land, to, at: [x, y, z] })` (`ENGINE/core/warp.js`) |
| Something pushes him, and the physics answers | `forces: [{ on: 'spine3', push: [500, 0, 0], from: 1, to: 1.2 }]` in `simulations/NAME.js` (`ENGINE/core/forces.js`), then `ENGINE/tools/weigh.mjs NAME` or `ENGINE/tools/simulate.mjs NAME` |
| Is the script possible for a real body? | `node ENGINE/tools/weigh.mjs CLIP`, see [The network](#the-network): it does the script with a real mass. It prints the places where it cannot follow and writes `takes/physical-CLIP.js` |

- `solve` knows the limits of the joints but no collisions. It misses by 2 to 4 cm at the edge of the reach. For a goal out of reach it stretches as far as he can stand.
- `springs` replaces the hands that are placed by `ik`. Give it a `weight` of 0 while a hand holds something.
- `warp` does not change the height of the jump over the start. It is made for changes of about a metre to the front and 40 cm up or down; for more, change the script too.
- `weigh` is a second opinion, not a verdict. The network learned from people who move in a natural way, and it falls in a wide, stylised one. Never change an approved clip because of it.

### Forces

A force is data like a contact: a bone, a point on it (`at`), newtons (`push`, in the world or `in: 'body'`), a window. The same list works in two ways:

- **He wants to stand**: `node ENGINE/tools/weigh.mjs NAME` with `{ clip, to, runs: { side: { forces, give: true }, … } }`. The network does the clip while the forces push him, steps away and stands again. With `give` the script goes after him; without it he fights for his place and falls sooner. Every run is a take `NAME-RUN`, so a sweep is one file.
- **Nobody holds him**: `node ENGINE/tools/simulate.mjs NAME`, a ragdoll with muscles that `muscle(t, feel, bone)` can switch off part by part. Do not make the body of the network limp: its spine bends far more than a human one.

What comes out is a take, so it mixes with everything else:

- **By part**: `{ ...physical(t), armR: script(t).armR, head: … }`. The force moves the pelvis and the legs, the script the arms and the head.
- **By time**: `sequence`, or a simulation that starts in the middle of a clip (`from`).
- **As keys**: `node ENGINE/tools/script.mjs TAKE NAME` makes a script of the take, then edit it by hand.

Sizes: the speed that he gets is newtons · seconds · 0.64 / 75 kg, the tool prints it. Newtons are for our 75 kg on both ways: the body of the network weighs 42 kg, and `ENGINE/core/tracker.js` scales them. Out of a quiet stand he holds about 45 N·s against the chest on the spot and falls at 70. Forces are hard to aim: they are good for a shove, a hit, an explosion or a stumble, not for a pose at a given time. The actor field `forces` draws the red arrows; it moves nothing by itself.

**A whole move out of poses and forces**: a simulation that exports `make(numbers)`. `node ENGINE/tools/tune.mjs NAME --set '{"up":900}'` prints its flight in a second, and its `run` lets a script search the numbers: first the flight up to the touch, then the landing. The poses are quick to guess, the numbers are not. Search again after every change of a pose.

**Constraints** (`ENGINE/core/constraints.js`, the constraint events of Endorphin) say what a part may not do for a while. A simulation takes them next to `forces`:

```js
constraints: [
  { on: ['hips', 'spine3'], turn: [0, 1, 1], move: [1, 0, 0], from: 0, to: 4 },            // a plane: he turns only around x, no drift to the side
  { on: 'hips', turn: [0.13, 0, 0], damp: 8, offset: false, path: (t) => ({ pitch: -200 * t }), from: 0.7, to: 1.6 }, // a soft hand leads the turn
  { on: 'handL', join: 'shinL', there: [0, -0.15, 0.08], move: 0.05, offset: false, from: 1, to: 1.3 },  // the hand holds the shin
  { name: 'landing', on: ['toeL', 'toeR'], move: [1, 0, 1], when: 'touch', from: 1.2 },    // where the toes touch, they stay
]
```

- Strengths go axis by axis in the world: 0 is free, 1 is hard, 0.03 to 0.3 guides. A part is held where it was at `from`, or on a `path`, or by another bone (`parent` one way, `join` both ways).
- **Constrain first, then push.** Lock the plane, then lead the turn softly, then look for forces. A move that is led like this still works with forces 30 % weaker or stronger, where the same move without constraints can fail at 2 %.
- A soft constraint on one part swings, because the whole body hangs on it: give it `damp` 3 to 8. A strong `join` on a light part (0.3 on a hand) throws the limb: stay under 0.1.
- Let the poses after a contact start at `feel.held('landing')`, not at a time: then a jump that takes longer still lands.
- A leading hand is not physics: a body cannot turn itself in the air like this. It is a helper for a look, like the wires of a stunt.
- The actor field `constraints` draws them in blue: a ring for a plane, a thick one for a led turn, a plate for a held part, a rope between two parts.

## Physics and the network

The script is the default. Use the physics or the network only when a moment needs a real body, such as a fall or a rescue. At the seam the next driver gets the pose and all speeds, so nothing jumps. Choose the seam in the air, before the impact. Everything runs before the viewer and ends as one normal clip with keys.

### The physics

It runs on the CPU in a few seconds and gives the same result every time.

1. `simulations/NAME.js` exports the simulation: `scene` (a clip), `record` (the time from which the recording runs), `from` (the physics takes over with the pose and all speeds of the script), `to`, `pose(t, feel)` (what the muscles want) and `muscle(t, feel, bone)` (how strong they are, 0 to 1). `feel` has `touch` (seconds since the first contact, -1 before it), `speed`, `front` and `up` of the chest, `where(bone)` and `local(bone, direction)`. It also exports `stage(pose)`, which puts the recording back into its scene.
2. `node ENGINE/tools/simulate.mjs NAME` writes `takes/NAME.js` and prints how he comes down, which part hits the floor when, and where he ends.
3. `node ENGINE/tools/script.mjs NAME NAME --fk --detail 2 --force` turns the recording into `animations/NAME.js` with keys to edit. **It writes over all edits.** After the first edit by hand, change the keys, not the simulation, or write to a new name.

- The body is in `ENGINE/core/body.js`: 75 kg, the boxes of the rig, hinges with human limits, and the strongest pull of each muscle in N·m. Each hinge is a channel of the rig, so a recording needs no conversion.
- Set the fall by what he does, not by pushing him: when he opens, which leg reaches, how long. A few hundredths of a second change the whole fall, so try a dozen variants, compare the printed contacts, and look only at the best ones.
- Full strength after the impact makes a plank that keeps its pose. The legs hold for 0.1 s, then drop to a fifth. The arms stay strong for 0.6 s and reach for the place where the chest is about to land. The trunk softens in between.
- After the fall he is not a corpse: a third of the strength, slow poses, breathing.
- The checks report the impact itself as snaps (toes and shins that turn by 30 to 50 degrees in a frame). Look at the times: a snap away from the impact is a mistake.

### The network

The motion tracker of NVIDIA from [ProtoMotions](https://github.com/NVlabs/ProtoMotions) moves a body so that it follows a goal. With `save` in a simulation it takes over from the physics, and `weigh.mjs` uses it too. It is not a part of ENGINE: it has a licence of its own. The project needs `body.xml`, `tracker.json` and `tracker.onnx` of the model `anatomic_soma_bones_fsq` in `models/anatomic-soma/`, and `npm install onnxruntime-node` must run once in ENGINE.

- `from`: when it takes over. `pose(t)`: a landing in our channels that would work if all went well. `meet: [a, b]`: the time in which its goal goes from the fall over to that landing. `ahead`, `side`, `yaw`: where the landing stands, from the place of the first touch. For a body that lies on the floor use `place: 'body'` instead: the goal starts where he lies.
- The network only repeats a motion that it is shown, so the goal must be near: in place, in time and in the direction of the chest.
- It rarely works by itself: sweep the time of the seam, the fall and the place of the goal together, and look at the runs that stand at the end.

## Mix scripts

A script can use other scripts instead of repeating their motion. Two helpers in `ENGINE/core/motion.js`:

```js
// One after another with a crossfade: [time, script, fade?, start?]. A script is a clip, a function of time or a pose.
const pose = sequence([[0, idle], [2, (t) => wind(t), 0.3], [3, sprint, 0.4]]);

// One gait out of cycles, by speed. All clips run on one phase: left foot down at 0, right foot down at 0.5.
const away = gait({ clips: [walk, run, sprint], from: 1, to: 5, phase: 0, speed: keys([[1, 0.5], [3, 6.8]]) });
// pose: away.pose(t); move: { z: away.way(t) }
```

- Use `gait` between cycles and `sequence` for everything else. A plain crossfade of two cycles mixes a leg in front with a leg behind.
- To enter a gait from a stand, choose `phase` so that its left foot is where the left foot already stands, give that foot to the gait at once, and crossfade the rest while the right foot is in the air.
- A new cycle that should mix needs `speed`, `duration`, the same phase of the landings, and an explicit `toe` (the helper `toes`).

## Takes from models

A take is a motion that a model made from text, key poses, a video or a photo. Takes are a good base for natural everyday motion and a poor one for acrobatics. `ENGINE/tools/models/` has the Python side for [Kimodo](https://github.com/nv-tlabs/kimodo) and GEM-X, which runs on a machine with an NVIDIA card.

- `node ENGINE/tools/take.mjs INPUT.json NAME` turns the joints of the SOMA skeleton into channels in `takes/NAME.js`. Never edit a take by hand: correct it in a clip over it, or make it again.
- `take(data, { from })` gives a script like any other, for `sequence`, `add` and the layers. `row([a, b], { gap, along })` puts takes side by side as actors.
- `node ENGINE/tools/keys.mjs CLIP OUT.json --prompt TEXT --at 0,0.8,1.1` takes poses out of a clip for Kimodo. With `--length SECONDS` they are the start of a new motion.
- A video gives good poses and a wrong height. Find the take-off and the landing in its frames and use `--flight`.
- `node ENGINE/tools/script.mjs TAKE NAME [--from S] [--to S] [--detail 1]` writes `animations/NAME.js`: every part of the body on its own few keys, the feet as steps with IK that stand on one place. From here on it is a normal script and has to pass the checks. `--force` writes the file again and loses every edit.
- To make a stop longer, move all keys after a moment when both feet stand by the same time, in every part. To change a gesture, replace the keys of one arm and hand.
- A flight is not found by itself: for a jump, add a `physics` flight after the conversion.

## Rules of motion

Read them before you make or change an animation, and check the result against them. They describe an agile, athletic character. When the user explains why something is wrong, write the rule in the same turn into the `AGENTS.md` of the project, not only the fix in the work: in general terms, with the reason and with numbers that worked. A rule of the project wins over a rule here. When a rule can be measured, write a small check for it.

- **Every contact with a surface has an effect.** A push starts a motion, a landing or a catch absorbs one. A body never leaves, meets or slides along a surface as if it were not there.
- **A push is the origin of the motion after it.** The path of the body starts at the point of contact: at take-off the body already leans from that point along the direction of the flight.
- **The limb that pushed follows that point for a while.** It cannot be somewhere else at once: the legs stay long, the toes point back at the take-off (`aim` in the contacts), and the trunk goes first.
- **Muscles start the next phase.** In a tucked somersault the swing of the arms starts a slow turn, then the abs curl the trunk and pull the knees to the chest, and only then comes the fast turn. Muscles need time: the pull into the tuck takes about a third of a second, starts and ends softly, and no joint passes 12 degrees in a frame. The knees bend first, then the thighs come up and the back curls, and the hands reach the shins last.
- **Motions flow into each other.** The body knows what comes next, so the end of one motion is already the start of the next one. Never come out to a neutral straight pose and start the next motion from there: it reads as two separate moves with a sudden jerk between them. Overlap them by about 0.1 s.
- **The end of a gesture can be the wind-up of the next move.** When a gesture already brings the arms up, the jump starts from there. A front somersault needs no backswing: a squat with the arms up in front of the head, the elbows bent and the trunk 20 to 25 degrees forward is all the wind-up there is. From there he does not stand up first: the turn starts in the push itself, F = -F. The legs strike the floor and stretch in about 0.13 s, the floor throws the hips up, and in the same moment the chest and the arms go forward and down, so that the trunk leaves the floor already bent 40 to 60 degrees forward and turning. An upright trunk with the arms overhead at the take-off is a second wind-up and kills the turn. Dropping the arms first only to raise them again costs time and reads as doubt.
- **A turn on the spot runs through the body.** The eyes lead by about 0.15 s, the chest follows, then the hips and the feet, while the arms trail behind. The weight goes from foot to foot, 4 to 5 cm to each side, always onto the foot that stands. At the end the chest goes a little too far and comes back.
- **In a series, the squat of a landing is the squat of the next jump.** The body does not stand up in between: it brakes, and at the bottom the trunk opens and the legs push at once. A deep landing from a height takes about 0.6 s from the touch to the next take-off, a bounce between two jumps on the floor about 0.4 s with a sink of 35 cm. The arms are already on the way up while the knees still give way.
- **To change direction, twist in the air instead of turning on the floor.** From a landing with the back to the way of travel, the body jumps into a back somersault with a half twist, lands with the face forward and bounces into a front somersault. The chest winds up the other way in the squat and goes into the twist with the push. The half twist takes the first 0.3 s, while the legs are still long, and the pull into the tuck begins before it ends. In the clip: `turn` on the flight, because the yaw changes by 180 degrees.
- **A dive roll is a slide along a tangent, not a catch.** He never lands on the feet and never stands on the hands: a hand fixed to the floor stops the body and turns the dive into a handstand. The arms are a boat: with the round back they make one arch, a hook, and the head hides inside it. They open out of the tuck early and reach over the head, about 150 degrees up, the elbows bent by only 45, the hands next to each other. The fingertips meet the floor before anything else, about 0.08 s before the shoulders are down, while the head is still 45 cm above it. Then the palms come down with the fingers inwards and forward, the elbows give way outwards, and the body rolls over along the arch. Elbows that are already folded and spread at the touch look like a flop on the face. A straight line from the hands to the feet needs a high jump: out of a somersault there is no height for it, the arch stays round. The chin is on the chest before the touch, the fall fades over 0.25 s, and the speed along the floor goes on without a stop. The upper back takes the weight, then the back, the legs fold last, and the roll brings him to his feet and on up.
- **A roll that ends in a run goes straight into the split.** He never stands on both feet: a body that comes up first and then starts to run looks unsure. The legs split while he still rolls. One foot is flat on the floor before the roll ends and carries him alone, the other knee stays in front of the chest and never goes back. The momentum of the roll carries him into the run: from the back to the second step the pelvis goes along one smooth path. Forward it keeps the 3 m/s of the roll while the foot takes the weight and then only gets faster: 3.5 m/s in the first push, 4.4 at the second contact, 6.8 after 1.3 s. A stall on the back (1.5 m/s) and a leap after it (7 m/s) cover the same way in the same time, but look like a tear. The hips rise without a dip, from 12 to 85 cm in 0.42 s, at most 2.3 m/s, over the whole first push: the foot on the floor does not throw the body up. One arm is thrown back with the first push. The trunk leans 30 degrees more than in the steady run and comes up over the first 1.3 s. The first steps are the sprint with a longer contact, not a walk or an easy run.
- **A sprint is wide, he throws himself forward.** The eye keeps one pose, the push-off: the thigh in front almost level, the leg behind long, one hand at the chin, the other upper arm high behind and out to the side, all at their ends in the same moment. The upper arms swing about 55 degrees each way on a diagonal, and the elbow works in every swing: folded by 90 degrees on the way forward and by 120 in front, then it opens and the arm is thrown down and back almost straight, bent by 35, and it folds again behind for the next one. An elbow that keeps its angle makes a stiff lever. The chest turns against the hips. The contact takes 0.1 s, the flight 0.18 s, at 6.8 m/s with a step every 0.28 s. When a foot lands, the other knee is already beside it with the heel up at the seat.
- **In a run the head and the trunk stay on one line.** The legs and the arms do the work, the trunk only turns around its own axis. A head that travels 4 cm to each side and tilts by 5 degrees looks like a connecting rod, not like a runner. The usual source is hidden: the trunk leans forward, and the turn of the pelvis swings that lean to the side. A roll of the pelvis in the phase of its turn (4 degrees for a turn of 13) cancels it. The deeper he leans, the more roll it takes, the turn times the sine of the lean: 10 degrees in the first steps after a roll. Keep the head within 0.5 cm and 1 degree to each side, and look at the run from the front, because from the side the sway is not visible.
- **In a sprint the foot lands under the head.** At the touch the foot and the head are on one vertical line, and the trunk leans forward from the foot. A foot that lands in front of the head brakes him, and the run looks like sitting. The way down counts as well: a foot that glides low over the floor in front reads as a landing in front. The shin opens in front while the foot is still 20 to 30 cm high and about 30 cm ahead of the head, the knee bent by 30 to 40 degrees. Then the whole leg claws back and down, so that at the touch the foot already moves back as fast as the floor. `node ENGINE/tools/land.mjs NAME` prints both numbers.
- **In a stride one leg is stretched and the other one is gathered.** He pushes with every muscle: the leg behind goes on to a long line from the hip to the toes, the thigh 30 degrees behind the vertical, the knee bent by only 15 to 20 degrees, the ankle pointed by 50 degrees. The knee is still bent by 25 to 30 degrees when the foot leaves and reaches that line in the air: a knee that is straight at the push-off stops with a jerk. It keeps the line for about 0.04 s, and only then the knee folds. A knee that folds at the push-off looks as if he only lifted the foot. The leg in front does the opposite: the thigh comes up to just below level, 85 degrees from the vertical and never 90, the knee stays folded by about 115 degrees, the foot hangs loose from the shin with the toes about 25 degrees down. It levels out only while the shin opens, and is flat at the touch. Toes that are pulled up in front look stiff. To straighten the leg in time, let the hips rise during the push, and keep the toes flat on the floor (`toe` equal to `pitch`): toes that poke into the floor push the whole leg back into a bend.
- **The free leg swings in angles, not along a path of the foot.** Keys for the position of the foot make the knee an accident, and the run looks clumsy. Give the thigh and the knee their keys, and compute the foot from them. The knee folds first, then the thigh comes through, then the shin opens.
- **Make a cycle as a clip of its own, then use it in the trick.** Steps written by hand into a long clip cannot be judged or tuned.
- **Open a somersault late when it ends in a roll.** A body that opens while it is upright stops turning and comes down on its head. He stays in the tuck past the upright until the trunk points forward and down, opens only halfway, and has the shoulder blades under him at the touch: about 1.45 turns, the chest already past the vertical and the head behind it.
- **The parts of the body are never in sync.** Each part has its own speed and mass: arms are light and fast, the trunk and the legs are slow. When the arms reach the end of the backswing, the body still sinks deeper, like a spring. When the arms already swing up, the legs only begin to push. Give the parts their own keys, a few hundredths of a second apart, and let left and right differ a little.
- **No pose freezes the body.** A motion runs on past its key and settles or turns around: there is always a little play. Two equal keys in a row are a dead stop. Change the second value a little, in the direction of the motion or already back.
- **Motion is viscous: a joint never pops and never locks.** Every frame carries a part of the motion, and the speed of a joint grows and fades over several frames. A leg pushes off while the knee is still bent by 50 to 60 degrees, goes on stretching in the air, ever slower, and stays bent by about 10 degrees: straight to the eye, but not locked. The hips can move smoothly while the knee pops, because near a straight leg a small shift of the hips is a large turn of the knee. The check lists such joints under "Joints that snap".
- **A body in the air turns around its centre of mass, and the pose moves that point.** It is never a fixed bone such as the hips. In a straight body it is about 3 cm above the pelvis, in a tuck about 20 cm above and 12 cm in front of it, between the belly and the thighs. The flight finds it from the pose in every frame: do not shift it by hand.
- **A ready body leans into its support, not away from it.** Before a jump the centre of mass is over the balls of the feet, and the body leans forward a little, 4 to 6 degrees, as one line from the ankles while the heels carry a load. On an edge with a drop behind, the heels hang a little below it. The arms rise in one sure sweep, without a trial dip. In the squat the feet come level, and only the push itself takes the centre of mass over the edge. A lean back or lifted heels in the wind-up look like a fall and like doubt.
- **A twist is thrown.** The trunk first winds up a little the other way, about 15 degrees, and the arms open. Then the shoulders and one arm go into the twist, the hips and the legs follow 0.05 to 0.1 s later, and only then the arms close. To stop the twist, the arms open again. After a tuck the throw begins inside the tuck: the eyes and the shoulders turn while the knees are still up, about 0.1 s before the body opens, so it opens into a turn that already runs.
- **A body in the air is not a stick.** It fights the air and the spin and corrects itself all the time. The spin pulls the limbs outwards: a tuck loosens, the arms come off the chest. In a twist the knees are soft, 20 to 45 degrees, the legs go askew, often with crossed ankles, and left and right differ. Add small corrections of 3 to 8 degrees at about 2 Hz, each limb with its own rhythm.
- **Somersaults in a row turn at a similar speed.** A tight first one and a slow straight second one look wrong. Hold the tuck back (`pace`), and speed up the end of the last turn with a short pull of the knees, about 0.2 s before the ground. Then the legs stretch for the landing.
- **The legs reach for the ground, then work as a spring.** Knees that are already bent at the touch have no way left to brake the fall. In the last 0.15 s the legs stretch to a knee bend of 15 to 25 degrees and the toes point down, which also slows the turn. The toes touch first, the heels come down over about 0.1 s while the knees already give way.
- **A landing leans forward over the toes, never upright like a pole.** At the touch the body is inclined as in the stance on an edge: the feet are behind the hips, and the centre of mass is about 10 cm in front of the balls of the feet. After a back somersault the speed of the flight still carries the body backwards. It goes into the plié: the hips move down and back, and at the bottom the weight is over the feet. With the weight behind the toes at the touch, the body would fall on its back.
- **A landing has an impact.** The hips go on down at the speed of the fall and brake towards the bottom: from 2 m up they sink about 55 cm, most of it in 0.15 s. The trunk, the head and the arms still fall when the hips are already caught, about 0.1 s later. The way up is slower than the way down, but not slow: gravity pulls the body into the squat, muscles bring it back. About twice the time works, 0.25 s down and 0.55 s up. The legs push first, then the trunk unrolls, the head and the arms come last.
- **A somersault travels.** The centre of mass moves along an arc while the body turns, so it never seems to spin around a fixed axis.
- **At a take-off nothing may jump: every part goes on as it moved in the frame before.** A push that is slower than the flight looks as if the body straightens and shifts with no force. Physics fixes the flight, not the take-off, so the script must stretch the legs at close to the velocity that the check prints: the hips move evenly (`'linear'`) over the last 0.05 to 0.1 s and the knees still have a bend of about 50° when the feet leave. They go on opening in the air for 0.08 s, at most 15° per frame of 1/60 s: a knee that must be straight at the take-off snaps through its last 50° in two frames, because near the full length a little way of the hips is a large angle. Feet go from the floor to free angles at the take-off itself, not in a fade of 0.02 s. The engine carries the rest over 0.15 s (`seam`), but it hides a small difference, not a missing push.
- Arms swing on their own keys. When they share the keys and the ease of the legs, they stop dead at take-off.

## Traps

- A planted foot moves back linearly at exactly `speed`. Any easing there makes it slide.
- Flight is a parabola with g = 9.81. Match the hip velocity at take-off and landing, or the jump looks weightless.
- The leg is 0.85 m from hip joint to ankle, and standing uses all of it. Lower the hips before a long step, or the foot misses its target and the knee snaps straight.
- A lifted clavicle turns the whole arm inwards. Raise `out` by the same angle, or the hands meet over the head.
