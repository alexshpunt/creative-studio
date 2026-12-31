import { inspector } from '/shared/inspector.js';

// The stage and a comment picture must hide the same paint, including unnamed siblings.
export function hideLayers(root, { hidden = [], solo }, hide) {
  if (!solo) {
    for (const id of hidden) {
      const node = root.getElementById(id);
      if (node) hide(node);
    }
    return;
  }
  for (let node = root.getElementById(solo); node && node !== root; node = node.parentElement) {
    for (const other of node.parentElement.children) {
      if (other !== node && other instanceof SVGGraphicsElement && !other.matches('defs,symbol')) hide(other);
    }
  }
}

export function stage({ pause, seek, embedded, comment, changed }) {
  const view = document.getElementById('stage'), art = document.getElementById('art');
  const box = document.getElementById('box'), panel = document.getElementById('layers');
  const nodes = new Map();
  let mag = 1, x = 0, y = 0;
  const ui = inspector({
    panel, bar: document.querySelector('footer'),
    onFit: fit, onFrame: frame, onZoom: zoom, onSeek: seek,
    onSelect: () => { pause(); highlight(); },
    onVisibility: visibility,
    onComment: embedded ? active => {
      pause();
      view.classList.toggle('commenting', active);
    } : undefined,
  });

  const layersAtClick = () => ({ hidden: ui.hidden, solo: ui.soloed });
  function visibility() {
    for (const node of art.querySelectorAll('.cs-off')) node.classList.remove('cs-off');
    hideLayers(art.firstChild, layersAtClick(), node => node.classList.add('cs-off'));
    highlight();
  }
  function highlight() {
    const node = nodes.get(ui.selected);
    box.hidden = true;
    if (!node || !ui.visible(ui.selected)) return;
    const b = node.getBoundingClientRect(), r = view.getBoundingClientRect();
    const sheet = art.getBoundingClientRect();
    const left = Math.max(b.left, sheet.left), top = Math.max(b.top, sheet.top);
    const width = Math.min(b.right, sheet.right) - left, height = Math.min(b.bottom, sheet.bottom) - top;
    if (width <= 0 || height <= 0) return;
    Object.assign(box.style, { left: left - r.left + 'px', top: top - r.top + 'px',
      width: width + 'px', height: height + 'px' });
    box.hidden = false;
  }
  function transform() {
    art.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + mag + ')';
    ui.zoom(mag * 100);
    highlight();
    changed();
  }
  function zoom(factor, px = 0, py = 0) {
    const next = Math.min(32, Math.max(.25, mag * factor));
    x = px + (x - px) * next / mag;
    y = py + (y - py) * next / mag;
    mag = next;
    transform();
  }
  function fit() {
    mag = 1;
    x = y = 0;
    transform();
  }
  function frame() {
    if (box.hidden) return;
    const b = box.getBoundingClientRect(), r = view.getBoundingClientRect();
    x += r.left + r.width / 2 - b.left - b.width / 2;
    y += r.top + r.height / 2 - b.top - b.height / 2;
    zoom(.8 * Math.min(r.width / b.width, r.height / b.height));
  }
  function wheel(e) {
    e.preventDefault();
    const r = view.getBoundingClientRect();
    zoom(Math.exp(-e.deltaY * .0015), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2);
  }
  view.onwheel = wheel;
  view.onpointerdown = e => {
    if (e.button > 1 || !e.isPrimary) return;
    const sx = x, sy = y;
    let dragged = false, hit = e.target;
    while (hit !== view && nodes.get(hit.id) !== hit) hit = hit.parentElement;
    view.setPointerCapture(e.pointerId);
    view.onpointermove = p => {
      const dx = p.clientX - e.clientX, dy = p.clientY - e.clientY;
      if (Math.hypot(dx, dy) > 3) dragged = true;
      if (dragged) { x = sx + dx; y = sy + dy; transform(); }
    };
    view.onpointerup = () => {
      if (dragged || e.button !== 0) return;
      if (ui.commenting) { pause(); comment(e.clientX, e.clientY); }
      else ui.select(hit === view ? null : hit.id);
    };
    view.onlostpointercapture = () => { view.onpointermove = view.onpointerup = null; };
  };
  new ResizeObserver(() => { highlight(); changed(); }).observe(view);
  return {
    wheel, layersAtClick,
    show(t) { ui.time(t); highlight(); },
    load({ root, width, height, layers = [], duration }, same) {
      nodes.clear();
      function add(layer) {
        nodes.set(layer.id, root.getElementById(layer.id));
        layer.children?.forEach(add);
      }
      layers.forEach(add);
      art.replaceChildren(root);
      art.style.setProperty('--ratio', width / height);
      panel.hidden = !layers.length;
      const previous = same ? { selected: ui.selected, trackId: ui.trackId, ...layersAtClick() } : {};
      ui.load({ layers, duration, ...previous });
      if (!same) fit();
      visibility();
    },
  };
}
