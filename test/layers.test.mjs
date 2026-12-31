import test from 'node:test';
import assert from 'node:assert/strict';
import { scene } from '../shared/layers.js';

const layers = [{ id: 'sky' }, { id: 'clouds', start: 1, children: [
  { id: 'near', end: 4, tracks: [{ name: 'Wind', start: 0, end: 2, keys: [0, 1, 2] }] },
  { id: 'far' },
] }];

test('solo keeps ancestors and descendants, then restores hidden layers', () => {
  const model = scene({ layers, hidden: ['near'], duration: 5 });
  const visible = () => [...model.items.keys()].filter(model.visible);
  assert.deepEqual(visible(), ['sky', 'clouds', 'far']);
  model.isolate('clouds');
  assert.deepEqual(visible(), ['clouds', 'near', 'far']);
  model.isolate('near');
  assert.deepEqual(visible(), ['clouds', 'near']);
  model.isolate('near');
  assert.deepEqual(visible(), ['sky', 'clouds', 'far']);
  model.toggle('clouds');
  assert.deepEqual(visible(), ['sky']);
  model.toggle('near');
  assert.deepEqual(visible(), ['sky', 'clouds', 'near', 'far']);
});

test('motion IDs belong to one layer and explicit IDs take precedence over names', () => {
  const tracks = [{ name: 'Rise' }, { name: 'Rise' }, { id: 'Rise', name: 'Launch' }];
  const { items } = scene({ layers: [{ id: 'a', tracks }, { id: 'b', tracks }] });
  const ids = layer => items.get(layer).tracks.map(track => track.id);
  assert.equal(new Set(ids('a')).size, 3);
  assert.equal(ids('a').at(-1), 'Rise');
  assert.deepEqual(ids('a'), ids('b'));
  assert.throws(() => scene({ layers: [{ id: 'a', tracks: [tracks[2], tracks[2]] }] }), /Duplicate track ID/);
});

test('each track stays inside the object and its groups', () => {
  const { items } = scene({ layers, duration: 5 });
  const { start, end, tracks } = items.get('near');
  assert.deepEqual([start, end], [1, 4]);
  assert.deepEqual(tracks, [{ id: 'Wind', name: 'Wind', start: 1, end: 2, keys: [1, 2] }]);
  assert.equal(items.get('far').tracks.length, 0);
  assert.throws(() => scene({ layers: [...layers, { id: 'far' }] }), /far/);
});
