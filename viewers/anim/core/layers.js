// What a file in animations/ consists of, for the layer tree of the viewer: groups, actors with their body parts, and props, each with
// the time when it is on the stage and its motions. All times come from the script. A motion that the script computes with plain math
// has no track, because nobody but the script knows when it starts.

const FULL = { neck: 'Neck', head: 'Head', hips: 'Hips', spine1: 'Lower back', spine2: 'Middle back', spine3: 'Chest' };
const SIDED = {
  clavicle: 'Shoulder', arm: 'Upper arm', forearm: 'Forearm', hand: 'Hand', leg: 'Thigh', shin: 'Shin', foot: 'Foot', toe: 'Toes',
};
const LIMBS = [
  ['head', 'Head', ['head', 'neck']], ['trunk', 'Trunk', ['spine3', 'spine2', 'spine1', 'hips']],
  ...[['L', 'Left'], ['R', 'Right']].flatMap(([s, side]) => [
    [`arm${s}`, `${side} arm`, ['clavicle', 'arm', 'forearm', 'hand'].map((bone) => bone + s)],
    [`leg${s}`, `${side} leg`, ['leg', 'shin', 'foot', 'toe'].map((bone) => bone + s)],
  ]),
];

const groupId = (name) => `group:${name}`;
export const actorId = (name) => `actor:${name}`;
export const boneId = (actor, bone) => `actor:${actor}/bone:${bone}`;
export const propId = (name) => `prop:${name}`;

const boneName = (bone) => FULL[bone] ?? SIDED[bone.slice(0, -1)];
const words = (name) => {
  const text = name.replace(/([a-z\d])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`).replace(/[_-]+/g, ' ');
  return text[0].toUpperCase() + text.slice(1);
};

/** The actors of a file. A file with only `pose` has one, the hero. */
export const actorsOf = (file) => file.actors ?? { hero: { ...file, at: undefined } };

/** An actor or a prop is on the stage from `from` to `to`, by default always. */
export const present = ({ from = -Infinity, to = Infinity }, t) => t >= from && t <= to;

// A track of a script as the layer tree wants it. Without its own times it runs from its first key to its last one.
function timed({ id, part, name, channels, loop, keys, from = loop ? 0 : keys?.[0] ?? 0, to = loop ? Infinity : keys?.at(-1) ?? Infinity }, duration) {
  const title = name ?? (channels ? `${part ? boneName(part) : 'Move'}: ${channels.join(', ')}` : null);
  if (!title) throw new Error('a track needs a name');
  if (![from, to, ...(keys ?? [])].every((t) => typeof t === 'number' && !Number.isNaN(t)) || from > to) throw new Error(`the times of the track "${title}" are wrong`);
  const track = { name: title, start: Math.max(0, from), end: Math.min(duration, to) };
  if (id != null) track.id = id;
  if (!keys) return track;
  const all = loop ? keys.flatMap((key) => {
    const first = ((key % loop) + loop) % loop;
    return Array.from({ length: Math.floor((duration - first) / loop) + 1 }, (_, i) => first + i * loop);
  }) : keys;
  return { ...track, keys: [...new Set(all)].filter((t) => t >= 0 && t <= duration).sort((a, b) => a - b) };
}

// What the engine itself does with an actor in a window of time.
function windows({ physics = [], contacts = [], forces = [] }) {
  return [
    ...physics.map(({ id, kind, name = kind === 'roll' ? 'Roll' : 'Flight', from, to }) => ({ id, name, from, to })),
    // A contact with `push` corrects the feet of a take. It is no motion of the script.
    ...contacts.filter((c) => !c.push).map(({ id, limb, on, name = on ? `Contact with ${on}` : 'Contact', from, to }) => ({ id, part: limb, name, from, to })),
    ...forces.map(({ id, on, name = 'Force', from, to }) => ({ id, part: on, name, from, to })),
  ];
}

/**
 * The layers of a file: [{ id, name, start, end, tracks: [{ name, start, end, keys }], children }]. The ids come from the names in the
 * script, so they stay the same when it changes.
 */
export function layersOf(file) {
  const { duration, groups = {}, props = {} } = file, roots = [], made = new Map();
  const layer = (id, name, item, tracks) => ({
    id, name, start: Math.max(0, item.from ?? 0), end: Math.min(duration, item.to ?? duration),
    tracks: tracks.map((track) => timed(track, duration)).filter(({ start, end }) => start <= end), children: [],
  });
  const add = (node, { group }) => {
    if (group !== undefined && !made.has(group)) throw new Error(`${node.id} is in the unknown group "${group}". A group stands before the groups inside it`);
    (group === undefined ? roots : made.get(group).children).push(node);
  };

  for (const [name, item] of Object.entries(groups)) {
    const node = layer(groupId(name), item.name ?? words(name), item, item.tracks ?? []);
    add(node, item);
    made.set(name, node);
  }
  for (const [name, item] of Object.entries(actorsOf(file))) {
    const tracks = [...(item.tracks ?? []), ...(item.move?.tracks ?? []), ...(item.pose?.tracks ?? []), ...windows(item)];
    const lost = tracks.find(({ part }) => part && !LIMBS.some(([, , bones]) => bones.includes(part)));
    if (lost) throw new Error(`a track of ${name} is on the unknown part "${lost.part}"`);
    const node = layer(actorId(name), item.name ?? words(name), item, tracks.filter(({ part }) => !part));
    node.children = LIMBS.map(([limb, title, bones]) => ({
      // The channels of a foot move its whole leg, so the motions stand at the limb and not at one bone.
      ...layer(`${node.id}/limb:${limb}`, title, item, tracks.filter(({ part }) => bones.includes(part))),
      children: bones.map((bone) => layer(boneId(name, bone), boneName(bone), item, [])),
    }));
    add(node, item);
  }
  for (const [name, item] of Object.entries(props)) {
    add(layer(propId(name), item.name ?? words(name), item, [...(item.tracks ?? []), ...(item.move?.tracks ?? [])]), item);
  }

  // A group is there as long as something in it is. The groups inside it come later in the list.
  for (const node of [...made.values()].reverse()) {
    if (!node.children.length) continue;
    node.start = Math.min(...node.children.map(({ start }) => start));
    node.end = Math.max(...node.children.map(({ end }) => end));
  }
  return roots;
}
