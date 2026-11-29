/* Canto de Robles — fotos en el visor sin salir de la página y carruseles de fotos */
document.addEventListener('DOMContentLoaded', () => {
  'use strict';
  const { $, $$, api, esc, clp, parse, todayStr, lightbox, reduceMotion } = window.CC;

  // Promo destacada junto al precio: la primera promo activa y vigente (Panel → Extras y promos)
  const promoBox = $('[data-promo]');
  if (promoBox) {
    api('/api/extras').then((list) => {
      const today = todayStr();
      const p = list.find((e) => e.is_promo && (!e.valid_to || e.valid_to >= today));
      if (!p) return;
      const per = { per_stay: '', per_night: ' por noche', nightly_qty: ' por noche' }[p.pricing] || '';
      // "15 de diciembre" (con el año sólo si no es el año en curso)
      const fdate = (s) => {
        const d = parse(s);
        return d.toLocaleDateString('es-CL', { day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
      };
      const dates = p.valid_from && p.valid_to ? `Para reservas entre el ${fdate(p.valid_from)} y el ${fdate(p.valid_to)}`
        : p.valid_from ? `Para reservas desde el ${fdate(p.valid_from)}`
          : p.valid_to ? `Para reservas hasta el ${fdate(p.valid_to)}` : '';
      const nights = p.min_nights > 1 ? `${p.min_nights} noches o más` : '';
      const cond = dates && nights ? `${dates}, de ${nights}` : dates || (nights ? `Reservando ${nights}` : '');
      promoBox.classList.toggle('cr-promo--noimg', !p.image);
      promoBox.innerHTML = `${p.image ? `<img class="cr-promo__img" src="${esc(p.image)}" alt="" loading="lazy">` : ''}
        <div><span class="cr-promo__tag">🎁 Promoción</span>
        <p class="cr-promo__title">${esc(p.name.replace(/^Promo:\s*/i, ''))}</p>
        ${p.description ? `<p class="cr-promo__desc">${esc(p.description)}</p>` : ''}
        <p class="cr-promo__price">${p.compare_price ? `<del>${clp(p.compare_price)}</del>` : ''}<strong>${clp(p.price)}</strong>${per}</p>
        <p class="cr-promo__cond">${esc(cond ? cond[0].toUpperCase() + cond.slice(1) + '. ' : '')}Se agrega al reservar.</p></div>`;
      promoBox.hidden = false;
    }).catch(() => {});
  }

  // Galería de la portada: abre las fotos de la cabaña en el visor (el enlace a La Cabaña queda de respaldo sin JS)
  $$('[data-cabin-gallery]').forEach((box) => {
    let photos = null;
    const load = () => photos || (photos = api(`/api/cabins/${encodeURIComponent(box.dataset.cabinGallery)}`).then((c) => c.images).catch(() => null));
    box.addEventListener('pointerenter', load, { once: true });
    box.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-lb-index]');
      if (!a) return;
      e.preventDefault();
      const imgs = await load();
      if (imgs && imgs.length) lightbox(imgs, Math.min(Number(a.dataset.lbIndex) || 0, imgs.length - 1), 'Canto de Robles');
      else location.href = a.href;
    });
  });

  // Tira de fotos de la parcela: clic → visor con esas fotos
  $$('[data-marquee="auto"]').forEach((track) => {
    const imgs = $$('img:not([aria-hidden])', track);
    const srcs = imgs.map((i) => i.getAttribute('src'));
    track.addEventListener('click', (e) => {
      const img = e.target.closest('img');
      if (!img) return;
      const i = srcs.indexOf(img.getAttribute('src'));
      lightbox(srcs, Math.max(0, i), 'La parcela');
    });
  });

  // Carrusel en un recuadro (data-slides): avanza solo, flechas, puntos y clic para ampliar
  $$('[data-slides]').forEach((box) => {
    const slides = $$('img', box);
    if (slides.length < 2) return;
    const dots = $('[data-dots]', box);
    let i = 0;
    let timer = null;
    dots.innerHTML = slides.map((_, n) => `<button type="button" aria-label="Foto ${n + 1}" data-dot="${n}"></button>`).join('');
    const show = (n) => {
      i = (n + slides.length) % slides.length;
      slides.forEach((s, k) => s.classList.toggle('is-active', k === i));
      $$('[data-dot]', dots).forEach((d, k) => d.setAttribute('aria-current', k === i ? 'true' : 'false'));
    };
    const play = () => { if (!reduceMotion) { clearInterval(timer); timer = setInterval(() => show(i + 1), 4000); } };
    const stop = () => clearInterval(timer);
    box.addEventListener('click', (e) => {
      const nav = e.target.closest('[data-slide]');
      const dot = e.target.closest('[data-dot]');
      if (nav) { show(i + Number(nav.dataset.slide)); play(); return; }
      if (dot) { show(Number(dot.dataset.dot)); play(); return; }
      if (e.target.closest('img')) lightbox(slides.map((s) => s.getAttribute('src')), i, box.dataset.title || '');
    });
    box.addEventListener('mouseenter', stop);
    box.addEventListener('mouseleave', play);
    new IntersectionObserver(([e]) => (e.isIntersecting ? play() : stop())).observe(box);
    show(0);
  });
});
