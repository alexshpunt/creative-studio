// Chance that is the same at every render. Never use Math.random in a sound: then nobody can hear the same thing twice.

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * A stream of random numbers out of a seed (a number or a text). `r()` is 0..1, `r.between(a, b)` a number in between,
 * `r.pick(list)` one item. An instrument gets its own stream as `n.random`. This is mulberry32.
 */
export function random(seed) {
  let a = hash(String(seed));
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.between = (low, high) => low + (high - low) * next();
  next.pick = (list) => list[Math.floor(next() * list.length)];
  return next;
}
