document.addEventListener('DOMContentLoaded', async () => {
  'use strict';
  const { $, api, esc, clp, bindSearch, lightbox, cabinCard, ICON, todayStr, addDays, observeReveals } = window.CC;
  const slug = document.querySelector('meta[name="cabin-slug"]').content;
  const qs = new URLSearchParams(location.search);
  if (qs.get('from') === 'reservar') {
    const back = $('[data-back]');
    const p = new URLSearchParams();
    ['checkIn', 'checkOut', 'guests'].forEach((k) => { if (qs.get(k)) p.set(k, qs.get(k)); });
    back.href = `/reservar?${p}`;
    back.hidden = false;
  }
  const set = (k, v) => { const el = $(`[data-c="${k}"]`); if (el) el.textContent = v; };

  let cabin;
  let cfg;
  try {
    [cabin, cfg] = await Promise.all([api(`/api/cabins/${encodeURIComponent(slug)}`), api('/api/config')]);
  } catch {
    set('title', 'No pudimos cargar este alojamiento');
    return;
  }

  set('name', cabin.name);
  $('[data-c="title"]').innerHTML = cabin.kind === 'domo'
    ? `Domo <strong>${esc(cabin.name.replace(/^Domo\s*/i, ''))}</strong>`
    : `Cabaña <strong>${esc(cabin.name.replace(/^Cabaña\s*/i, ''))}</strong>`;
  set('tagline', cabin.tagline);
  $('[data-c="description"]').innerHTML = cabin.description.split(/\n+/).map((p) => `<p>${esc(p)}</p>`).join('');
  set('note', cfg.settings.booking_note + ` Check-in desde las ${cfg.settings.check_in_time} y check-out hasta las ${cfg.settings.check_out_time}.`);
  set('price', clp(Math.min(cabin.base_price, cabin.weekend_price)));

  // Galería
  const g = $('[data-gallery]');
  const imgs = cabin.images.length ? cabin.images : ['/media/hero-poster.webp'];
  g.innerHTML = imgs.slice(0, 5).map((src, i) => `<button type="button" data-i="${i}" aria-label="Ver foto ${i + 1} de ${imgs.length}"><img src="${esc(src)}" alt="${esc(cabin.name)} — foto ${i + 1}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'}></button>`).join('')
    + (imgs.length > 1 ? `<button type="button" class="btn btn--light btn--sm gallery__all" data-i="0">Ver las ${imgs.length} fotos</button>` : '');
  g.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) lightbox(imgs, Number(b.dataset.i), cabin.name); });

  $('[data-facts]').innerHTML = [
    ['Capacidad', `Hasta ${cabin.capacity} personas`], ['Tamaño', cabin.size_m2 ? `${cabin.size_m2} m²` : ''],
    ['Habitaciones', String(cabin.bedrooms)], ['Camas', cabin.beds],
  ].filter(([, v]) => v).map(([k, v]) => `<div><span>${k}</span><strong>${esc(v)}</strong></div>`).join('');
  // Si el servicio empieza con un emoji ("🔥 Chimenea"), se usa en vez del ✓
  const EMOJI = /^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic})*)\s*/u;
  $('[data-amenities]').innerHTML = cabin.amenities.map((a) => {
    const m = EMOJI.exec(a);
    return m ? `<li class="has-emoji"><span class="amen-emoji" aria-hidden="true">${esc(m[1])}</span><span>${esc(a.slice(m[0].length))}</span></li>`
      : `<li>${ICON.check}<span>${esc(a)}</span></li>`;
  }).join('');

  // Reserva
  const quoteBox = $('[data-quote]');
  const bookBtn = $('[data-book]');
  const form = $('form[data-search]');
  let current = null;

  const search = bindSearch(form, {
    maxGuests: cabin.capacity,
    autoOccupied: false, // usa la ocupación de ESTE alojamiento (más abajo)
    openGuestsAfterDates: false,
    onChange: (s) => { current = s; refreshQuote(); },
    onSubmit: () => {},
  });
  current = { ...search.state };

  async function refreshQuote() {
    const s = current;
    if (!s || !s.checkIn || !s.checkOut) {
      quoteBox.innerHTML = '';
      bookBtn.textContent = 'Elegir fechas';
      bookBtn.disabled = false;
      return;
    }
    quoteBox.innerHTML = '<p class="note">Calculando…</p>';
    try {
      const q = await api('/api/quote', { method: 'POST', body: { cabin: cabin.slug, checkIn: s.checkIn, checkOut: s.checkOut, guests: s.guests, extras: [] } });
      if (!q.available) {
        quoteBox.innerHTML = '<div class="alert alert--error">No hay disponibilidad en esas fechas.</div>';
        bookBtn.disabled = true;
        // Sugerencia: próximas fechas libres con las mismas noches
        try {
          const r = await api(`/api/availability?${new URLSearchParams({ checkIn: s.checkIn, checkOut: s.checkOut, guests: s.guests, cabin: cabin.slug })}`);
          const sug = r.suggestion;
          if (sug && current === s) {
            quoteBox.innerHTML = `<div class="alert alert--error">No hay disponibilidad en esas fechas.</div>
              <div class="suggest suggest--compact"><div><strong>Libre: ${esc(window.CC.fmtShort(sug.checkIn))} → ${esc(window.CC.fmtShort(sug.checkOut))}</strong>
              <span>Las mismas ${sug.nights} noches</span></div><button type="button" class="btn btn--secondary btn--sm" data-use-suggest>Usar estas fechas</button></div>`;
            $('[data-use-suggest]', quoteBox).addEventListener('click', () => {
              search.set({ checkIn: sug.checkIn, checkOut: sug.checkOut });
              current = { ...search.state };
              refreshQuote();
            });
          }
        } catch { /* sin sugerencia */ }
        return;
      }
      quoteBox.innerHTML = `<ul class="breakdown">
        <li><span>${clp(q.nightsTotal / q.nights)} × ${q.nights} ${q.nights === 1 ? 'noche' : 'noches'}</span><span>${clp(q.nightsTotal)}</span></li>
        ${q.extraGuestsTotal ? `<li><span>${q.extraGuests} huésped(es) adicional(es)</span><span>${clp(q.extraGuestsTotal)}</span></li>` : ''}
        <li class="total"><span>Total alojamiento</span><span>${clp(q.lodgingTotal)}</span></li></ul>
        ${q.eligibleExtras.some((e) => e.is_promo) ? `<div class="alert alert--ok">🎁 Tienes una promoción disponible: la verás en el siguiente paso.</div>` : ''}`;
      bookBtn.textContent = 'Reservar';
      bookBtn.disabled = false;
    } catch (e) {
      quoteBox.innerHTML = `<div class="alert alert--error">${esc(e.message)}</div>`;
      bookBtn.disabled = true;
    }
  }

  bookBtn.addEventListener('click', () => {
    const s = current;
    if (!s || !s.checkIn || !s.checkOut) { $('[data-open="dates"]', form).click(); return; }
    const p = new URLSearchParams({ cabin: cabin.slug, checkIn: s.checkIn, checkOut: s.checkOut, guests: s.guests });
    location.href = `/reservar?${p}`;
  });

  try {
    const from = todayStr();
    const { occupied } = await api(`/api/cabins/${cabin.slug}/occupied?from=${from}&to=${addDays(from, 400)}`);
    search.setOccupied(occupied);
  } catch { /* calendario sin ocupación */ }
  refreshQuote();

  if ($('[data-others]')) try {
    const all = await api('/api/cabins');
    const others = all.filter((c) => c.slug !== cabin.slug).sort(() => Math.random() - 0.5).slice(0, 3);
    $('[data-others]').innerHTML = others.map((c) => cabinCard(c)).join('');
    [...$('[data-others]').children].forEach((el) => el.setAttribute('data-reveal', ''));
    observeReveals($('[data-others]'));
  } catch { /* opcional */ }
});
