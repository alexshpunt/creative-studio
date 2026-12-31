// The layers of a scene: their IDs, what they draw and their boxes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BoxGeometry, Group, Mesh, PointLight, Scene } from 'three/webgpu';
import { group } from 'llm-3d';
import { Layers } from '../src/layers.js';

const named = (object, name, ...children) => { object.name = name; if (children.length) object.add(...children); return object; };
const mesh = (name, ...children) => named(new Mesh(new BoxGeometry(1, 1, 1)), name, ...children);
function layersOf(...objects) {
  const root = new Scene().add(...objects);
  root.updateMatrixWorld(true);
  return new Layers(root);
}
const ids = (tree) => tree.flatMap(({ id, children = [] }) => [id, ...ids(children)]);
const drawn = (object) => object.layers.mask !== 0;

test('an ID is the path of names, and a second object with the same name gets a number', () => {
  const build = () => layersOf(group({ name: 'desk' }, mesh('leg'), mesh('leg')), group({ name: 'desk' }, mesh('leg')));
  assert.deepEqual(ids(build().tree), ['desk', 'desk/leg', 'desk/leg~2', 'desk~2', 'desk~2/leg']);
  assert.deepEqual(ids(build().tree), ids(build().tree));
});

test('there is no row for a group without a name or with nothing in it', () => {
  const { tree } = layersOf(group({}, group({}, mesh('seat'))), group({ name: 'empty' }), group({ name: 'outer' }, group({ name: 'inner' })));
  assert.deepEqual(ids(tree), ['seat']);
});

test('a hidden layer draws nothing, and the script keeps its own visible', () => {
  const light = new PointLight(), wick = mesh('wick'), glass = mesh('glass'), layers = layersOf(group({ name: 'lamp' }, glass, group({ name: 'flame' }, wick, light)));
  glass.visible = false;
  layers.show((id) => !id.startsWith('lamp/flame'));
  assert.deepEqual([glass, wick, light].map(drawn), [true, false, false]);
  layers.show(() => true);
  assert.deepEqual([glass, wick, light].map(drawn), [true, true, true]);
  assert.equal(glass.visible, false);
});

test('a mesh with parts in it shows without them, and they show without it', () => {
  const knob = mesh('knob'), body = mesh('body', knob), layers = layersOf(body);
  assert.deepEqual(ids(layers.tree), ['body', 'body/surface', 'body/knob']);
  assert.deepEqual([layers.of(body), layers.path('body/surface')], ['body/surface', 'body']);
  layers.show((id) => ['body', 'body/knob'].includes(id)); // solo of the knob
  assert.deepEqual([body, knob].map(drawn), [false, true]);
});

test('an object inside a part belongs to the layer of the part', () => {
  const extra = new Group(), part = mesh('seat', extra);
  assert.equal(layersOf(part).of(extra), 'seat');
});

test('the box turns with the layer', () => {
  const plank = mesh('plank'), pile = named(new Group(), 'pile', plank);
  plank.scale.set(4, 1, 1);
  pile.rotation.y = Math.PI / 4;
  const [a, b] = layersOf(pile).corners('pile');
  assert.ok(Math.abs(a.distanceTo(b) - 4) < 1e-6);
});
