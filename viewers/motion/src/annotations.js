// The pin is a point in SVG units at one time, independent of the size of the window.
export async function connect({ clip, time, playing, go, wheel, marked, open }) {
  const here = new URLSearchParams(location.search).get('parts') === 'here';
  const { default: framePage } = await import(here ? '/studio/frame-page.js' : `${location.ancestorOrigins[0]}/common-ui/annotations/frame-page.js`);
  const inside = ({ x, y }) => x >= 0 && y >= 0 && x <= clip().width && y <= clip().height;
  return framePage({
    marked, open,
    under(left, top) {
      if (!clip()) return null;
      const { x, y } = new DOMPoint(left, top).matrixTransform(clip().root.getScreenCTM().inverse());
      if (!inside({ x, y })) return null;
      const name = `${time().toFixed(3)} s, x ${Math.round(x)}, y ${Math.round(y)}`;
      return { x, y, time: time(), name, words: `${name} in the ${clip().width} × ${clip().height} animation` };
    },
    spotOf(place) {
      if (!clip() || playing() || time() !== place.time || !inside(place)) return null;
      const { x, y } = new DOMPoint(place.x, place.y).matrixTransform(clip().root.getScreenCTM());
      const bounds = document.getElementById('stage').getBoundingClientRect();
      if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return null;
      return { x, y, front: true, open: true };
    },
    look: (place) => go(place.time),
    bounds: () => null,
    wheel,
    async photo(place) {
      const { width, height, root, seek, duration } = clip();
      if (place.time > duration || !inside(place)) return null;
      // Serialize the requested frame, then restore the screen before the browser paints.
      let svg;
      try {
        seek(place.time);
        svg = new XMLSerializer().serializeToString(root);
      } finally {
        seek(time());
      }
      const image = new Image();
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
      await image.decode();
      const scale = 1600 / Math.max(width, height);
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return { picture: canvas.transferToImageBitmap(), spot: { x: place.x / width, y: place.y / height } };
    },
  });
}
