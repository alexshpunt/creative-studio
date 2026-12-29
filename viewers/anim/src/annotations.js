import * as THREE from 'three/webgpu';

// Comments of the app around this page on an animation. The studio has the pins and the popup, and lies over this page.
// A place belongs to one frame, as a comment on a film in Agent Runner, and there to a body part or a prop by its name.
// It is gone when the script has no such part any more or ends before that frame. The pins show only on their frame.

const LONGEST = 1600; // px of the picture for the agent
const NEAR = 0.01; // metres: what is closer to the point than this does not hide it

const V = (...a) => new THREE.Vector3(...a);
const round = (n, digits = 3) => Number(n.toFixed(digits)) || 0;
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

/** `clip`, `world`, `around` and `view` give what is on the stage now, `time` its moment, and `still(time)` says if the stage stands on that frame.
 *  `bend` is the fisheye of the shot, or null. `goTo(view, time)` changes what is on the stage and `draw` draws it at once.
 *  `look` goes there for the user, `open` gets the place of the open comment, and `marked` all comments. */
export async function connect({ canvas, camera, floor, clip, world, around, view, time, still, bend, goTo, draw, look, open, marked }) {
  const isHere = new URLSearchParams(location.search).get('parts') === 'here'; // see look.js
  const { default: framePage } = await import(isHere ? '/studio/frame-page.js' : `${location.ancestorOrigins[0]}/common-ui/annotations/frame-page.js`);
  const ray = new THREE.Raycaster();
  let opened = false;

  // The lens

  /** Where a point of the world is in the window. */
  function flat(point) {
    const lens = bend(), p = point.clone();
    if (!lens) {
      p.project(camera);
      return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight, front: p.z < 1 };
    }
    const { x, y, height, aspect, wide } = lens, d = p.applyMatrix4(camera.matrixWorldInverse).normalize();
    const far = Math.hypot(d.x, d.y) || 1, r = Math.acos(THREE.MathUtils.clamp(-d.z, -1, 1)) / wide;
    return { x: ((x + ((d.x / far) * r * height) / aspect + 1) / 2) * innerWidth, y: ((1 - y - (d.y / far) * r * height) / 2) * innerHeight, front: true };
  }
  function aim(left, top) {
    const lens = bend(), at = new THREE.Vector2((left / innerWidth) * 2 - 1, 1 - (top / innerHeight) * 2);
    ray.near = 0; ray.far = Infinity;
    if (!lens) return ray.setFromCamera(at, camera);
    const { x, y, height, aspect, wide } = lens, p = V(((at.x - x) * aspect) / height, (at.y - y) / height, 0), r = p.length() || 1e-6, angle = r * wide;
    ray.set(camera.position, V((p.x / r) * Math.sin(angle), (p.y / r) * Math.sin(angle), -Math.cos(angle)).transformDirection(camera.matrixWorld));
  }

  // The places

  const bodies = () => Object.values(world().actors).map(({ rig }) => rig.root);
  const boxes = () => Object.values(world().props).map(({ mesh }) => mesh).filter((mesh) => mesh.visible);
  /** What holds the place, null for a place in the world, undefined when it is gone. */
  function holder({ actor, bone, prop }) {
    if (prop) return world().props[prop]?.mesh;
    return bone ? world().actors[actor]?.rig.bones[bone] : null;
  }
  function pointOf(place) {
    const held = holder(place);
    if (held === undefined || place.time > clip().duration) return null;
    return held ? held.localToWorld(V(...place.local)) : V(...place.local);
  }
  function thingOf({ object }) {
    const prop = Object.entries(world().props).find(([, { mesh }]) => mesh === object)?.[0];
    if (prop) return { prop, name: prop };
    const actor = Object.values(world().actors).find(({ rig }) => { let o = object; while (o && o !== rig.root) o = o.parent; return o; })?.name;
    if (!actor) return { name: object === floor ? 'floor' : 'environment' };
    const bone = object.parent.name;
    return { actor, bone, name: Object.keys(world().actors).length > 1 ? `${actor}.${bone}` : bone };
  }
  function under(left, top) {
    if (!world()) return null;
    aim(left, top);
    const ground = around() ? [around().group] : floor.visible ? [floor] : [];
    const hit = ray.intersectObjects([...bodies(), ...boxes(), ...ground], true)[0], seen = view(), at = time();
    // Beside everything the comment is on the frame. Its pin floats as far away as what the camera looks at.
    const point = hit?.point ?? ray.ray.at(camera.position.distanceTo(V(...seen.target)), V());
    const { name, ...thing } = hit ? thingOf(hit) : {}, held = holder(thing), local = held ? held.worldToLocal(point.clone()) : point;
    const off = Object.keys(seen.layers).filter((layer) => !seen.layers[layer]);
    return {
      name: `${name ? `${name}, ` : ''}${clock(at)}`,
      words: `${name ?? 'the whole frame'} at ${round(at)} s of ${round(clip().duration)} s${hit ? `, x ${round(point.x)}, y ${round(point.y)}, z ${round(point.z)} m` : ''}. Camera: ${seen.shot}${off.length ? `. Layers that the user switched off: ${off.join(', ')}` : ''}`,
      ...thing, time: round(at, 5), local: local.toArray().map((n) => round(n, 5)), view: seen,
    };
  }
  function hidden(point) {
    ray.set(camera.position, point.clone().sub(camera.position).normalize());
    ray.near = 0; ray.far = point.distanceTo(camera.position) - NEAR;
    return ray.intersectObjects([...bodies(), ...boxes()], true).length > 0;
  }
  function spotOf(place) {
    const point = world() && pointOf(place);
    if (!point) return null;
    if (!still(place.time)) return { x: 0, y: 0, front: false, open: true };
    const { x, y, front } = flat(point);
    return { x: round(x, 1), y: round(y, 1), front, open: !hidden(point) };
  }
  /** The edges of the bodies, so an open comment does not cover them. */
  function bounds() {
    if (!opened || !world()) return null;
    const spots = Object.values(world().actors).flatMap(({ rig }) => rig.parts).flatMap(({ mesh, half }) => Array.from({ length: 8 }, (_, i) => (
      flat(mesh.localToWorld(V(i & 1 ? half.x : -half.x, i & 2 ? half.y : -half.y, i & 4 ? half.z : -half.z))))));
    if (spots.some(({ front }) => !front)) return null;
    const xs = spots.map(({ x }) => x), ys = spots.map(({ y }) => y);
    return { left: round(Math.min(...xs), 1), right: round(Math.max(...xs), 1), top: round(Math.min(...ys), 1), bottom: round(Math.max(...ys), 1) };
  }

  const page = framePage({
    spotOf, bounds, under, look, marked,
    open(place) { opened = !!place; open(place); },
    /** The frame as the user saw it, drawn again. What the user sees comes back before the browser shows anything. */
    async photo(place) {
      const before = view(), at = time();
      await goTo(place.view, place.time);
      draw();
      const scale = Math.min(1, LONGEST / Math.max(canvas.width, canvas.height));
      const sheet = new OffscreenCanvas(Math.round(canvas.width * scale), Math.round(canvas.height * scale));
      sheet.getContext('2d').drawImage(canvas, 0, 0, sheet.width, sheet.height);
      const point = pointOf(place), spot = point && flat(point);
      await goTo(before, at);
      return { picture: sheet.transferToImageBitmap(), spot: spot && { x: spot.x / innerWidth, y: spot.y / innerHeight } };
    },
    wheel: (event) => canvas.dispatchEvent(event),
  });
  return page;
}
