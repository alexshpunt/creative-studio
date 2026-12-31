// The flat layer over the picture: the reference over the model, the comparison, the box with its proportions, and the numbers of the grid.
// The window of the user and the pictures of the agent draw it with the same code.
import * as THREE from 'three/webgpu';
import { SIDES, faceOf, stepOf } from './reference.js';

const BOX = '#d9480f', MARK = '#0b7285', EDGE = 12; // px from the edge of the picture to a number
const EIGHTHS = 8;
const SELECTED = [['#000a', 3], ['#5fffee', 1.5]]; // a dark edge, so the line shows on light things too

/** Draws into a 2D canvas of width × height. `lens.compared` is the last comparison. */
export function drawGuides(paint, stage, lens, width, height, inset = { left: 0, right: 0, top: 0, bottom: 0 }) {
  paint.clearRect(0, 0, width, height);
  if (!stage.root) return;
  const { view, reference } = stage, box = reference?.box ?? stage.box;
  const flat = new THREE.Vector3();
  const spot = (point) => { flat.copy(point).project(stage.camera); return [(flat.x + 1) / 2 * width, (1 - flat.y) / 2 * height]; };
  const place = (center, wide, high, side = SIDES[view]) => {
    const [x0, y0] = spot(center.clone().addScaledVector(side.right, -wide / 2).addScaledVector(side.up, high / 2));
    const [x1, y1] = spot(center.clone().addScaledVector(side.right, wide / 2).addScaledVector(side.up, -high / 2));
    return [x0, y0, x1 - x0, y1 - y0];
  };
  paint.font = '12px system-ui, "Segoe UI", sans-serif';
  paint.textBaseline = 'middle';

  if (view && reference?.images[view]) {
    const face = faceOf(reference.box, view);
    if (lens.compare && lens.compared?.result.view === view) {
      const { canvas, center, width: wide, height: high } = lens.compared;
      paint.drawImage(canvas, ...place(center, wide, high));
    } else if (lens.reference === 'over') {
      paint.globalAlpha = lens.blink ? Number(Boolean(lens.shown)) : lens.opacity;
      paint.drawImage(reference.images[view], ...place(face.center, face.width, face.height));
      paint.globalAlpha = 1;
    }
  }
  if (lens.proportions) view ? proportions() : edges();
  if (lens.grid && view) numbers();

  function edges() {
    if (box.isEmpty()) return;
    const corner = (i) => new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
    for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) if (!(i & bit)) line(spot(corner(i)), spot(corner(i | bit)), BOX, 0.8);
  }

  function proportions() {
    const face = faceOf(box, view), [x, y, w, h] = place(face.center, face.width, face.height);
    paint.strokeStyle = BOX;
    paint.lineWidth = 1.25;
    paint.strokeRect(x, y, w, h);
    line([x + w / 2, y], [x + w / 2, y + h], BOX, 0.7, [6, 4]);
    line([x, y + h / 2], [x + w, y + h / 2], BOX, 0.7, [6, 4]);
    label(`${face.width.toFixed(2)} m`, x + w / 2, y - 12, 'center', BOX);
    label(`${face.height.toFixed(2)} m`, x - 8, y + h / 2, 'right', BOX);

    const marks = reference?.marks ?? {}, { right, up } = SIDES[view];
    const upright = marks[axisOf(up)] ?? (axisOf(up) === 'y' && !Object.keys(marks).length ? eighths() : {});
    let last = Infinity;
    for (const [name, value] of Object.entries(upright).sort((a, b) => a[1] - b[1])) {
      const at = y + h / 2 - (value - face.center.dot(abs(up))) * sign(up) * (h / face.height);
      line([x, at], [x + w, at], MARK, 0.75);
      last = Math.min(at, last - 15); // names that are close to each other stay readable
      label(`${name} ${value.toFixed(2)}`, x + w + 8, last, 'left', MARK);
    }
    for (const [name, value] of Object.entries(marks[axisOf(right)] ?? {})) {
      const at = x + w / 2 + (value - face.center.dot(abs(right))) * sign(right) * (w / face.width);
      line([at, y], [at, y + h], MARK, 0.75);
      label(`${name} ${value.toFixed(2)}`, at, y + h + 14, 'center', MARK);
    }
  }
  function eighths() {
    const high = box.max.y - box.min.y;
    return Object.fromEntries(Array.from({ length: EIGHTHS - 1 }, (_, i) => [`${i + 1}/${EIGHTHS}`, box.min.y + (high * (i + 1)) / EIGHTHS]));
  }

  function numbers() {
    const { right, up } = SIDES[view], size = stage.extent.getSize(new THREE.Vector3()), { step, strong } = stepOf(Math.max(...size));
    const face = faceOf(stage.extent, view), [x, y, w, h] = place(face.center, face.width, face.height), jump = step * strong, metre = w / face.width;
    const [left, floor] = [Math.max(inset.left + EDGE, x - 0.12 * Math.max(...size) * metre), Math.min(height - inset.bottom - EDGE, y + h + 0.1 * Math.max(...size) * metre)];
    const all = (axis, middle, half, draw) => {
      const low = Math.ceil((middle - half) / jump - 0.3), high = Math.floor((middle + half) / jump + 0.3);
      for (let i = low; i <= high; i++) draw(i * jump * 1, (i * jump - middle) * sign(axis) * metre);
    };
    const digits = Math.max(0, Math.ceil(-Math.log10(jump) - 1e-9));
    all(abs(up), face.center.dot(abs(up)), face.height / 2, (value, shift) => label(value.toFixed(digits), left, y + h / 2 - shift * sign(up), 'left'));
    all(abs(right), face.center.dot(abs(right)), face.width / 2, (value, shift) => label(value.toFixed(digits), x + w / 2 + shift * sign(right), floor, 'center'));
  }

  function line(a, b, color, alpha, dash = []) {
    paint.globalAlpha = alpha;
    paint.strokeStyle = color;
    paint.lineWidth = 1;
    paint.setLineDash(dash);
    paint.beginPath();
    paint.moveTo(...a);
    paint.lineTo(...b);
    paint.stroke();
    paint.setLineDash([]);
    paint.globalAlpha = 1;
  }
  function label(text, x, y, align, color = '#26282c') {
    paint.textAlign = align;
    const { width: wide } = paint.measureText(text), start = { left: x, center: x - wide / 2, right: x - wide }[align];
    paint.fillStyle = '#f8f7f4e0';
    paint.beginPath();
    paint.roundRect(start - 4, y - 8, wide + 8, 16, 4);
    paint.fill();
    paint.fillStyle = color;
    paint.fillText(text, x, y + 0.5);
  }
}

/** The box of the selection, over everything, because the part can be inside another one. `corners` are in the order of cornersOf(). */
export function drawBox(paint, corners, camera, width, height) {
  const seen = corners.map((corner) => corner.clone().applyMatrix4(camera.matrixWorldInverse)), near = -camera.near;
  const spot = (point) => { const { x, y } = point.clone().applyMatrix4(camera.projectionMatrix); return [(x + 1) / 2 * width, (1 - y) / 2 * height]; };
  paint.beginPath();
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) {
    if (i & bit) continue;
    const [far, close] = [seen[i], seen[i | bit]].sort((a, b) => a.z - b.z);
    if (far.z > near) continue; // behind the eye
    paint.moveTo(...spot(far));
    paint.lineTo(...spot(close.z > near ? far.clone().lerp(close, (near - far.z) / (close.z - far.z)) : close));
  }
  for (const [color, wide] of SELECTED) Object.assign(paint, { strokeStyle: color, lineWidth: wide }).stroke();
}

const axisOf = (axis) => (axis.x ? 'x' : axis.y ? 'y' : 'z');
const abs = (axis) => new THREE.Vector3(Math.abs(axis.x), Math.abs(axis.y), Math.abs(axis.z));
const sign = (axis) => axis.x + axis.y + axis.z;
