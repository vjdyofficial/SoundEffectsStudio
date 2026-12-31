// Keeps the filled part of each range slider in step with its value
(() => {
  const paint = el => {
    if (el.type !== 'range') return;
    const min = +(el.min || 0), max = +(el.max || 100);
    el.style.setProperty('--p', `${((el.value - min) / (max - min || 1)) * 100}%`);
  };
  const paintAll = root => root.querySelectorAll('input[type="range"]').forEach(paint);

  // dragging and keyboard
  document.addEventListener('input', e => e.target.matches?.('input') && paint(e.target), true);

  // values set from code (reset, presets, loading edits)
  const proto = HTMLInputElement.prototype, desc = Object.getOwnPropertyDescriptor(proto, 'value');
  Object.defineProperty(proto, 'value', { ...desc, set(v) { desc.set.call(this, v); paint(this); } });

  // sliders added later
  new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => {
    if (n.nodeType !== 1) return;
    if (n.matches('input')) paint(n); else paintAll(n);
  }))).observe(document.documentElement, { childList: true, subtree: true });

  paintAll(document);
})();
