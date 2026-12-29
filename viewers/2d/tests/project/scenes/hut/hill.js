import { css, shape } from 'llm-2d';

export default (art) => art.draw('hill', (c) => {
  c.fillStyle = css('#2f4a3c');
  c.fill(shape([[-20, 400], [260, 350], [560, 340], [820, 390], [820, 520], [-20, 520]]));
});
