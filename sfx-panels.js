// Collapsible side-panel sections. Elements stay where they are, so IDs and listeners keep working.
document.querySelectorAll('span.decktitle:not(.decksub)').forEach(head => {
  if (!head.querySelector(':scope > img')) return;
  head.classList.add('sfx-head');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'sfx-chevron';
  btn.setAttribute('aria-expanded', 'true');
  btn.setAttribute('aria-label', 'Show or hide section');
  head.append(btn);
  btn.addEventListener('click', () => {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', open);
    for (let el = head.nextElementSibling; el && !el.matches('.sfx-head'); el = el.nextElementSibling)
      el.classList.toggle('sfx-collapsed', !open);
  });
});
