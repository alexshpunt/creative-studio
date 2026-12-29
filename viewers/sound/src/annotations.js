// Comments of the app around this page on a sound. The studio has the pins, the bands and the popup, and lies over this page.
// A place is a lane and a moment (`from`) or a part (`from`, `to`) in seconds. It is gone when the track is gone or the sound ends before it.

const SHORTEST = 0.05; // seconds of a part
const PIN = 26; // px from the top of the lane down to the point of the pin, as in Agent Runner
const LABELS = { spectrum: 'Spectrum', mix: 'Mix' };

const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
const short = (x) => Number(x.toFixed(3));
const clock = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;

/** `piece`, `view` and `silent` give what the page shows now, `timeAt` the time under an x of the window. `paint` draws another view at once,
 *  or that of the user, `look` goes to one, and `open` gets the place of the open comment. */
export async function connect({ lanes, piece, view, silent, timeAt, paint, look, open }) {
  const isHere = new URLSearchParams(location.search).get('parts') === 'here'; // see look.js
  const { default: framePage } = await import(isHere ? '/studio/frame-page.js' : `${location.ancestorOrigins[0]}/common-ui/annotations/frame-page.js`);
  const rows = () => [...lanes.querySelectorAll('.lane')];
  const kindOf = (row) => ['spectrum', 'mix', 'track'].find((kind) => row.classList.contains(kind));
  const rowOf = ({ lane, track }) => rows().find((row) => row.classList.contains(lane) && (lane !== 'track' || row.querySelector('span').textContent === track));

  function placeOf(lane, track, from, to) {
    const { seconds, bpm, beat } = piece(), quiet = silent();
    const range = (one) => (to === undefined ? one(from) : `${one(from)}–${one(to)}`);
    const what = lane === 'track' ? `the track "${track}"` : lane === 'mix' ? 'the mix' : 'the spectrum of the mix';
    return {
      name: `${LABELS[lane] ?? track}, ${range(clock)}`,
      words: `${what} at ${range(short)} s${bpm ? ` (beats ${range((t) => short(t / beat))} from the start)` : ''}, of ${short(seconds)} s${quiet.length ? `. The user does not hear the tracks ${quiet.join(', ')}` : ''}`,
      lane, track, from, to, view: view(),
    };
  }
  /** In a lane, the place of a press and of where it ends. */
  function placeIn(row, from, to) {
    const lane = kindOf(row), [low, high] = to === undefined ? [from] : [Math.min(from, to), Math.max(from, to)];
    return placeOf(lane, lane === 'track' ? row.querySelector('span').textContent : undefined, low, high === undefined ? undefined : Math.min(piece().seconds, Math.max(high, low + SHORTEST)));
  }
  function dragged({ lane, track, from, to }, edge, time) {
    const { seconds } = piece(), wide = to === undefined ? 0 : to - from;
    if (edge === 'from') return placeOf(lane, track, Math.max(0, Math.min(time, to - SHORTEST)), to);
    if (edge === 'to') return placeOf(lane, track, from, Math.min(seconds, Math.max(time, from + SHORTEST)));
    const start = clamp(time, 0, seconds - wide);
    return placeOf(lane, track, start, wide ? start + wide : undefined);
  }

  function spotOf(place) {
    const row = rowOf(place), { from, to } = place;
    if (!row || from > piece().seconds) return null;
    const box = row.querySelector('.draw').getBoundingClientRect(), room = lanes.getBoundingClientRect(), shown = view();
    const x = (time) => box.left + ((time - shown.from) / (shown.to - shown.from)) * box.width;
    const left = x(from), right = x(Math.min(to ?? from, piece().seconds)), moment = to === undefined;
    const top = Math.max(box.top, room.top + rows()[0].offsetHeight), bottom = Math.min(box.bottom, room.bottom); // the ruler stays over the lanes
    const seen = bottom > top && right >= box.left && left <= box.right;
    return {
      x: left, y: top + PIN, front: seen && left >= box.left && bottom - top >= PIN, open: true,
      band: seen ? { left: Math.max(left, box.left), right: Math.min(right, box.right), top, bottom, moment, cut: [left < box.left && 'from', right > box.right && 'to'].filter(Boolean).join(' ') } : null,
    };
  }

  /** All lanes with their names, also those that the user has to scroll to, and the band of the place. */
  function picture(place) {
    const scale = devicePixelRatio, width = lanes.firstChild.clientWidth, height = rows().reduce((sum, row) => sum + row.offsetHeight, 0);
    const sheet = new OffscreenCanvas(Math.round(width * scale), Math.round(height * scale)), pen = sheet.getContext('2d'), style = getComputedStyle(document.body);
    const color = (name) => style.getPropertyValue(`--${name}`), found = rowOf(place), { from, to } = place;
    let y = 0, spot = null;
    pen.scale(scale, scale);
    pen.fillStyle = getComputedStyle(lanes.querySelector('.ruler')).backgroundColor;
    pen.fillRect(0, 0, width, height);
    pen.textBaseline = 'middle';
    for (const row of rows()) {
      const [head, box] = row.children, tall = row.offsetHeight, left = head.offsetWidth;
      pen.font = `${style.fontSize} ${style.fontFamily}`;
      pen.fillStyle = style.color;
      pen.fillText(head.querySelector('span').textContent, 16, y + tall / 2, left - 60);
      pen.font = `11px ${style.fontFamily}`;
      for (const mark of head.querySelectorAll('i')) pen.fillText(mark.textContent, left - 30, y + mark.offsetTop);
      pen.globalAlpha = row.hasAttribute('data-silent') ? 0.3 : 1;
      pen.drawImage(box.firstChild, left, y, box.offsetWidth, tall);
      pen.globalAlpha = 1;
      if (row === found) {
        const { from: start, to: end } = place.view, x = (time) => clamp(left + ((time - start) / (end - start)) * box.offsetWidth, left, width);
        pen.fillStyle = '#2b6fd62e';
        if (to !== undefined) pen.fillRect(x(from), y, x(to) - x(from), tall);
        for (const time of to === undefined ? [from] : [from, to]) {
          pen.fillStyle = '#fffc';
          pen.fillRect(x(time) - 2, y, 4, tall);
          pen.fillStyle = '#2b6fd6';
          pen.fillRect(x(time) - 1, y, 2, tall);
        }
        spot = { x: x(from) / width, y: (y + PIN) / height };
      }
      y += tall;
      pen.fillStyle = color('grid');
      pen.fillRect(0, y - 1, width, 1);
    }
    return { picture: sheet.transferToImageBitmap(), spot };
  }

  const page = framePage({
    spotOf,
    bounds: () => null,
    under(x, y, change) {
      if (change) return dragged(change.place, change.edge, timeAt(x));
      const row = rows().slice(1).find((each) => { const { top, bottom } = each.getBoundingClientRect(); return y >= top && y < bottom; });
      return row ? placeIn(row, timeAt(x)) : null;
    },
    look(place) {
      look(place.view.from, place.view.to);
      rowOf(place)?.scrollIntoView({ block: 'nearest' });
    },
    /** What the user saw, drawn again. The view of the user comes back before the browser shows anything. */
    async photo(place) {
      paint(place.view);
      const seen = picture(place);
      paint();
      return seen;
    },
    open,
    wheel(event) { if (lanes.dispatchEvent(event)) lanes.scrollTop += event.deltaY; },
  });
  return { ...page, placeIn };
}
