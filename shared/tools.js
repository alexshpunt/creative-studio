const icons = {
  eye: '<path d="M1 8Q8-2 15 8Q8 18 1 8Z"/><circle cx="8" cy="8" r="2"/>',
  audio: '<path d="M2 6h3l4-3v10l-4-3H2zM12 5q3 3 0 6"/>',
  solo: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2" fill="currentColor"/>',
  toggle: '<path d="m6 4 4 4-4 4"/>',
  minus: '<path d="M3 8h10"/>', plus: '<path d="M3 8h10M8 3v10"/>',
  fit: '<path d="M2 6V2h4m4 0h4v4m0 4v4h-4m-4 0H2v-4M5 6h6v4H5z"/>',
  frame: '<circle cx="8" cy="8" r="4.5"/><path d="M8 1v3m0 8v3M1 8h3m8 0h3"/>',
  comment: '<path d="M2 3h12v8H8l-4 3v-3H2z"/>',
};

export function element(tag, name, label = '') {
  const el = document.createElement(tag);
  el.className = 'cs-' + name;
  el.textContent = label;
  return el;
}
export function describe(el, title) {
  el.title = title;
  el.setAttribute('aria-label', title);
}
export function tool(name, title, action, icon = name) {
  const el = element('button', name);
  el.type = 'button';
  describe(el, title);
  el.onclick = action;
  if (icons[icon]) {
    const slash = name === 'eye' ? '<path class="cs-slash" d="M2 2l12 12"/>' : '';
    el.innerHTML = '<svg viewBox="0 0 16 16">' + icons[icon] + slash + '</svg>';
  }
  return el;
}

export function toolbar({ bar, onFit, onZoom, onFrame, onComment }, selection) {
  const path = element('span', 'path'), tools = element('div', 'tools');
  const mag = element('span', 'mag', '100%');
  const frame = tool('frame', 'Frame selection (F)', () => onFrame(selection()));
  const comment = tool('comment', 'Comment', () => {
    const active = comment.getAttribute('aria-pressed') !== 'true';
    comment.setAttribute('aria-pressed', active);
    describe(comment, active ? 'Return to selection (Escape)' : 'Comment');
    onComment(active);
  });
  comment.setAttribute('aria-pressed', false);
  if (onZoom) tools.append(tool('minus', 'Zoom out (−)', () => onZoom(.8)), mag,
    tool('plus', 'Zoom in (+)', () => onZoom(1.25)));
  if (onFrame) tools.append(frame);
  if (onFit) tools.append(tool('fit', 'Fit scene (0)', () => onFit()));
  if (onComment) tools.append(comment);
  bar.append(path, tools);
  return {
    comment, frame,
    get commenting() { return comment.getAttribute('aria-pressed') === 'true'; },
    update(title, canFrame) {
      if (path.title !== title) path.textContent = path.title = title;
      frame.disabled = !canFrame;
    },
    zoom(percent) { mag.textContent = Math.round(percent) + '%'; },
    destroy() { tools.remove(); path.remove(); },
  };
}
