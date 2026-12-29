import { spline } from 'llm-2d';

/** A gliding gull seen from afar. `span` is its width, `bank` its tilt in degrees, `lift` 0..1 how high the wings are raised. */
export function gull(brush, [x, y], { span, bank = 0, lift = 0.5, color, tip }) {
  const angle = (bank * Math.PI) / 180, half = span / 2;
  const place = ([px, py]) => [x + px * Math.cos(angle) - py * Math.sin(angle), y + px * Math.sin(angle) + py * Math.cos(angle)];
  for (const side of [-1, 1]) {
    const wing = [[0, 0], [side * half * 0.42, -half * (0.18 + 0.34 * lift)], [side * half, -half * 0.12 * lift + half * 0.06]];
    brush(spline(wing.map(place), span / 24), { width: span * 0.075, color, end: tip, pressure: (u) => 1 - 0.85 * u, dry: 0, texture: 0.03 });
  }
  brush([[-span * 0.02, -span * 0.02], [span * 0.03, span * 0.09]].map(place), { width: span * 0.075, color, pressure: 'leaf', dry: 0, texture: 0.03 });
}
