document.addEventListener('DOMContentLoaded', async () => {
  'use strict';
  const { $, $$, api, cabinCard, observeReveals } = window.CC;
  const grid = $('[data-grid]');
  let cabins = [];
  try {
    cabins = await api('/api/cabins');
  } catch {
    grid.innerHTML = '<p>No pudimos cargar los alojamientos. Recarga la página.</p>';
    return;
  }
  const render = (kind) => {
    grid.innerHTML = cabins.filter((c) => kind === 'all' || c.kind === kind).map((c) => cabinCard(c)).join('');
    [...grid.children].forEach((el) => el.setAttribute('data-reveal', ''));
    observeReveals(grid);
  };
  render('all');
  $$('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    $$('[data-filter]').forEach((x) => { x.classList.toggle('is-active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    render(b.dataset.filter);
  }));
});
