// Dial drawing and up/down dragging for input.monosource_knob
(() => {
  const range = el => [+(el.min || 0), +(el.max || 100)];
  const paint = el => {
    if (!el.matches?.('input.monosource_knob')) return;
    const [min, max] = range(el);
    el.parentElement.style.setProperty('--k', (el.value - min) / (max - min || 1));
  };
  const send = (el, type) => el.dispatchEvent(new Event(type, { bubbles: true }));

  // values set from code (reset, presets)
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(HTMLInputElement.prototype, 'value', { ...desc, set(v) { desc.set.call(this, v); paint(this); } });
  document.addEventListener('input', e => paint(e.target), true);

  document.querySelectorAll('input.monosource_knob').forEach(el => {
    el.parentElement.classList.add('sfx-knob');
    paint(el);
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0 || el.disabled) return;
      e.preventDefault();
      el.focus();
      el.setPointerCapture(e.pointerId);
      const [min, max] = range(el), startY = e.clientY, start = +el.value;
      const move = m => {
        const before = el.value;
        el.value = start + (startY - m.clientY) / 150 * (max - min);
        if (el.value !== before) send(el, 'input');
      };
      const stop = () => {
        el.removeEventListener('pointermove', move);
        el.removeEventListener('lostpointercapture', stop);
        if (+el.value !== start) send(el, 'change');
      };
      el.addEventListener('pointermove', move);
      el.addEventListener('lostpointercapture', stop);
    });
  });
  addEventListener('load', () => document.querySelectorAll('input.monosource_knob').forEach(paint));
})();
