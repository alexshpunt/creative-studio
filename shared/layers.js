// Index the script without writing viewer state back into it.
export function scene({ layers, duration, hidden = [], base = [] }) {
  const items = new Map();
  function add(layer, parents, from, to) {
    const { id, name = id, children = [] } = layer;
    if (!id || items.has(id)) throw new Error('Missing or duplicate layer ID: ' + id);
    const start = Math.max(from, layer.start ?? from);
    const end = Math.min(to, layer.end ?? to);
    const tracks = [];
    for (const track of layer.tracks ?? []) {
      const a = Math.max(start, track.start ?? start), b = Math.min(end, track.end ?? end);
      if (a <= b) tracks.push({ name: track.name, start: a, end: b,
        keys: (track.keys ?? []).filter(t => t >= a && t <= b) });
    }
    const path = [...parents, id];
    items.set(id, { id, name, path, parents, children, start, end, tracks });
    for (const child of children) add(child, path, start, end);
  }
  for (const layer of layers) add(layer, [], 0, duration ?? Infinity);

  // Solo is a separate view, not a series of edits to the hidden set.
  const muted = new Set([...hidden].filter(id => items.has(id)));
  const initial = new Set([...base].filter(id => items.has(id)));
  let solo = null;
  function visible(id) {
    const item = items.get(id);
    if (!item) return true;
    if (solo) return item.path.includes(solo) || items.get(solo).path.includes(id);
    return !item.path.some(key => muted.has(key));
  }
  return {
    items, visible, muted,
    get dirty() { return muted.size !== initial.size || [...initial].some(id => !muted.has(id)); },
    get solo() { return solo; },
    isolate(id) { solo = solo === id ? null : id; },
    toggle(id) {
      const wasVisible = visible(id);
      solo = null;
      if (wasVisible) muted.add(id);
      else for (const key of items.get(id).path) muted.delete(key);
    },
    reset() {
      if (solo) solo = null;
      else {
        muted.clear();
        for (const id of initial) muted.add(id);
      }
    },
  };
}
