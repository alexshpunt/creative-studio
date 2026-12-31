// The layers of a file: their ids, their times from the script, and what is on the stage.
import assert from 'node:assert/strict';
import test from 'node:test';
import { keys, moves, poses } from '../core/motion.js';
import { layersOf } from '../core/layers.js';
import { World } from '../core/world.js';
import { clips } from '../tools/clips.mjs';

const { default: meeting } = await clips.load('meeting');

const flat = (layers) => layers.flatMap((layer) => [layer, ...flat(layer.children)]);
const find = (file, id) => flat(layersOf(file)).find((layer) => layer.id === id);
const stand = () => ({});

test('groups hold their props, and two instances of one motion are two layers', () => {
  const ids = flat(layersOf(meeting)).map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(layersOf(meeting).map(({ id }) => id), ['group:set', 'actor:host', 'actor:guest']);
  assert.deepEqual(find(meeting, 'group:crates').children.map(({ name }) => name), ['Left crate', 'Right crate']);
  const starts = ['host', 'guest'].map((name) => find(meeting, `actor:${name}/limb:armR`).tracks.map((track) => [track.name, track.start]));
  assert.deepEqual(starts, [[['Wave', 0.3]], [['Wave', 1.2]]]);
});

test('the keys of a script are the keys of its tracks', () => {
  const pose = poses([[0, { armL: { swing: 0, bend: 5 } }], [0.4, { armL: { swing: 30 } }], [1, { armL: { swing: 0, bend: 5 } }]], { loop: 1, lag: { armL: 0.1 } });
  const [track, ...rest] = find({ duration: 2, pose }, 'actor:hero/limb:armL').tracks;
  assert.deepEqual(rest, []); // the elbow keeps its angle
  assert.equal(track.name, 'Upper arm: swing');
  assert.deepEqual([track.start, track.end], [0, 2]);
  assert.deepEqual(track.keys.map((t) => Number(t.toFixed(3))), [0.1, 0.5, 1.1, 1.5]);
  const move = moves([[0.5, { x: 0 }], [1, { x: 1 }]]);
  assert.deepEqual(move(1), { x: 1 });
  assert.deepEqual(find({ duration: 2, pose: stand, props: { box: { size: [1, 1, 1], move } } }, 'prop:box').tracks, [{ name: 'Move: x', start: 0.5, end: 1, keys: [0.5, 1] }]);
});

test('a motion in plain math has no track until the script names one', () => {
  const swing = keys([[0.2, 0], [0.9, 40]]), pose = (t) => ({ armL: { swing: swing(t) } });
  assert.deepEqual(flat(layersOf({ duration: 1, pose })).flatMap(({ tracks }) => tracks), []);
  assert.deepEqual(find({ duration: 1, pose, tracks: [{ id: 'swing', name: 'Swing', part: 'armL', keys: swing.times }] }, 'actor:hero/limb:armL').tracks, [{ id: 'swing', name: 'Swing', start: 0.2, end: 0.9, keys: [0.2, 0.9] }]);
});

test('a flight and a contact are tracks', () => {
  const hero = find({ duration: 2, pose: stand, physics: [{ from: 0.5, to: 1 }], contacts: [{ limb: 'footL', from: 1.2, to: 3 }] }, 'actor:hero');
  assert.deepEqual(hero.tracks, [{ name: 'Flight', start: 0.5, end: 1 }]);
  assert.deepEqual(hero.children.find(({ id }) => id.endsWith('legL')).tracks, [{ name: 'Contact', start: 1.2, end: 2 }]);
});

test('a wrong group, part or time is an error', () => {
  assert.throws(() => layersOf({ duration: 1, pose: stand, group: 'none' }), /unknown group "none"/);
  assert.throws(() => layersOf({ duration: 1, pose: stand, tracks: [{ name: 'Wave', part: 'tail' }] }), /unknown part "tail"/);
  assert.throws(() => layersOf({ duration: 1, pose: stand, tracks: [{ name: 'Wave', from: 1, to: 0.5 }] }), /times of the track "Wave"/);
});

test('a prop is on the stage only in its time, and does not touch anybody outside of it', () => {
  const world = new World({ duration: 0.6, pose: () => ({ hips: { y: -0.02 } }), props: { wall: { size: [1, 2, 0.4], at: [0, 0, 0.1], from: 0.4 } } });
  const { mesh } = world.props.wall, { root } = world.actors.hero.rig;
  world.update(0.2);
  assert.equal(mesh.visible, false);
  assert.ok(root.position.length() < 0.01, `he stands at ${root.position.toArray()}`);
  world.update(0.5);
  assert.equal(mesh.visible, true);
  assert.ok(root.position.length() > 0.1);
});

test('a hidden layer leaves the rest as it was', () => {
  const world = new World(meeting), hand = 'actor:host/bone:handR';
  world.update(2);
  const before = world.seen().length;
  world.visible = (id) => id !== hand;
  world.reveal(2);
  assert.equal(world.seen().length, before - 1);
  world.visible = (id) => !id.startsWith('actor:host');
  world.reveal(2);
  assert.ok(world.seen().every((o) => !o.userData.layer.startsWith('actor:host')));
  assert.equal(world.seen().length, world.meshes.get('actor:guest').length + 3);
});
