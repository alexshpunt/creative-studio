// What a surface does with light. A material is a set of plain numbers and colours, which `sculpt` and `locks` give to their shader; `lit()` paints with them.
//   color, shade, light    in half light, away from the light, towards it
//   wrap       how far the light reaches around, 0 stone .. 1 wax
//   glow, glowing    colour and strength of the light that comes through at the border of the shade: blood under skin
//   shine, shining, gloss    colour, strength and sharpness 0..1 of the highlight
//   rim, rimming     colour and strength of the light that bounces back from behind
//   fuzz       soft light on the edges: velvet, peach
//   metal      1 mirrors a room instead of being lit
import { shift } from 'llm-2d';

const material = (color, changes) => ({
  color, shade: shift(color, { light: -0.22, vivid: 1.05 }), light: shift(color, { light: 0.1, vivid: 0.9 }), wrap: 0.3, glow: color, glowing: 0,
  shine: '#ffffff', shining: 0, gloss: 0.4, rim: '#8fa4c8', rimming: 0.1, fuzz: 0, metal: 0, ...changes,
});

/** Each takes a colour and changes: `materials.satin('#9c2f5c', { shining: 0.8 })`. */
export const materials = {
  clay: (color, changes) => material(color, changes),
  skin: (color, changes) => material(color, {
    shade: shift(color, { light: -0.2, vivid: 1.5, turn: -14 }), light: shift(color, { light: 0.06, vivid: 0.75, turn: 8 }), wrap: 0.55,
    glow: shift(color, { light: -0.1, vivid: 2.1, turn: -22 }), glowing: 0.45, shine: '#fff2e4', shining: 0.16, gloss: 0.3, rim: shift(color, { light: -0.04, vivid: 1.5 }), rimming: 0.3, ...changes,
  }),
  cloth: (color, changes) => material(color, { shade: shift(color, { light: -0.16, vivid: 1.1 }), fuzz: 0.15, ...changes }),
  velvet: (color, changes) => material(color, { shade: shift(color, { light: -0.26 }), fuzz: 0.7, wrap: 0.1, ...changes }),
  satin: (color, changes) => material(color, { shade: shift(color, { light: -0.2, vivid: 0.95 }), light: shift(color, { light: 0.08, vivid: 1.05 }), shine: shift(color, { light: 0.22, vivid: 0.9 }), shining: 0.6, gloss: 0.32, ...changes }),
  enamel: (color, changes) => material(color, { shining: 0.9, gloss: 0.85, rimming: 0.25, ...changes }),
  wax: (color, changes) => material(color, { wrap: 0.8, glow: shift(color, { light: 0.05, vivid: 1.5 }), glowing: 0.6, shining: 0.35, gloss: 0.45, ...changes }),
  metal: (color, changes) => material(color, { shade: shift(color, { light: -0.32, vivid: 0.9, turn: -18 }), light: shift(color, { light: 0.14, vivid: 0.8, turn: 6 }), shine: shift(color, { light: 0.26, vivid: 0.4 }), shining: 0.8, gloss: 0.6, metal: 1, ...changes }),
};

/** Where the light comes from: x to the right, y down, z towards the eye. */
export const LIGHT = [0.45, -0.6, 0.75];

/** `lit(n, open)`: the material with the normal n, where `open` 0..1 is how much light gets there. Needs the values of a material and `lamp`. */
export const LIT = /* wgsl */ `
fn lit(n: vec3f, open: f32) -> vec3f {
  let l = normalize(lamp); let eye = vec3f(0, 0, 1); let facing = clamp(n.z, 0.0, 1.0);
  let k = clamp((dot(n, l) + wrap) / (1.0 + wrap), 0.0, 1.0) * open;
  var c = mixColor(mixColor(shade, color, smoothstep(0.0, 0.62, k)), light, smoothstep(0.6, 1.0, k));
  c = mixColor(c, glow, glowing * exp(-square((k - 0.3) / 0.2)));
  if (metal > 0.0) { // a room: a bright window where the light is, a dark horizon, a warm floor
    let r = reflect(-eye, n); let window = smoothstep(-0.1, 0.9, dot(r, l)); let floor_ = 0.45 * smoothstep(0.25, 0.9, r.y);
    let t = clamp(0.3 + 0.75 * window + floor_ - 0.55 * exp(-square((r.y - 0.12) / 0.2)), 0.0, 1.0) * mix(0.6, 1.0, open);
    c = mixColor(c, mixColor(mixColor(shade, color, smoothstep(0.0, 0.5, t)), light, smoothstep(0.5, 1.0, t)), metal);
  }
  let edge = square(1.0 - facing);
  c = mixColor(c, rim, rimming * edge * smoothstep(0.1, 0.9, dot(n, normalize(vec3f(-l.xy, 0.15)))) * 2.0);
  c = mixColor(c, light, fuzz * edge * (0.4 + 0.6 * k));
  let glint = shining * open * pow(max(dot(n, normalize(l + eye)), 0.0), exp2(1.0 + 8.0 * gloss));
  return 1.0 - (1.0 - c) * (1.0 - shine * clamp(glint, 0.0, 1.0));
}`;
