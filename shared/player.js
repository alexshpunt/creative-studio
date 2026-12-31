// Both animation viewers use the same timeline. The viewer owns its time and draws the frame.
const $ = (id) => document.getElementById(id);
const ICON = { play: 'M4 2l10 6-10 6z', pause: 'M3 2h4v12H3zM9 2h4v12H9z' };

export function player(setRate) {
  document.querySelector('footer').innerHTML = `
  <div class="button-plate"><button id="play" class="main-cell" title="Play or pause (Space)" aria-label="Play or pause"></button></div>
  <output id="clock" class="clock"></output>
  <div id="track" class="film-track"><input id="time" class="slider" type="range" min="0" max="1" step="any" value="0" aria-label="Time" title="Step a frame with ← and →"><div id="marks" class="film-marks"></div></div>
  <div id="speeds" class="button-plate" role="group" aria-label="Playback speed"></div>
`;
  for (const r of [0.1, 0.25, 0.5, 1]) {
    const b = document.createElement('button');
    b.textContent = `${r}×`;
    b.title = `Play at ${r}× speed`;
    b.dataset.rate = r;
    b.onclick = () => setRate(r);
    $('speeds').append(b);
  }
}

export function playIcon(playing) {
  $('play').innerHTML = `<svg viewBox="0 0 16 16"><path d="${ICON[playing ? 'pause' : 'play']}"/></svg>`;
}
export function speed(rate) {
  for (const b of $('speeds').children) b.setAttribute('aria-pressed', Number(b.dataset.rate) === rate);
}
export function clock(time, duration) {
  $('time').value = time / duration;
  $('time').style.setProperty('--at', `calc(8px + (100% - 16px) * ${$('time').value})`); // the place of its thumb
  $('clock').textContent = `${time.toFixed(2)} / ${duration.toFixed(2)} s`;
}

// The frames with comments on the slider, as on a film in Agent Runner.
export function markFrames(marks, duration, go) {
  const frames = Map.groupBy(marks.filter(({ place }) => place.time <= duration), ({ place }) => place.time);
  const moments = [...frames.keys()].sort((a, b) => a - b);
  $('marks').replaceChildren(...moments.map((time) => {
    const b = document.createElement('button'), list = frames.get(time);
    b.className = list.every(({ sent }) => sent) ? 'sent' : '';
    b.style.left = `calc(8px + (100% - 16px) * ${time / duration})`;
    b.title = `${time.toFixed(2)} s: ${list.length} annotation${list.length > 1 ? 's' : ''} ([ and ])`;
    b.setAttribute('aria-label', b.title);
    b.onclick = () => go(time);
    return b;
  }));
  return moments;
}
