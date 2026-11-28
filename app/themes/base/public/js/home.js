document.addEventListener('DOMContentLoaded', async () => {
  'use strict';
  const { $, api, cabinCard, clp, initHScroll, observeReveals } = window.CC;

  const list = $('[data-cabins-list]');
  try {
    const cabins = await api('/api/cabins');
    list.innerHTML = cabins.map((c) => cabinCard(c)).join('');
  } catch {
    list.innerHTML = '<p class="container">No pudimos cargar los alojamientos. <a href="/cabanas">Ver cabañas</a></p>';
  }
  initHScroll($('[data-hscroll]'));

  try {
    const extras = await api('/api/extras');
    const today = window.CC.todayStr();
    const promo = extras.find((e) => e.is_promo && (!e.valid_to || e.valid_to >= today)); // sólo promos vigentes
    if (promo) {
      const box = $('[data-promo]');
      $('[data-promo-title]', box).textContent = promo.name.replace(/^Promo:\s*/i, '');
      $('[data-promo-desc]', box).textContent = promo.description;
      $('[data-promo-price]', box).textContent = clp(promo.price);
      $('[data-promo-compare]', box).textContent = promo.compare_price ? clp(promo.compare_price) : '';
      const pimg = $('[data-promo-img]', box);
      if (promo.image) { pimg.src = promo.image; pimg.hidden = false; }
      box.hidden = false;
      observeReveals(box);
    }
  } catch { /* sin promo */ }
});
