import { animation, follow } from 'llm-motion';

const route = 'M52 136C135 231 284 92 369 82C492 68 420 237 332 163C252 96 385 24 490 76S622 109 708 45';

function ease(t) {
  const u = Math.max(0, Math.min(1, t));
  return u ** 3 * (10 - 15 * u + 6 * u ** 2);
}
const progress = time => ease(time / 4);

export default animation({
  width: 760, height: 278, duration: 4,
  svg: `
    <defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="#fdf1db"/><stop offset="1" stop-color="#ffdaa9"/></linearGradient>
    <path id="cloud" d="M0 0q1-12 21-12a22 22 0 0 1 43-3Q85-18 88 0Z" fill="#fffaf0"/>
    </defs>
    <rect id="background" width="760" height="278" fill="url(#sky)"/>
    <circle id="sun" cx="613" cy="128" r="65" fill="#ff9662"/>
    <g id="clouds">
      <use id="near" href="#cloud" x="92" y="71"/>
      <use id="far" href="#cloud" x="623" y="149"/>
      <use id="small" href="#cloud" transform="translate(480 86) scale(.6)"/>
    </g>
    <g id="hills">
    <path d="M0 230Q80 170 200 227T425 223Q550 148 665 194T760 158V278H0" fill="#d79470"/>
    <path d="M0 183Q65 174 145 227T350 240Q460 192 570 222T760 204V278H0" fill="#76637a"/>
    <path d="M0 234Q63 210 198 252T458 260Q544 244 600 251T760 218V278H0" fill="#323c56"/>
    </g>
    <path id="path" d="${route}" fill="none" stroke="#984b3f" stroke-linecap="round" stroke-width="2.6" stroke-dasharray="6 7"/>
    <path id="trail" d="${route}" fill="none" stroke="#fffdf4" stroke-linecap="round" stroke-width="4" pathLength="1"/>
    <g id="plane" stroke-linejoin="round" stroke="#783431" stroke-width="1.25">
    <path id="wing" d="M-25-18L34 0L-16 5Z" fill="#fffdf8"/><path d="M-16 5L34 0L-13 20Z" fill="#d64c37"/>
    <path d="M-13 20L-5 10L34 0Z" fill="#852e2e"/><path id="fold" d="M-25 16L-8 0L34 0Z" fill="#ff6643"/>
    </g>
  `,
  layers: {
    background: { name: 'Sky' },
    sun: { name: 'Sun', tracks: [
      { id: 'height', name: 'Rise and fall', keys: [0, 2, 4] },
      { id: 'light', name: 'Dim and brighten', start: 1, end: 3, keys: [1, 2.5, 3] },
    ] },
    clouds: { name: 'Clouds' },
    near: { name: 'Near' }, far: { name: 'Far' },
    small: { name: 'Wisp', start: 1, end: 3 },
    hills: { name: 'Hills' },
    path: { name: 'Route' },
    trail: { name: 'Trail', tracks: [
      { id: 'draw', name: 'Draw trail', keys: [0, 4] },
    ] },
    plane: { name: 'Plane', tracks: [
      { id: 'flight', name: 'Follow path', keys: [0, 4] },
      { id: 'turn', name: 'Turn', keys: [0, 4] },
    ] },
    wing: { name: 'Wing' }, fold: { name: 'Fold' },
  },
  tracks: {
    plane: { transform: follow(route, progress) },
    trail: { 'stroke-dasharray': (time) => `${progress(time)} 1` },
    sun: {
      cy: time => 152 - 40 * ease(time / 2) + 16 * ease((time - 2) / 2),
      opacity: time => 1 - .35 * ease((time - 1) / 1.5) + .35 * ease((time - 2.5) / .5),
    },
  },
});
