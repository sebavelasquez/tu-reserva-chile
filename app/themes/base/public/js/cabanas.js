document.addEventListener('DOMContentLoaded', async () => {
  'use strict';
  const { $, $$, api, esc, cabinCard, observeReveals, KIND_PLURAL } = window.CC;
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
  // Filtros según los tipos de alojamiento que existan (sólo si hay más de uno)
  const kinds = [...new Set(cabins.map((c) => c.kind))];
  const bar = $('[data-filters]');
  if (bar && kinds.length > 1) {
    bar.innerHTML = '<button type="button" class="filter is-active" data-filter="all" aria-pressed="true">Todos</button>'
      + kinds.map((k) => `<button type="button" class="filter" data-filter="${esc(k)}" aria-pressed="false">${esc(KIND_PLURAL[k] || k)}</button>`).join('');
    bar.hidden = false;
  }
  render('all');
  $$('[data-filter]').forEach((b) => b.addEventListener('click', () => {
    $$('[data-filter]').forEach((x) => { x.classList.toggle('is-active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    render(b.dataset.filter);
  }));
});
