import { css, shape } from 'llm-2d';

export default (art) => art.draw('hut', (c) => {
  const fill = (color, points) => { c.fillStyle = css(color); c.fill(shape(points)); };
  fill('#8a6a55', [[340, 350], [340, 270], [460, 270], [460, 350]]);
  fill('#4d3440', [[320, 275], [400, 210], [480, 275]]);
  fill('#ffd27a', [[385, 325], [385, 295], [415, 295], [415, 325]]);
});
