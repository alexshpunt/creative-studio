# Creative Studio

Animations, 3D models, pictures and sounds that agents make as scripts. An agent writes a script, and the user plays it, turns it or listens to it in the browser and says what to change. There are no binary sources and no hidden state: the same script gives the same result.

| Engine | Works | Skill for the agent |
| --- | --- | --- |
| `motion` | 2D Animation: SVG paths and keyframes | [animate-2d](skills/animate-2d/SKILL.md) |
| `anim` | Animations of a character, with physics, cameras, video and FBX | [animate-character](skills/animate-character/SKILL.md) |
| `3d` | 3D models and scenes | [model-3d](skills/model-3d/SKILL.md) |
| `2d` | Pictures | [paint-2d](skills/paint-2d/SKILL.md) |
| `sound` | Music and sound effects | [make-sound](skills/make-sound/SKILL.md) |

## Install

It needs Node.js 22.15 or newer.

- **Pi**: `pi install git:github.com/alexshpunt/creative-studio`. Pi then offers the skills in each folder.
- **Another agent**: clone this repository, run `npm install --omit=dev` in it, and tell the agent the path of the skill.
- **Without npm**: the [archive of a release](https://github.com/alexshpunt/creative-studio/releases) has all libraries. Unpack it.

Some tools need more. The tools for pictures need a browser: `npx playwright-core install chromium`. The loudness of sounds and the video need `ffmpeg`. The Python tools for pictures and models need `pip install pillow numpy scipy`.

### Live animation skills

To use local rules in Circus, run these commands from a trusted Creative Studio checkout. Keep existing skills unless you intend to replace them.

```sh
mkdir -p "$HOME/.pi/agent/skills"
for skill in animate-2d animate-character; do
  ln -sT "$PWD/skills/$skill" "$HOME/.pi/agent/skills/$skill"
done
```

Circus agents read the linked skill before each animation edit. The viewer and tools still come from the installed release. Remove a link to use the packaged skill again. Other installations get the rules with the next release.

## Make something

Ask the agent, such as "Make a 3D model of a wooden stool". The skill tells it the format of a work, the tools and the rules for a good result.

The works are in a project: a folder with works of one kind. Its `package.json` says which kind and where they are:

```json
{ "private": true, "type": "module", "creativeStudio": { "kind": "3d", "files": "scenes" } }
```

`files` is `animations` for `anim` and `motion`, `scenes` for `3d` and `2d`, and `sounds` for `sound`. The project needs no install: a work imports the engine by its name.

## Look at the works

Run the viewer of the engine in the folder of the project, and open the address that it prints:

```bash
node <creative-studio>/viewers/3d/server.mjs
```

It shows a changed script at once. `PORT` sets another port. The viewer listens only on this computer. To try it, run it in `viewers/3d/tests/project`: each engine has such a small example.

Select an object in the picture or its name in **Layers**. The path shows its groups. Drag to move the view, use the wheel to zoom, **F** to frame the selection and **0** to fit the work. Use the eye (**V**) to hide a layer or the circle (**S**) to see it alone. **Escape** leaves solo and restores the previous visibility. These controls do not edit the work.

In an animation, expand a row to see its parts and motions. A gray bar shows when a layer is present. Blue bars show motions and diamonds show known key times. Drag on any row to seek. In sound the same controls select, mute and solo real tracks. In an app use **Comment** to mark a place instead of selecting it.

A work is code that runs on your computer. So open only projects that you trust, as with an agent.

## Show the viewer in an app

An app can start the viewer and show its page in a frame, with its own look and with comments on a part or a moment. See `shared/look.js` and `src/annotations.js` of an engine.

## Work on the studio

When a work needs a missing capability, follow [extend-creative-studio](skills/extend-creative-studio/SKILL.md). Add the operation once for all projects and deliver it with the work.

- `viewers/` has the engines. Each one has the library that the works import (`core`, `kit`), the page that shows them (`src`) and the tools of the agent (`tools`).
- `shared/inspector.js` and `shared/inspector.css` provide the tree, timeline and view tools. Pass the engine's layers to `load` and the current time to `time`. Omit the duration for a still work.
- `CHROME=<browser> node checks/layers.mjs` checks the inspector in all five viewers. Pass engine names to check a subset.
- `npm test` runs the unit tests. They need the Python packages above.
- `checks/pictures.mjs` runs the tools that make pictures. `CHROME` names the browser.
- `CHROME=<browser> node checks/motion.mjs` checks the [paper plane](viewers/motion/tests/project/animations/flight.js), the controls and a live edit.
- `checks/pages.mjs` opens eight pages of each viewer at the same time, changes the work and starts the server again. It uses `CHROME` too.
- A tag such as `v1.2.3` makes a release with the archive.

## Licence

[Apache License 2.0](LICENSE). [NOTICE](NOTICE) names the parts of others.
