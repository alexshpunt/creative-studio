import { css } from 'llm-2d';

export default (art) => art.draw('moon', (c) => {
  c.fillStyle = css('#fff3d0');
  c.arc(620, 110, 32, 0, 2 * Math.PI);
  c.fill();
});
