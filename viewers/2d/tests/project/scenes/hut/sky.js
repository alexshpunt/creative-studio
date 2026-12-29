export default (art) => art.shader('sky', {
  values: { top: '#27406b', low: '#e9b08a' },
  code: 'fn paint(p: vec2f) -> vec4f { return vec4f(mix(top, low, clamp(p.y / 400.0, 0.0, 1.0)), 1.0); }',
});
