document.addEventListener('DOMContentLoaded', async () => {
  'use strict';
  const { $, $$, api, esc, clp, bindSearch, fmtLong, addDays, diffDays, parse, ICON } = window.CC;

  const S = { step: 1, checkIn: null, checkOut: null, guests: 2, cabin: null, cabins: [], extras: new Map(), quote: null, eligible: [] };
  const resultsBox = $('[data-results]');
  const summary = $('[data-summary]');
  const params = new URLSearchParams(location.search);

  // ---------- Pasos ----------
  // Sin extras para la estadía elegida, el paso 2 se salta (y se oculta en la barra de pasos).
  const noExtras = () => !!S.cabin && !!S.quote && !S.eligible.length;
  function goStep(n) {
    if (n >= 2 && !S.cabin) n = 1;
    if (n === 2 && noExtras()) n = S.step >= 3 ? 1 : 3;
    $('[data-step-ind="2"]').hidden = noExtras();
    const back = $('section[data-step="3"] [data-go="2"]');
    if (back) back.textContent = noExtras() ? '← Cambiar fechas' : '← Volver a extras';
    S.step = n;
    $$('[data-step]').forEach((p) => { if (p.tagName === 'SECTION') p.hidden = Number(p.dataset.step) !== n; });
    $$('[data-step-ind]').forEach((li) => {
      const i = Number(li.dataset.stepInd);
      li.classList.toggle('is-current', i === n);
      li.classList.toggle('is-done', i < n);
      if (i === n) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
    const panel = $(`section[data-step="${n}"]`);
    const top = panel.getBoundingClientRect().top + scrollY - 110;
    if (scrollY > top) scrollTo({ top, behavior: 'smooth' });
    $('h1, h2', panel)?.setAttribute('tabindex', '-1');
    $('h1, h2', panel)?.focus({ preventScroll: true });
  }
  $$('[data-go]').forEach((b) => b.addEventListener('click', () => goStep(Number(b.dataset.go))));

  // ---------- Paso 1: búsqueda ----------
  const search = bindSearch($('.search-inline'), {
    maxGuests: 8,
    onSubmit: (s) => { Object.assign(S, { checkIn: s.checkIn, checkOut: s.checkOut, guests: s.guests }); runSearch(); },
  });
  Object.assign(S, search.state);
  // Tope de huéspedes = capacidad del alojamiento más grande (p. ej. 2 en una cabaña para dos)
  api('/api/cabins').then((list) => {
    const max = Math.max(...list.map((c) => c.capacity));
    if (Number.isFinite(max) && max > 0) { search.setMaxGuests(max); S.guests = Math.min(S.guests, max); }
  }).catch(() => {});

  async function runSearch(preselect) {
    if (!S.checkIn || !S.checkOut) return;
    history.replaceState(null, '', `/reservar?${new URLSearchParams({ checkIn: S.checkIn, checkOut: S.checkOut, guests: S.guests })}`);
    resultsBox.innerHTML = '<div class="result-list"><div class="cabin-card cabin-card--skeleton"></div></div>';
    try {
      const r = await api(`/api/availability?${new URLSearchParams({ checkIn: S.checkIn, checkOut: S.checkOut, guests: S.guests })}`);
      S.cabins = r.results;
      S.suggestion = r.suggestion || null;
      await promosReady; // la promo se muestra junto con los resultados
      renderResults();
      if (preselect) {
        const hit = r.results.find((x) => x.cabin.slug === preselect);
        if (hit && hit.available) { await selectCabin(hit.cabin.slug); goStep(2); }
        else if (hit) resultsBox.insertAdjacentHTML('afterbegin', `<div class="alert alert--error">${esc(hit.cabin.name)} no está disponible en esas fechas (${esc(hit.reason || '')}). Te mostramos otras opciones.</div>`);
      }
    } catch (e) {
      resultsBox.innerHTML = `<div class="alert alert--error">${esc(e.message)}</div>`;
    }
  }

  // ---------- Promociones como gancho en los resultados ----------
  // Se muestran ANTES de elegir alojamiento si las fechas caen en la vigencia de la promo.
  // Si las fechas calzan pero faltan noches, se invita a alargar la estadía.
  let promos = [];
  const promosReady = api('/api/extras').then((list) => { promos = list.filter((e) => e.is_promo); }).catch(() => {});
  const longDate = (d) => parse(d).toLocaleDateString('es-CL', { day: 'numeric', month: 'long' });
  function promoHook() {
    if (!S.checkIn || !S.checkOut || !promos.length) return '';
    const nights = diffDays(S.checkIn, S.checkOut);
    const inDates = (p) => (!p.valid_from || S.checkIn >= p.valid_from) && (!p.valid_to || S.checkIn <= p.valid_to);
    const per = (p) => ({ per_night: ' por noche', nightly_qty: ' por noche' }[p.pricing] || '');
    return promos.filter(inDates).slice(0, 2).map((p) => {
      const ok = nights >= (p.min_nights || 1);
      const price = `${p.compare_price ? `<del>${clp(p.compare_price)}</del> ` : ''}<strong>${clp(p.price)}</strong>${per(p)}`;
      const until = p.valid_to ? ` Para reservas hasta el ${esc(longDate(p.valid_to))}.` : '';
      return `<div class="promo-hook${ok ? '' : ' promo-hook--almost'}">
        ${p.image ? `<img class="promo-hook__img" src="${esc(p.image)}" alt="" loading="lazy">` : '<span class="promo-hook__icon" aria-hidden="true">🎁</span>'}
        <div class="promo-hook__text">
          <span class="promo-hook__tag">${ok ? 'Promoción para tus fechas' : `Promoción desde ${p.min_nights} noches`}</span>
          <strong>${esc(p.name.replace(/^Promo:\s*/i, ''))}</strong> <span class="promo-hook__price">${price}</span>
          <span class="promo-hook__note">${ok ? `La puedes agregar en el siguiente paso, al elegir la cabaña.${until}` : `${p.min_nights - nights > 1 ? `Te faltan ${p.min_nights - nights} noches` : 'Te falta 1 noche'} para aprovecharla.${until}`}</span>
        </div>
        ${ok ? '' : `<button type="button" class="btn btn--outline btn--sm" data-promo-nights="${p.min_nights}">Ver con ${p.min_nights} noches</button>`}
      </div>`;
    }).join('');
  }

  function renderResults() {
    const avail = S.cabins.filter((x) => x.available).length;
    const sug = !avail && S.suggestion;
    resultsBox.innerHTML = `<p class="note results-count">${avail ? `${avail} alojamiento${avail > 1 ? 's' : ''} disponible${avail > 1 ? 's' : ''} para ${S.guests} huésped${S.guests > 1 ? 'es' : ''}` : 'No hay disponibilidad en esas fechas.'}</p>
      ${avail ? promoHook() : ''}
      ${sug ? `<div class="suggest">
        <div><strong>Próximas fechas libres: ${esc(fmtLong(sug.checkIn))} → ${esc(fmtLong(sug.checkOut))}</strong>
        <span>Las mismas ${sug.nights} ${sug.nights === 1 ? 'noche' : 'noches'}, ${sug.cabins > 1 ? `${sug.cabins} alojamientos disponibles` : 'disponible'}.</span></div>
        <button type="button" class="btn btn--primary" data-suggest>Ver estas fechas</button></div>`
        : (!avail ? '<p class="note">Prueba con otras fechas o escríbenos por WhatsApp.</p>' : '')}
      <div class="result-list">${S.cabins.map((x) => {
        const c = x.cabin;
        return `<article class="result${x.available ? '' : ' is-unavailable'}${S.cabin && S.cabin.slug === c.slug ? ' is-selected' : ''}">
          <div class="result__img"><img src="${esc(c.images[0] || '')}" alt="${esc(c.name)}" loading="lazy"></div>
          <div><h3>${esc(c.name)}</h3><p>${esc(c.tagline)}</p>
            <p>Hasta ${c.capacity} personas · ${esc(c.beds)}</p>
            ${x.available ? '' : `<span class="result__badge">${esc(x.reason)}</span>`}
            <p><a href="/cabanas/${esc(c.slug)}?${new URLSearchParams({ checkIn: S.checkIn, checkOut: S.checkOut, guests: S.guests, from: 'reservar' })}">Ver fotos y detalles</a></p></div>
          <div class="result__price">${x.available
            ? `<div><strong>${clp(x.quote.lodgingTotal)}</strong><small>${x.quote.nights} ${x.quote.nights === 1 ? 'noche' : 'noches'}</small></div><button type="button" class="btn btn--primary" data-pick="${esc(c.slug)}">Elegir</button>`
            : ''}</div>
        </article>`;
      }).join('')}</div>`;
  }

  resultsBox.addEventListener('click', async (e) => {
    const more = e.target.closest('[data-promo-nights]');
    if (more) { // alargar la estadía hasta el mínimo de la promo (misma llegada)
      const checkOut = addDays(S.checkIn, Number(more.dataset.promoNights));
      Object.assign(S, { checkOut });
      search.set({ checkIn: S.checkIn, checkOut });
      runSearch();
      return;
    }
    if (e.target.closest('[data-suggest]') && S.suggestion) {
      const { checkIn, checkOut } = S.suggestion;
      Object.assign(S, { checkIn, checkOut });
      search.set({ checkIn, checkOut });
      runSearch();
      return;
    }
    const b = e.target.closest('[data-pick]');
    if (!b) return;
    b.classList.add('is-loading');
    await selectCabin(b.dataset.pick);
    b.classList.remove('is-loading');
    if (S.cabin) goStep(2);
  });

  async function selectCabin(slug) {
    const hit = S.cabins.find((x) => x.cabin.slug === slug);
    S.cabin = hit ? hit.cabin : null;
    // Conserva sólo extras que sigan aplicando
    await refreshQuote(true);
    renderResults();
  }

  // ---------- Paso 2: extras ----------
  async function refreshQuote(resetInvalid) {
    if (!S.cabin) { renderSummary(); return; }
    const body = { cabin: S.cabin.slug, checkIn: S.checkIn, checkOut: S.checkOut, guests: S.guests, extras: [...S.extras].map(([id, qty]) => ({ id, qty })) };
    try {
      S.quote = await api('/api/quote', { method: 'POST', body });
      S.eligible = S.quote.eligibleExtras;
    } catch (e) {
      if (resetInvalid && e.data && e.data.code === 'extra_unavailable') { S.extras.clear(); return refreshQuote(false); }
      S.quote = null;
      summary.innerHTML = `<div class="alert alert--error">${esc(e.message)}</div>`;
      return;
    }
    if (!S.quote.available) {
      summary.innerHTML = '<div class="alert alert--error">Este alojamiento ya no está disponible en esas fechas.</div>';
      S.cabin = null;
      goStep(1);
      return;
    }
    renderExtras();
    renderSummary();
  }

  function renderExtras() {
    const box = $('[data-extras]');
    const list = [...S.eligible].sort((a, b) => Number(b.is_promo) - Number(a.is_promo));
    if (!list.length) { box.innerHTML = '<p class="panel__sub">No hay extras disponibles para estas fechas.</p>'; return; }
    box.innerHTML = list.map((x) => {
      const qty = S.extras.get(x.id) || 0;
      const max = x.pricing === 'nightly_qty' ? Math.min(x.max_qty, S.quote.nights) : x.max_qty;
      const unit = x.pricing === 'per_night' ? `${clp(x.price)} por noche (${S.quote.nights} noches)` : x.pricing === 'nightly_qty' ? `${clp(x.price)} por noche` : clp(x.price);
      const control = max > 1
        ? `<div class="extra__ctrl"><div class="stepper__ctrl"><button type="button" data-ex="${x.id}" data-d="-1" aria-label="Quitar" ${qty ? '' : 'disabled'}>−</button><output>${qty}</output><button type="button" data-ex="${x.id}" data-d="1" aria-label="Agregar" ${qty >= max ? 'disabled' : ''}>+</button></div>${x.pricing === 'nightly_qty' ? '<small class="muted">noches</small>' : ''}</div>`
        : `<label class="toggle"><input type="checkbox" data-ex-toggle="${x.id}" ${qty ? 'checked' : ''} aria-label="Agregar ${esc(x.name)}"><span></span></label>`;
      return `<div class="extra${x.is_promo ? ' extra--promo' : ''}${qty ? ' is-on' : ''}">
        <div class="extra__img">${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy">` : ICON.gift}</div>
        <div>${x.is_promo ? '<span class="badge-promo">Promo</span>' : ''}<h3>${esc(x.name)}</h3><p>${esc(x.description)}</p>
          <div class="extra__price">${x.compare_price ? `<del>${clp(x.compare_price)}</del>` : ''}<span>${unit}</span></div></div>
        ${control}
      </div>`;
    }).join('');
  }

  $('[data-extras]').addEventListener('change', (e) => {
    const t = e.target.closest('[data-ex-toggle]');
    if (!t) return;
    const id = Number(t.dataset.exToggle);
    if (t.checked) S.extras.set(id, 1); else S.extras.delete(id);
    refreshQuote();
  });
  $('[data-extras]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ex]');
    if (!b) return;
    const id = Number(b.dataset.ex);
    const n = (S.extras.get(id) || 0) + Number(b.dataset.d);
    if (n > 0) S.extras.set(id, n); else S.extras.delete(id);
    refreshQuote();
  });

  // ---------- Resumen ----------
  function renderSummary() {
    const q = S.quote;
    if (!S.cabin || !q) {
      summary.innerHTML = '<p class="summary__empty">Elige fechas y un alojamiento para ver el resumen.</p>';
      return;
    }
    summary.innerHTML = `
      <div class="summary__img"><img src="${esc(S.cabin.images[0] || '')}" alt=""></div>
      <h3>${esc(S.cabin.name)}</h3>
      <div class="summary__dates"><div><small>Llegada</small>${esc(fmtLong(q.checkIn))}</div><div><small>Salida</small>${esc(fmtLong(q.checkOut))}</div></div>
      <ul class="breakdown">
        <li><span>${q.nights} ${q.nights === 1 ? 'noche' : 'noches'} · ${q.guests} huésped${q.guests > 1 ? 'es' : ''}</span><span>${clp(q.nightsTotal)}</span></li>
        ${q.extraGuestsTotal ? `<li><span>${q.extraGuests} huésped(es) adicional(es)</span><span>${clp(q.extraGuestsTotal)}</span></li>` : ''}
        ${q.extras.map((l) => `<li class="${S.eligible.find((e) => e.id === l.id && e.is_promo) ? 'promo' : ''}"><span>${esc(l.name)}${l.qty > 1 ? ` × ${l.qty}` : ''}</span><span>${clp(l.total)}</span></li>`).join('')}
        <li class="total"><span>Total</span><span>${clp(q.total)}</span></li>
      </ul>
      <div class="webpay-note"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><span>Pago seguro: tus datos de tarjeta nunca pasan por nuestro sitio, se ingresan directamente en la plataforma de pago.</span></div>`;
  }

  // ---------- Paso 3: datos y pago ----------
  const guestForm = $('[data-guest]');
  const PAY_LABEL = { webpay: 'Pagar con Webpay', mercadopago: 'Pagar con Mercado Pago', transfer: 'Reservar y ver datos de transferencia' };
  let cfg = { countries: [], paymentMethods: [] };
  try { cfg = await api('/api/config'); } catch { /* sin config */ }
  const countrySel = guestForm.elements.country;
  countrySel.innerHTML = '<option value="">Elige tu país</option>' + cfg.countries.map((c, i) => `${i === 10 ? '<option disabled>──────────</option>' : ''}<option value="${esc(c.name)}" data-dial="${esc(c.dial)}">${esc(c.name)}</option>`).join('');
  countrySel.value = 'Chile';
  let lastDial = '+56';
  countrySel.addEventListener('change', () => {
    const dial = countrySel.selectedOptions[0]?.dataset.dial || '';
    const dialInput = guestForm.elements.dial;
    // Sólo reemplaza el código si el usuario no lo cambió a mano.
    if (!dialInput.value || dialInput.value === lastDial) dialInput.value = dial;
    lastDial = dial;
    guestForm.elements.rut.placeholder = countrySel.value === 'Chile' ? '12.345.678-9' : 'N° de documento';
    guestForm.elements.phone.focus();
  });
  const payBox = $('[data-pay-methods]');
  const payBtn = $('[data-pay]');
  payBox.innerHTML = cfg.paymentMethods.length
    ? cfg.paymentMethods.map((m, i) => `<label class="pay-method"><input type="radio" name="paymentMethod" value="${esc(m.id)}" ${i ? '' : 'checked'}><span><strong>${esc(m.label)}</strong><small>${esc(m.desc)}</small></span></label>`).join('')
    : '<div class="alert alert--error">No hay métodos de pago disponibles. Escríbenos por WhatsApp para reservar.</div>';
  const syncPayBtn = () => {
    const m = guestForm.elements.paymentMethod?.value || (cfg.paymentMethods[0] && cfg.paymentMethods[0].id);
    payBtn.textContent = PAY_LABEL[m] || 'Continuar al pago';
    payBtn.disabled = !cfg.paymentMethods.length;
  };
  payBox.addEventListener('change', syncPayBtn);
  syncPayBtn();
  const payStatus = $('[data-pay-status]');
  const showErr = (input, msg) => {
    input.setAttribute('aria-invalid', 'true');
    let el = input.parentElement.querySelector('.field__err');
    if (!el) { el = document.createElement('div'); el.className = 'field__err'; input.parentElement.appendChild(el); }
    el.textContent = msg;
  };
  guestForm.addEventListener('input', (e) => {
    if (e.target.getAttribute('aria-invalid')) { e.target.removeAttribute('aria-invalid'); e.target.parentElement.querySelector('.field__err')?.remove(); }
  });

  guestForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    payStatus.innerHTML = '';
    const f = guestForm.elements;
    let ok = true;
    if (f.name.value.trim().length < 3) { showErr(f.name, 'Ingresa tu nombre completo'); ok = false; }
    if (!/^\S+@\S+\.\S+$/.test(f.email.value.trim())) { showErr(f.email, 'Email inválido'); ok = false; }
    if (!f.country.value) { showErr(f.country, 'Elige tu país'); ok = false; }
    const fullPhone = `${f.dial.value.trim()} ${f.phone.value.trim()}`.trim();
    if (!/^\+?[0-9\s()-]{8,22}$/.test(fullPhone) || f.phone.value.replace(/\D/g, '').length < 6) { showErr(f.phone, 'Teléfono inválido'); ok = false; }
    if (!f.acceptTerms.checked) { payStatus.innerHTML = '<div class="alert alert--error">Debes aceptar las condiciones de reserva.</div>'; ok = false; }
    if (!ok) { guestForm.querySelector('[aria-invalid="true"]')?.focus(); return; }

    const btn = $('[data-pay]');
    btn.classList.add('is-loading');
    try {
      const res = await api('/api/bookings', {
        method: 'POST',
        body: {
          cabin: S.cabin.slug, checkIn: S.checkIn, checkOut: S.checkOut, guests: S.guests,
          extras: [...S.extras].map(([id, qty]) => ({ id, qty })),
          name: f.name.value, email: f.email.value, phone: fullPhone, country: f.country.value, rut: f.rut.value, notes: f.notes.value,
          paymentMethod: f.paymentMethod.value, acceptTerms: true, website: f.website.value,
        },
      });
      if (res.webpay) {
        // Webpay exige enviar token_ws por POST a la URL entregada.
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = res.webpay.url;
        const input = document.createElement('input');
        input.type = 'hidden'; input.name = 'token_ws'; input.value = res.webpay.token;
        form.appendChild(input);
        document.body.appendChild(form);
        payStatus.innerHTML = '<div class="alert alert--info">Redirigiendo a Webpay…</div>';
        form.submit();
      } else {
        payStatus.innerHTML = '<div class="alert alert--info">Un momento…</div>';
        location.href = res.redirect;
      }
    } catch (err) {
      btn.classList.remove('is-loading');
      payStatus.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
      if (err.status === 409 && err.data?.code === 'unavailable') { S.cabin = null; runSearch(); }
    }
  });

  // Validación del RUT en el navegador (el servidor también valida)
  // ---------- Inicio ----------
  const pre = params.get('cabin');
  if (S.checkIn && S.checkOut) runSearch(pre && /^[a-z0-9-]{2,60}$/.test(pre) ? pre : null);
  else if (pre) resultsBox.innerHTML = '<div class="alert alert--info">Elige tus fechas para continuar con la reserva.</div>';
  goStep(1);
  scrollTo(0, 0);
});
