import * as THREE from 'three/webgpu';

// Comments of the app around this page on a model. The studio has the pins and the popup, and lies over this page.
// Here is only what needs the model: what is under the pointer, where a place is on the screen now, the way back to it, and a picture.
// A place belongs to a part by its name, so it moves with the part, and it is gone when the part is gone.

const round = (n, digits = 3) => Number(n.toFixed(digits)) || 0, SETTLED = 120, LONGEST = 1600;
const LOCAL = ['localhost', '127.0.0.1'];

/** Where a surface looks, in words: "front", "up and left". */
function facing({ x, y, z }) {
  const sides = [[x, 'right', 'left'], [y, 'up', 'down'], [z, 'front', 'back']];
  return sides.filter(([n]) => Math.abs(n) > 0.4).sort(([a], [b]) => Math.abs(b) - Math.abs(a)).map(([n, to, away]) => (n > 0 ? to : away)).slice(0, 2).join(' and ');
}

/** `place` and `goTo` read and set the camera, `render` draws at once, `marker` is the box of the selected part. Returns `click` and `drawn`, or null outside of the studio. */
export function connect({ stage, place: look, goTo, render, refresh, marker }) {
  const origin = location.ancestorOrigins?.[0] ?? (document.referrer && new URL(document.referrer).origin);
  const isHere = new URLSearchParams(location.search).get('parts') === 'here'; // see look.js
  if (parent === window || !origin || !isHere && !LOCAL.includes(new URL(origin).hostname)) return null;
  const say = (message) => parent.postMessage({ annotations: 1, ...message }, origin);
  // The studio waits only some seconds for a sign of the viewer, and a heavy model takes longer.
  say({ type: 'here' });
  const canvas = stage.renderer.domElement, ray = new THREE.Raycaster();
  let marks = [], told = '', open = {}, checked = '', timer;

  const objectOf = ({ part }) => (part ? stage.find(part.split(':')[0]) : stage.root);
  function matrixOf(object, copy) {
    if (copy === undefined || !object.isInstancedMesh || copy >= object.count) return object.matrixWorld.clone();
    const matrix = new THREE.Matrix4();
    object.getMatrixAt(copy, matrix);
    return matrix.premultiply(object.matrixWorld);
  }
  /** The place in the world now, or null when the part is gone. */
  function pointOf(place) {
    try { return new THREE.Vector3(...place.local).applyMatrix4(matrixOf(objectOf(place), place.copy)); } catch { return null; }
  }
  function placeOf(hit) {
    if (!hit?.object) return null;
    const part = hit.path, local = hit.point.clone().applyMatrix4(matrixOf(part ? stage.find(part.split(':')[0]) : stage.root, hit.copy).invert());
    const name = part ? `${part}${hit.copy === undefined ? '' : ` #${hit.copy}`}` : 'part without a name';
    const words = `${name}, x ${round(hit.point.x)}, y ${round(hit.point.y)}, z ${round(hit.point.z)} m, faces ${facing(hit.normal)}`;
    return { name, words, part, copy: hit.copy, local: local.toArray().map((n) => round(n, 5)), view: look() };
  }
  const under = (x, y) => (stage.root ? placeOf(stage.pick((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2)) : null);
  const flat = (point) => { const { x, y, z } = point.clone().project(stage.camera); return { x: (x + 1) / 2, y: (1 - y) / 2, front: z < 1 }; };
  function covered(point) {
    const { camera, sphere, root } = stage, far = point.distanceTo(camera.position);
    ray.set(camera.position, point.clone().sub(camera.position).normalize());
    ray.far = far - sphere.radius * 0.02;
    return ray.intersectObject(root, true).length > 0;
  }
  function bounds() {
    const { min, max } = stage.extent, xs = [], ys = [];
    for (let i = 0; i < 8; i++) {
      const { x, y } = flat(new THREE.Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
      xs.push(x * innerWidth); ys.push(y * innerHeight);
    }
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }
  /** After each picture. A ray through a heavy model takes long, so the places behind it are found when the camera stands still. */
  function drawn() {
    if (!stage.root || !marks.length) return;
    const spots = {};
    for (const { id, place } of marks) {
      const point = pointOf(place);
      if (!point) { spots[id] = null; continue; }
      const { x, y, front } = flat(point);
      spots[id] = { x: round(x * innerWidth, 1), y: round(y * innerHeight, 1), front, open: open[id] ?? true };
    }
    const text = JSON.stringify(spots);
    if (text === told) return;
    told = text;
    say({ type: 'moved', spots, bounds: bounds() });
    const where = JSON.stringify(Object.values(spots).map((spot) => spot && [spot.x, spot.y]));
    if (where === checked) return;
    checked = where;
    clearTimeout(timer);
    timer = setTimeout(() => { open = Object.fromEntries(marks.map(({ id, place }) => { const point = pointOf(place); return [id, !point || !covered(point)]; })); drawn(); }, SETTLED);
  }
  /** A picture from the side where the user saw the place, without the box of the selection: it can be on another part. The view of the user does not change. */
  async function photo(place) {
    const before = look(), selected = marker.visible, scale = Math.min(1, LONGEST / Math.max(canvas.width, canvas.height));
    const sheet = new OffscreenCanvas(Math.round(canvas.width * scale), Math.round(canvas.height * scale));
    marker.visible = false; goTo(place.view); render();
    sheet.getContext('2d').drawImage(canvas, 0, 0, sheet.width, sheet.height);
    const point = pointOf(place), spot = point && flat(point);
    marker.visible = selected; goTo(before); render(); refresh();
    return { picture: sheet.transferToImageBitmap(), spot };
  }

  addEventListener('message', async ({ source, origin: from, data }) => {
    if (source !== parent || from !== origin || data?.annotations !== 1) return;
    if (data.type === 'follow') { marks = data.marks; told = checked = ''; drawn(); }
    else if (data.type === 'look') goTo(data.place.view);
    else if (data.type === 'wheel') canvas.dispatchEvent(new WheelEvent('wheel', { ...data.wheel, bubbles: true, cancelable: true }));
    else if (data.type === 'hit') say({ type: 'answer', call: data.call, value: under(data.x, data.y) });
    else if (data.type === 'photo') say({ type: 'answer', call: data.call, value: await photo(data.place).catch(() => null) });
  });
  return { ready: () => say({ type: 'ready' }), turned: () => say({ type: 'turned' }), drawn, click: (hit) => say({ type: 'click', place: placeOf(hit) }) };
}
