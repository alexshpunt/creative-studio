// Comments of the app around this page on a picture. The studio has the pins and the popup, and lies over this page.
// A place is a point of the picture in its units. It is gone when the picture no longer reaches it.

const LONGEST = 1600; // px of the picture for the agent

/** `current` gives { corner, zoom } of the view, `goTo` sets it, `shown` what the user sees: { view, hidden, only }, `paint` draws a view at once. */
export async function connect({ stage, picture, current, goTo, shown, paint }) {
  const isHere = new URLSearchParams(location.search).get('parts') === 'here'; // see look.js
  const { default: framePage } = await import(isHere ? '/studio/frame-page.js' : `${location.ancestorOrigins[0]}/common-ui/annotations/frame-page.js`);
  const reaches = ([x, y]) => { const [width, height] = picture()?.size ?? [-1, -1]; return x >= 0 && y >= 0 && x <= width && y <= height; };

  function placeOf(at) {
    const [x, y] = at.map(Math.round), { hidden, only, view } = shown(), name = `x ${x}, y ${y}`;
    const seen = only ? `, the layer ${only} alone` : hidden.length ? `, without the layers ${hidden.join(', ')}` : '';
    return { name, words: `${name} in the picture of ${picture().size.join(' × ')}${seen}`, at, view, only };
  }
  return framePage({
    spotOf({ at }) {
      if (!reaches(at)) return null;
      const { corner, zoom } = current();
      return { x: (at[0] - corner[0]) * zoom, y: (at[1] - corner[1]) * zoom, front: true, open: true };
    },
    bounds: () => null,
    under(x, y) {
      const { corner, zoom } = current(), at = [corner[0] + x / zoom, corner[1] + y / zoom];
      return reaches(at) ? placeOf(at) : null;
    },
    look: goTo,
    /** The whole picture. The view of the user comes back before the browser shows anything. */
    async photo({ at, only }) {
      const { size, layers } = picture(), zoom = Math.min(1.5, LONGEST / Math.max(...size)), [width, height] = size.map((side) => Math.round(side * zoom));
      await paint({ width, height, corner: [0, 0], zoom, only: layers.some(({ name }) => name === only) ? only : null });
      const sheet = new OffscreenCanvas(width, height);
      sheet.getContext('2d').drawImage(stage, 0, 0);
      await paint();
      return { picture: sheet.transferToImageBitmap(), spot: reaches(at) ? { x: at[0] / size[0], y: at[1] / size[1] } : null };
    },
    wheel: (event) => stage.dispatchEvent(event),
  });
}
