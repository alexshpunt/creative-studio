// The ruler and the lanes share the time scale of the work, including empty intervals.
export function timeline(panel, duration, seek) {
  const percent = t => (100 * t / duration) + '%';
  function strip(className, select) {
    const el = document.createElement('div');
    el.className = className;
    el.onpointerdown = e => {
      if (e.button !== 0 || !seek) return;
      const rect = el.getBoundingClientRect();
      select?.();
      const scrub = p => seek(duration * Math.min(1, Math.max(0, (p.clientX - rect.left) / rect.width)));
      el.setPointerCapture(e.pointerId);
      el.onpointermove = scrub;
      el.onlostpointercapture = () => { el.onpointermove = null; };
      scrub(e);
    };
    return el;
  }
  const ruler = strip('cs-scale');
  ruler.title = 'Drag to seek';
  const ticks = new ResizeObserver(() => {
    const width = ruler.clientWidth;
    if (!width) return;
    const min = duration * 54 / width;
    const base = 10 ** Math.floor(Math.log10(min));
    const step = [1, 2, 5, 10].find(n => n * base >= min) * base;
    panel.style.setProperty('--cs-unit', percent(step));
    ruler.replaceChildren();
    for (let t = 0; t < duration; t += step) {
      if ((duration - t) * width / duration < 36) break;
      const label = document.createElement('span');
      label.style.left = percent(t);
      label.textContent = Number(t.toPrecision(6)) + 's';
      ruler.append(label);
    }
  });
  ticks.observe(ruler);
  function lane(item, select) {
    const el = strip('cs-lane', select);
    const { name, start, end, tracks, keys = [] } = item;
    el.title = name + ' · ' + start + '–' + end + ' s';
    function mark(kind, a, b) {
      const part = document.createElement('span');
      part.className = 'cs-' + kind;
      part.style.left = percent(a);
      if (b != null) part.style.width = percent(b - a);
      el.append(part);
      return part;
    }
    if (tracks) {
      if (start <= end) mark('span', start, end);
      for (const track of tracks) {
        const cue = mark('cue', track.start, track.end);
        if (tracks.length === 1) cue.textContent = track.name;
        el.title += '\n' + track.name + ' · ' + track.start + '–' + track.end + ' s';
      }
    } else {
      mark('cue', start, end);
      for (const t of keys) mark('key', t);
    }
    return el;
  }
  return {
    ruler, lane,
    time(seconds) { panel.style.setProperty('--cs-time', percent(seconds)); },
    destroy() { ticks.disconnect(); },
  };
}
