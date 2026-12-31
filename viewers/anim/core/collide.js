// Keeps the bodies out of the props, the floor, each other and themselves.
//
// The script leads and a solid body follows: a limb goes where the script wants it, but stops at a surface and slides along it.
// It never comes out on the other side, however deep or fast the script goes through. Between two frames the way is cut into
// steps of at most STEP (continuous collision detection), so that nothing can skip a thin object.
//
// The result depends on the way there, so it is solved once for the whole clip and stored as corrections per frame:
// a shift of the body, and for each limb a shift of its hand or foot and a swing of its elbow or knee.
import * as THREE from 'three';
import { boxOf, overlap } from './physics.js';

const DT = 1 / 120;
const SLOP = 0.002;   // how deep a part may be in a prop or in the floor
const SKIN = 0.01;    // and in the own body, which is soft
const STEP = 0.01;    // the longest way between two tests
const RETURN = 0.06;  // seconds in which a limb goes back to the script when nothing holds it
const SOFT = 0.035;   // seconds, the width of the smoothing
const LIMBS = ['handL', 'handR', 'footL', 'footR'];
const SIZE = 3 + 4 * LIMBS.length;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** The limb of a part: armL, armR, legL, legR or trunk. */
export const chain = (part) => (/[LR]$/.test(part) ? (/^(leg|shin|foot|toe)/.test(part) ? 'leg' : 'arm') + part.at(-1) : 'trunk');
const endOf = (part) => (/^leg/.test(chain(part)) ? 'foot' : 'hand') + part.at(-1);
const isTrunk = (part) => chain(part) === 'trunk' || part.startsWith('clavicle');

/** Neighbours at a joint always overlap. */
export function neighbours(p, q) {
  const [a, b] = [chain(p), chain(q)];
  if (a === b || /^clavicle/.test(p) || /^clavicle/.test(q)) return true;
  const limb = a === 'trunk' ? q : p;
  return (a === 'trunk' || b === 'trunk') && /^(arm|leg)/.test(limb);
}

const grown = (box, by) => ({ ...box, half: box.half.map((h) => h + by), radius: box.radius + by * 1.8 });
// How deep box `a` is in box `b` when it has to leave along `normal`.
const depthAlong = (a, b, normal) => [a, b].reduce((s, box) => s + box.half.reduce((r, h, i) => r + h * Math.abs(box.axes[i].dot(normal)), 0), 0) - V().subVectors(a.center, b.center).dot(normal);
// The longest way of a point of a box: its centre moves and its ends turn.
const turned = (now, old) => now.axes.reduce((s, axis, i) => s + now.half[i] * axis.distanceTo(old.axes[i]), 0);
const lowest = (box) => box.center.y - box.half.reduce((s, h, i) => s + h * Math.abs(box.axes[i].y), 0);

export class Collider {
  /** `stage(t)` poses all actors by script, `props()` gives the boxes of the props, `weight(actor, t)` how solid an actor is.
   *  `here(item, t)` says if an actor or a prop is on the stage. */
  constructor({ actors, duration, loop, stage, props, weight, touches, here }) {
    Object.assign(this, { actors, duration, loop, stage, props, weight, touches, here });
    const names = actors[0].rig.parts.map((p) => p.name);
    this.own = names.flatMap((p, i) => names.map((q, k) => [i, k]).filter(([, k]) => k > i && !neighbours(p, names[k])));
  }

  /** Corrects the pose that `stage(t)` has just made. True when it changed something. */
  apply(t) {
    this.frames ??= this.#bake(t);
    this.#start(t);
    const f = THREE.MathUtils.clamp(t / DT, 0, this.frames.length - 1), i = Math.floor(f), next = this.frames[Math.min(i + 1, this.frames.length - 1)];
    const state = this.frames[i].map((list, a) => list.map((x, k) => (x + (next[a][k] - x) * (f - i)) * this.solid[a]));
    this.#pose(state);
    this.#solve(state, this.solid.map((w) => w === 1));
    this.report();
    return state.some((list) => list.some((x) => Math.abs(x) > 1e-4));
  }

  /** Writes the overlaps of the current pose to `actor.hits`. */
  report(t) {
    if (t !== undefined) this.#start(t);
    this.actors.forEach((actor, a) => { actor.hits = this.#hits(a).sort((p, q) => q.depth - p.depth); });
  }

  // Remembers the pose of the script, from which every correction starts.
  #start(t) {
    this.obstacles = this.props().map(([name, box, item], i) => ({ name, box, i, prop: true, gone: !this.here(item, t) }));
    this.gone = this.actors.map(({ item }) => !this.here(item, t));
    this.solid = this.actors.map((actor, a) => (this.gone[a] ? 0 : this.weight(actor, t)));
    this.script = this.actors.map(({ rig }) => ({
      at: rig.root.position.clone(),
      turns: LIMBS.map((limb) => { const end = rig.bones[limb]; return [end.parent.parent, end.parent, end].map((bone) => [bone, bone.quaternion.clone()]); }),
    }));
    this.held = this.actors.map((actor) => this.touches(actor, t));
    this.parts = this.actors.map(({ rig }) => rig.parts.map((p, i) => ({ name: p.name, i, box: boxOf(p) })));
    // A foot on the floor and a limb in a contact stay where they are, only the knee or the elbow can give way.
    this.fixed = this.parts.map((parts, a) => LIMBS.map((limb) => this.held[a].some((c) => c.limb === limb)
      || (limb.startsWith('foot') && parts.some((p) => (p.name === limb || p.name === limb.replace('foot', 'toe')) && lowest(p.box) < 0.015))));
  }

  #pose(state, only) {
    this.actors.forEach(({ rig }, a) => {
      if (only && !only[a]) return;
      const s = state[a], { at, turns } = this.script[a];
      rig.root.position.set(at.x + s[0], at.y + s[1], at.z + s[2]);
      for (const limb of turns) for (const [bone, turn] of limb) bone.quaternion.copy(turn);
      rig.root.updateMatrixWorld(true);
      LIMBS.forEach((limb, i) => {
        const k = 3 + 4 * i, push = V(s[k], s[k + 1], s[k + 2]);
        if (push.length() > 1e-5 || Math.abs(s[k + 3]) > 1e-5) rig.nudge(limb, push, s[k + 3]);
      });
      rig.root.updateMatrixWorld(true);
      this.parts[a] = rig.parts.map((p, i) => ({ name: p.name, i, box: boxOf(p) }));
    });
  }

  // Every pair that can touch: a part of an actor with a prop, with a part of another actor or with a part of its own body.
  // `way(p, q)` is how far they can have moved. Pairs that are too far apart for it are left out.
  #pairs(a, visit, way = () => 0) {
    const parts = this.parts[a], held = this.held[a].filter((c) => c.on);
    const near = (p, q) => {
      const reach = p.box.radius + q.box.radius, d = p.box.center.distanceToSquared(q.box.center);
      return d < reach * reach || d < (reach + way(p, q)) ** 2;
    };
    for (const p of parts) for (const q of this.obstacles) if (!q.gone && near(p, q)) visit(p, q, SLOP);
    this.parts.forEach((others, b) => {
      if (b === a || this.gone[b] || parts[0].box.center.distanceTo(others[0].box.center) > 3) return;
      for (const p of parts) for (const q of others) if (near(p, q)) visit(p, { ...q, name: `${this.actors[b].name}.${q.name}`, actor: b }, SKIN);
    });
    for (const [i, k] of this.own) {
      const p = parts[i], q = parts[k];
      if (!near(p, q)) continue;
      // A contact with the own body is wanted.
      if (held.some((c) => [[p, q], [q, p]].some(([x, y]) => chain(c.limb) === chain(x.name) && chain(c.on) === chain(y.name)))) continue;
      visit(p, { ...q, self: true }, SKIN);
    }
  }

  #hits(a) {
    const hits = [];
    if (this.gone[a]) return hits;
    for (const { name, box } of this.parts[a]) {
      const low = lowest(box);
      if (low < -SLOP) hits.push({ part: name, box, with: 'floor', depth: -low, normal: V(0, 1, 0), slop: 0 });
    }
    this.#pairs(a, (p, q, slop) => {
      const hit = overlap(p.box, q.box);
      if (!hit) return;
      // Past the middle of a thin thing the shortest way out is on the far side. It goes back to the side it came from.
      const side = this.sides?.get(this.#key(a, p, q)), back = side && q.box.axes[side.axis].clone().multiplyScalar(side.sign);
      if (back && hit.normal.dot(back) < -0.1) Object.assign(hit, { normal: back, depth: depthAlong(p.box, q.box, back) });
      if (hit.depth > slop) hits.push({ part: p.name, box: p.box, with: q.name, other: q.box, self: q.self, actor: q.actor, slop: slop === SLOP ? 0 : slop * 0.9, ...hit });
    });
    return hits;
  }

  #key(a, p, q) {
    return ((a * 40 + p.i) * 40 + (q.prop ? 0 : 1 + (q.actor ?? a))) * 1000 + q.i;
  }

  // On which side of every near thing a part is now.
  #remember() {
    const old = this.sides, sides = new Map();
    this.actors.forEach((_, a) => {
      if (!this.solid[a]) return;
      this.#pairs(a, (p, q) => {
        let best = null;
        const d = V().subVectors(p.box.center, q.box.center);
        q.box.axes.forEach((normal, axis) => {
          const sign = Math.sign(d.dot(normal)) || 1, depth = depthAlong(p.box, q.box, normal.clone().multiplyScalar(sign));
          if (!best || depth < best.depth) best = { axis, sign, depth };
        });
        const key = this.#key(a, p, q), side = best.depth < 0.012 ? best : old?.get(key);
        if (side) sides.set(key, side);
      }, () => 0.1);
    });
    this.sides = sides;
  }

  // Pushes the parts out until nothing overlaps. Changes `state`.
  #solve(state, on) {
    for (let pass = 0; pass < 10; pass++) {
      let moved = false;
      this.actors.forEach((actor, a) => {
        if (!on[a]) return;
        const hits = this.#hits(a).sort((p, q) => (q.depth - q.slop) - (p.depth - p.slop));
        if (!hits.length) return;
        // A trunk that is in something else moves the whole body.
        const trunk = hits.find((h) => !h.self && isTrunk(h.part));
        if (trunk) trunk.normal.multiplyScalar((trunk.depth - trunk.slop) * (trunk.actor === undefined || !on[trunk.actor] ? 1 : 0.5)).toArray().forEach((x, i) => { state[a][i] += x; });
        else {
          const done = new Set();
          for (const h of hits) {
            const sides = [[h.part, h.box, h.other, h.normal]];
            if (h.self) sides.push([h.with, h.other, h.box, h.normal.clone().negate()]);
            const free = sides.filter(([part]) => !isTrunk(part));
            if (free.some(([part]) => done.has(endOf(part)))) continue;
            const moves = free.map(([part, box, other, normal]) => this.#move(a, part, box, other, normal, h.self));
            // The arm gives way to the leg. Two limbs of a kind share the way by how easily they move.
            const arms = free.some(([part]) => endOf(part).startsWith('hand'));
            const ease = free.map(([part], i) => (h.self && arms && endOf(part).startsWith('foot') ? 0 : moves[i].ease));
            const sum = ease.reduce((x, y) => x + y, 0);
            if (sum < 0.02) continue;
            const depth = (h.depth - h.slop) * (h.actor !== undefined && on[h.actor] ? 0.5 : 1);
            free.forEach(([part, , , normal], i) => {
              if (!ease[i]) return;
              done.add(endOf(part));
              const k = 3 + 4 * LIMBS.indexOf(endOf(part)), by = depth / sum;
              normal.toArray().forEach((x, j) => { state[a][k + j] += x * moves[i].end * by; });
              state[a][k + 3] += THREE.MathUtils.clamp(moves[i].swing * by, -0.15, 0.15);
            });
          }
          if (!done.size) return;
        }
        moved = true;
        this.#pose(state, this.actors.map((_, b) => b === a));
      });
      if (!moved) return;
    }
  }

  // How a point of a limb follows its end (hand or foot) and the swing of its joint (elbow or knee) along `normal`.
  #move(a, part, box, other, normal, self) {
    const end = endOf(part), bones = this.actors[a].rig.bones, fixed = self && this.fixed[a][LIMBS.indexOf(end)];
    const [root, joint, tip] = [bones[end].parent.parent, bones[end].parent, bones[end]].map((b) => b.getWorldPosition(V()));
    const middle = part.startsWith('forearm') || part.startsWith('shin'), upper = part.startsWith('arm') || part.startsWith('leg');
    if (!middle && !upper) return fixed ? { ease: 0, end: 0, swing: 0 } : { ease: 1, end: 1, swing: 0 };
    // Where on the bone the two boxes meet, from 0 at its upper end to 1 at its lower end.
    const [from, to] = upper ? [root, joint] : [joint, tip], wide = Math.min(box.half[0], box.half[2]);
    let sum = 0, along = 0;
    for (let i = 0; i <= 8; i++) {
      const p = from.clone().lerp(to, i / 8);
      let depth = other ? 0 : Math.max(0, wide - p.y);
      if (other) {
        const d = p.sub(other.center);
        if (other.axes.every((axis, j) => Math.abs(d.dot(axis)) < other.half[j] + wide)) depth = other.half.reduce((s, h, j) => s + h * Math.abs(other.axes[j].dot(normal)), 0) + wide - d.dot(normal);
      }
      sum += Math.max(0, depth);
      along += (Math.max(0, depth) * i) / 8;
    }
    const s = sum ? along / sum : 0.5;
    const axis = tip.clone().sub(root).normalize(), out = joint.clone().sub(root);
    out.addScaledVector(axis, -out.dot(axis));
    const radius = out.length();
    const follow = middle && !fixed ? s : 0;
    const turn = radius < 0.03 ? 0 : ((middle ? 1 - s : s) * axis.cross(out).dot(normal)) / radius;
    const ease = follow * follow + turn * turn;
    if (ease < 0.02 && !self) return { ease: 1, end: 1, swing: 0 };
    return { ease, end: follow, swing: radius < 0.03 ? 0 : turn / radius };
  }

  // Goes from one correction to another one in short steps and stays outside of everything on the way.
  #go(state, goal, on) {
    const way = Math.max(...state.map((list, a) => Math.max(...list.map((x, k) => Math.abs(goal[a][k] - x) * (k > 2 && (k - 3) % 4 === 3 ? 0.28 : 1)))));
    const steps = Math.min(30, Math.max(1, Math.ceil(way / STEP)));
    for (let s = 0; s < steps; s++) {
      state.forEach((list, a) => list.forEach((x, k) => { list[k] = x + (goal[a][k] - x) / (steps - s); }));
      this.#pose(state);
      this.#solve(state, on);
      this.#remember();
    }
  }

  // How many steps a frame needs: 0 when no two parts come near each other on their way, else none is longer than STEP.
  #steps(before) {
    let most = 0;
    this.actors.forEach((_, a) => {
      if (!this.solid[a]) return;
      if (this.parts[a].some((p) => lowest(p.box) < -SLOP)) most = Math.max(most, STEP);
      const old = before.parts[a];
      const way = (p, q) => {
        const was = old[p.i].box, other = (q.prop ? before.props[q.i] : before.parts[q.actor ?? a][q.i]).box;
        const [x, y, u, v] = [was, other, p.box, q.box].map((box) => box.center);
        return Math.hypot(u.x - x.x - v.x + y.x, u.y - x.y - v.y + y.y, u.z - x.z - v.z + y.z) + Math.max(turned(p.box, was), turned(q.box, other));
      };
      this.#pairs(a, (p, q) => {
        const by = way(p, q);
        if (by > most && overlap(grown(p.box, by), q.box)) most = by;
        else if (!most && overlap(p.box, q.box)) most = STEP;
      }, way);
    });
    return Math.min(200, Math.ceil(most / STEP));
  }

  #bake(back) {
    const count = Math.ceil(this.duration / DT) + 1;
    const time = (i) => Math.min(i * DT, this.duration);
    const zero = () => this.actors.map(() => new Array(SIZE).fill(0));
    const used = (state) => state.some((list) => list.some((x) => Math.abs(x) > 1e-5));
    const copy = (state) => state.map((list) => [...list]);
    const at = (t, state) => {
      this.stage(t);
      this.#start(t);
      this.solid.forEach((w, a) => { if (!w) state[a].fill(0); });
      this.#pose(state);
    };
    const on = () => this.solid.map((w) => w > 0);
    let state = zero(), frames;
    for (let round = 0; round < 2; round++) {
      frames = [];
      let before;
      for (let i = 0; i < count; i++) {
        at(time(i), state);
        const steps = before ? this.#steps(before) : 1;
        if (before && steps && !before.solved) {
          const now = [this.parts, this.obstacles];
          [this.parts, this.obstacles] = [before.parts, before.props];
          this.#remember();
          [this.parts, this.obstacles] = now;
        }
        for (let s = 1; s <= steps; s++) {
          if (before && steps > 1) at(time(i - 1) + ((time(i) - time(i - 1)) * s) / steps, state);
          const rest = Math.exp(-DT / RETURN / steps);
          this.#go(state, state.map((list) => list.map((x) => x * rest)), on());
        }
        if (!steps && used(state)) this.#go(state, state.map((list) => list.map((x) => x * Math.exp(-DT / RETURN))), on());
        frames.push(copy(state));
        before = { parts: [...this.parts], props: this.obstacles, solved: steps > 0 || used(state) };
      }
      // A loop begins with the corrections that it ended with.
      if (!this.loop || !used(state)) break;
    }
    // Soften the corrections in time, and go only as far towards the soft ones as nothing overlaps.
    const reach = Math.ceil((2.5 * SOFT) / DT);
    for (let round = 0; round < 3 && frames.some(used); round++) {
      const near = (i) => frames[this.loop ? (i + count - 1) % (count - 1) : THREE.MathUtils.clamp(i, 0, count - 1)];
      frames = frames.map((hard, i) => {
        const soft = zero();
        let sum = 0;
        for (let d = -reach; d <= reach; d++) {
          const w = Math.exp(-0.5 * ((d * DT) / SOFT) ** 2);
          sum += w;
          near(i + d).forEach((list, a) => list.forEach((x, k) => { soft[a][k] += w * x; }));
        }
        for (const list of soft) list.forEach((x, k) => { list[k] = x / sum; });
        if (!used(soft)) return hard;
        const now = copy(hard);
        at(time(i), now);
        this.sides = null;
        this.#remember();
        this.#go(now, soft, on());
        return now;
      });
    }
    this.sides = null;
    this.stage(back);
    return frames;
  }
}
