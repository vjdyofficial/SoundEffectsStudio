// Knob dials and side-panel section chips
(() => {
  const paint = el => {
    if (!el.classList?.contains('monosource_knob')) return;
    const min = +(el.min || 0), max = +(el.max || 100);
    el.parentElement.style.setProperty('--k', (el.value - min) / (max - min || 1));
  };
  const all = () => document.querySelectorAll('input.monosource_knob').forEach(paint);
  document.addEventListener('input', e => paint(e.target), true);
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(HTMLInputElement.prototype, 'value', { ...desc, set(v) { desc.set.call(this, v); paint(this); } });
  all();
  addEventListener('load', all);

  for (const panel of [document.getElementById('leftside'), document.getElementById('side')]) {
    const chips = document.createElement('div');
    chips.className = 'sfx-chips';
    panel.querySelectorAll('details').forEach(section => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.textContent = section.querySelector('summary .decktitle > span')?.textContent.trim() || 'Section';
      chip.onclick = () => { section.open = true; section.scrollIntoView({ block: 'start' }); };
      section.name = panel.id; section.open = !chips.childElementCount;
      section.style.scrollMarginTop = '40px';
      chips.append(chip);
    });
    panel.prepend(chips);
  }
})();
