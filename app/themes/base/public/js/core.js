/* Cabañas Conguillío — utilidades, animaciones y componentes compartidos */
(() => {
  'use strict';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ---------- Utilidades ----------
  const clp = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && iso(parse(s)) === s;
  const fmtShort = (s) => parse(s).toLocaleDateString('es-CL', { day: 'numeric', month: 'short' }).replace('.', '');
  const fmtLong = (s) => parse(s).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
  const todayStr = () => iso(new Date());

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: { Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}), ...(opts.headers || {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    });
    let data = null;
    try { data = await res.json(); } catch { /* sin cuerpo */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || 'Ocurrió un error. Intenta nuevamente.');
      err.status = res.status; err.data = data;
      throw err;
    }
    return data;
  }

  const ICON = {
    users: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3 20v-1a6 6 0 0 1 12 0v1"/><path d="M16 4a3 3 0 0 1 0 6M21 20v-1a6 6 0 0 0-3.5-5.5"/></svg>',
    area: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M9 4v16"/></svg>',
    bed: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 18V7M3 13h18v5M21 13a3 3 0 0 0-3-3h-7v3"/><circle cx="7" cy="10.5" r="1.5"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>',
    chevL: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg>',
    chevR: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
    gift: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13M12 8c-2-4-6-4-6-1.5S10 8 12 8c2 0 6 0 6-1.5S14 4 12 8Z"/></svg>',
  };

  const KIND_LABEL = { cabana: 'Cabaña', domo: 'Domo glamping', habitacion: 'Habitación', departamento: 'Departamento', casa: 'Casa', glamping: 'Glamping', tinyhouse: 'Tiny house', camping: 'Camping' };
  const KIND_PLURAL = { cabana: 'Cabañas', domo: 'Domos', habitacion: 'Habitaciones', departamento: 'Departamentos', casa: 'Casas', glamping: 'Glamping', tinyhouse: 'Tiny houses', camping: 'Camping' };
  function cabinCard(c, { href, priceLabel } = {}) {
    const img = c.images[0] || '';
    const from = Math.min(c.base_price, c.weekend_price);
    return `<a class="cabin-card" href="${esc(href || '/cabanas/' + c.slug)}" data-kind="${esc(c.kind)}">
      <div class="cabin-card__media">${img ? `<img src="${esc(img)}" alt="${esc(c.name)}" loading="lazy">` : ''}<span class="cabin-card__tag">${esc(KIND_LABEL[c.kind] || 'Alojamiento')}</span></div>
      <div class="cabin-card__body">
        <h3 class="cabin-card__title">${esc(c.name)}</h3>
        <p class="cabin-card__tagline">${esc(c.tagline)}</p>
        <div class="cabin-card__meta"><span>${ICON.users} Hasta ${c.capacity}</span>${c.size_m2 ? `<span>${ICON.area} ${c.size_m2} m²</span>` : ''}<span>${ICON.bed} ${c.bedrooms} hab.</span></div>
        <div class="cabin-card__foot"><span class="price">${priceLabel || `<small>desde</small> <strong>${clp(from)}</strong> <small>/ noche</small>`}</span><span class="cabin-card__cta">Ver →</span></div>
      </div></a>`;
  }

  // ---------- Header ----------
  function initHeader() {
    const header = $('.site-header');
    if (!header) return;
    const key = header.dataset.nav;
    $$('.main-nav a').forEach((a) => a.classList.toggle('is-active', a.dataset.key === key));
    const solidAlways = !document.querySelector('.hero');
    let lastY = scrollY;
    const onScroll = () => {
      const y = scrollY;
      header.classList.toggle('is-solid', solidAlways || y > 60);
      header.classList.toggle('is-hidden', y > 500 && y > lastY + 4 && !document.body.classList.contains('menu-open'));
      if (y < lastY - 4) header.classList.remove('is-hidden');
      lastY = y;
    };
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    requestAnimationFrame(() => requestAnimationFrame(() => header.classList.add('is-ready')));

    const toggle = $('.menu-toggle');
    const menu = $('#mobile-menu');
    toggle?.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Cerrar menú' : 'Abrir menú');
      menu.hidden = !open;
      document.body.classList.toggle('menu-open', open);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) toggle.click(); });
    $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
  }

  // ---------- Reveal on scroll ----------
  let revealObs;
  function observeReveals(root = document) {
    const els = $$('[data-reveal]:not(.is-in)', root);
    if (reduceMotion || !('IntersectionObserver' in window)) { els.forEach((el) => el.classList.add('is-in')); return; }
    revealObs = revealObs || new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add('is-in'); revealObs.unobserve(e.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    // Escalonar elementos hermanos
    els.forEach((el) => {
      const sibs = [...el.parentElement.children].filter((c) => c.hasAttribute('data-reveal'));
      const i = sibs.indexOf(el);
      if (i > 0) el.style.setProperty('--d', `${Math.min(i, 6) * 0.08}s`);
      revealObs.observe(el);
    });
  }

  // ---------- Motor de scroll: parallax, marquee, hero, scroll horizontal ----------
  const scrollers = [];
  function onFrame(fn) { scrollers.push(fn); }
  let ticking = false;
  function runScroll() {
    ticking = false;
    const vh = innerHeight;
    for (const fn of scrollers) fn(scrollY, vh);
  }
  function requestTick() { if (!ticking) { ticking = true; requestAnimationFrame(runScroll); } }

  function initMotion() {
    if (reduceMotion) return;
    // Parallax de elementos
    $$('[data-parallax]').forEach((el) => {
      const speed = parseFloat(el.dataset.parallax) || 0.1;
      onFrame((y, vh) => {
        const r = el.getBoundingClientRect();
        if (r.bottom < -200 || r.top > vh + 200) return;
        const center = r.top + r.height / 2 - vh / 2;
        el.style.transform = `translate3d(0, ${(-center * speed).toFixed(1)}px, 0)`;
      });
    });
    $$('[data-parallax-img]').forEach((img) => {
      const box = img.parentElement;
      onFrame((y, vh) => {
        const r = box.getBoundingClientRect();
        if (r.bottom < 0 || r.top > vh) return;
        const p = (r.top + r.height / 2 - vh / 2) / vh; // -0.5..0.5
        img.style.transform = `translate3d(0, ${(p * -8).toFixed(2)}%, 0)`;
      });
    });
    // Marquee automático (data-marquee="auto"): avanza solo, se acelera con el scroll y se pausa al pasar el mouse
    $$('[data-marquee="auto"]').forEach((track) => {
      let base = 0; let last = scrollY; let prevT = 0; let visible = false; let paused = false;
      const speed = Number(track.dataset.speed) || 40; // px por segundo
      new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) requestAnimationFrame(loop); }).observe(track);
      track.addEventListener('mouseenter', () => { paused = true; });
      track.addEventListener('mouseleave', () => { paused = false; });
      track.addEventListener('focusin', () => { paused = true; });
      track.addEventListener('focusout', () => { paused = false; });
      function loop(t) {
        if (!visible) { prevT = 0; return; }
        const dt = prevT ? Math.min(0.05, (t - prevT) / 1000) : 0;
        prevT = t;
        const y = scrollY;
        base -= (paused ? 0 : speed * dt) + Math.abs(y - last) * 0.5;
        last = y;
        const w = track.scrollWidth / 2;
        if (w) base = ((base % w) - w) % w;
        track.style.transform = `translate3d(${base.toFixed(1)}px,0,0)`;
        requestAnimationFrame(loop);
      }
    });
    // Marquee guiado por scroll
    $$('[data-marquee]:not([data-marquee="auto"])').forEach((track) => {
      let base = 0;
      let last = scrollY;
      onFrame((y) => {
        base -= (y - last) * 0.6 + 0.0;
        last = y;
        const w = track.scrollWidth / 2;
        if (w) base = ((base % w) - w) % w;
        track.style.transform = `translate3d(${base.toFixed(1)}px,0,0)`;
      });
    });
    // Hero: zoom suave y desvanecido del contenido
    const hero = $('[data-hero]');
    if (hero) {
      const media = $('[data-hero-media]', hero);
      const content = $('[data-hero-content]', hero);
      onFrame((y, vh) => {
        if (y > vh * 1.2) return;
        const p = Math.min(1, y / vh);
        media.style.transform = `scale(${1 + p * 0.12}) translate3d(0, ${p * 60}px, 0)`;
        if (content && document.body.classList.contains('pop-open')) { content.style.transform = ''; content.style.opacity = '1'; }
        else if (content && !content.contains(document.activeElement)) {
          content.style.transform = `translate3d(0, ${p * -40}px, 0)`;
          content.style.opacity = String(1 - p * 1.1);
        }
      });
    }
    addEventListener('scroll', requestTick, { passive: true });
    addEventListener('resize', requestTick);
    requestTick();
  }

  /** Scroll horizontal fijado (sólo escritorio). */
  function initHScroll(section) {
    const track = $('[data-hscroll-track]', section);
    const bar = $('[data-hscroll-bar]', section);
    const sticky = $('.hscroll__sticky', section);
    const mq = matchMedia('(min-width: 861px)');
    let distance = 0;
    // Sólo se fija si la tarjeta completa cabe en el alto de la pantalla (no en un celular de lado);
    // si no, la fila se desliza con el dedo / trackpad como en móvil.
    const fits = () => track.offsetHeight + (parseFloat(getComputedStyle(sticky).paddingTop) || 0) + 16 <= innerHeight;
    const measure = () => {
      if (!mq.matches || reduceMotion || !fits()) {
        section.style.height = '';
        track.style.transform = '';
        sticky.style.overflowX = 'auto';
        distance = 0;
        return;
      }
      sticky.style.overflowX = '';
      // clientWidth = ancho visible sin la barra de scroll (en Windows innerWidth la incluye y cortaba la última tarjeta)
      distance = Math.max(0, track.scrollWidth - document.documentElement.clientWidth);
      section.style.height = `${innerHeight + distance}px`;
    };
    measure();
    addEventListener('resize', measure);
    new ResizeObserver(measure).observe(track);
    onFrame(() => {
      if (!distance) { if (bar) bar.style.width = '0'; return; }
      const r = section.getBoundingClientRect();
      const p = Math.min(1, Math.max(0, -r.top / distance));
      track.style.transform = `translate3d(${(-p * distance).toFixed(1)}px,0,0)`;
      if (bar) bar.style.width = `calc((100% - 2 * var(--gutter)) * ${p.toFixed(4)})`;
    });
    if (reduceMotion) { addEventListener('scroll', requestTick, { passive: true }); }
    requestTick();
  }

  // ---------- Fila deslizable (data-rail > data-rail-track): rueda del mouse, arrastre y flechas ----------
  // La rueda mueve la fila hacia el lado mientras quede contenido; al llegar al final, sigue la página.
  function initRail(rail) {
    const track = $('[data-rail-track]', rail);
    if (!track || rail.dataset.railReady) return;
    rail.dataset.railReady = '1';
    rail.insertAdjacentHTML('beforeend', `<div class="rail__nav"><button type="button" class="rail__btn" data-rail-prev aria-label="Anteriores">‹</button><button type="button" class="rail__btn" data-rail-next aria-label="Siguientes">›</button></div>`);
    const prev = $('[data-rail-prev]', rail);
    const next = $('[data-rail-next]', rail);
    const max = () => track.scrollWidth - track.clientWidth;
    const update = () => {
      const m = max();
      rail.classList.toggle('is-scrollable', m > 4);
      prev.disabled = track.scrollLeft <= 4;
      next.disabled = track.scrollLeft >= m - 4;
    };
    const step = () => (track.firstElementChild ? track.firstElementChild.getBoundingClientRect().width + 20 : track.clientWidth * 0.8);
    prev.addEventListener('click', () => track.scrollBy({ left: -step(), behavior: reduceMotion ? 'auto' : 'smooth' }));
    next.addEventListener('click', () => track.scrollBy({ left: step(), behavior: reduceMotion ? 'auto' : 'smooth' }));
    track.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY) || max() <= 4) return; // gesto lateral del touchpad: lo maneja el navegador
      const d = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
      if ((d > 0 && track.scrollLeft >= max() - 2) || (d < 0 && track.scrollLeft <= 2)) return; // en el borde: sigue la página
      e.preventDefault();
      track.scrollLeft += d;
    }, { passive: false });
    // Arrastrar con el mouse (en pantallas táctiles el dedo ya desliza)
    let drag = null;
    track.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || max() <= 4) return;
      drag = { x: e.clientX, left: track.scrollLeft, moved: false };
    });
    addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 4) { drag.moved = true; rail.classList.add('is-dragging'); }
      track.scrollLeft = drag.left - dx;
    });
    addEventListener('pointerup', () => {
      if (drag && drag.moved) track.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); }, { capture: true, once: true });
      drag = null;
      rail.classList.remove('is-dragging');
    });
    track.addEventListener('scroll', update, { passive: true });
    new ResizeObserver(update).observe(track);
    update();
  }

  // ---------- Contadores (data-count, data-decimals) y barras (data-bar = 0..1) ----------
  function initCounters() {
    const els = $$('[data-count]');
    const bars = $$('[data-bar]');
    // Decimales con coma. Separador de miles sólo con data-group (algunos contadores son años, p. ej. 1751).
    const fmt = (el, n) => {
      const d = Number(el.dataset.decimals) || 0;
      let [int, dec] = n.toFixed(d).split('.');
      if (el.dataset.group) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
      return dec ? `${int},${dec}` : int;
    };
    const fill = (b) => b.style.setProperty('--w', String(Math.max(0, Math.min(1, Number(b.dataset.bar) || 0))));
    if (reduceMotion || !('IntersectionObserver' in window)) {
      els.forEach((el) => { el.textContent = fmt(el, Number(el.dataset.count)); });
      bars.forEach(fill);
      return;
    }
    const run = (el) => {
      const target = Number(el.dataset.count);
      const start = performance.now();
      const dur = el.dataset.decimals ? 2000 : 1600;
      const step = (t) => {
        const p = Math.min(1, (t - start) / dur);
        const eased = 1 - Math.pow(1 - p, 4);
        el.textContent = fmt(el, p < 1 ? target * eased : target);
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    els.forEach((el) => { el.textContent = fmt(el, 0); });
    const obs = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (!e.isIntersecting) return;
      if (e.target.hasAttribute('data-bar')) setTimeout(() => fill(e.target), 150); else run(e.target);
      obs.unobserve(e.target);
    }), { threshold: 0.6 });
    [...els, ...bars].forEach((el) => obs.observe(el));
  }

  // ---------- Calendario de rango ----------
  const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const DOW = ['lu', 'ma', 'mi', 'ju', 'vi', 'sá', 'do'];

  class RangeCalendar {
    constructor(el, opts = {}) {
      this.el = el;
      this.min = opts.min || todayStr();
      this.max = opts.max || addDays(this.min, 540);
      this.occupied = new Set(opts.occupied || []);
      this.start = opts.start || null;
      this.end = opts.end || null;
      this.onChange = opts.onChange || (() => {});
      this.onDone = opts.onDone || (() => {});
      const base = parse(this.start || this.min);
      this.view = new Date(base.getFullYear(), base.getMonth(), 1);
      this.hover = null;
      el.addEventListener('click', (e) => this.click(e));
      el.addEventListener('mouseover', (e) => {
        const b = e.target.closest('[data-day]');
        if (b && this.start && !this.end) { this.hover = b.dataset.day; this.paint(); }
      });
      this.render();
    }
    setOccupied(list) { this.occupied = new Set(list); this.render(); }
    set(start, end) { this.start = start; this.end = end; this.render(); }
    /** ¿hay una noche ocupada en [a, b)? */
    blocked(a, b) { for (let d = a; d < b; d = addDays(d, 1)) if (this.occupied.has(d)) return true; return false; }
    click(e) {
      const nav = e.target.closest('[data-cal-nav]');
      if (nav) { this.view.setMonth(this.view.getMonth() + Number(nav.dataset.calNav)); this.render(); return; }
      if (e.target.closest('[data-cal-clear]')) { this.start = this.end = null; this.render(); this.onChange(null, null); return; }
      const b = e.target.closest('[data-day]');
      if (!b || b.disabled) return;
      const d = b.dataset.day;
      if (!this.start || this.end || d <= this.start || this.blocked(this.start, d)) {
        if (this.occupied.has(d)) return; // no se puede llegar una noche ocupada
        this.start = d; this.end = null;
      } else {
        this.end = d;
      }
      this.hover = null;
      this.render();
      this.onChange(this.start, this.end);
      if (this.start && this.end) this.onDone(this.start, this.end);
    }
    monthHtml(year, month) {
      const first = new Date(year, month, 1);
      const offset = (first.getDay() + 6) % 7;
      const days = new Date(year, month + 1, 0).getDate();
      let html = `<div class="cal__month"><h4>${MONTHS[month]} ${year}</h4><div class="cal__grid" role="grid">`;
      html += DOW.map((d) => `<span class="cal__dow">${d}</span>`).join('');
      html += '<span></span>'.repeat(offset);
      const today = todayStr();
      for (let i = 1; i <= days; i++) {
        const s = iso(new Date(year, month, i));
        const occ = this.occupied.has(s);
        // Un día ocupado aún puede ser día de SALIDA si es justo tras el inicio.
        const canBeCheckout = this.start && !this.end && s > this.start && !this.blocked(this.start, s);
        const disabled = s < this.min || s > this.max || (occ && !canBeCheckout);
        html += `<button type="button" class="cal__day${occ ? ' is-occupied' : ''}${s === today ? ' is-today' : ''}" data-day="${s}" ${disabled ? 'disabled' : ''} aria-label="${fmtLong(s)}${occ ? ', no disponible' : ''}">${i}</button>`;
      }
      return html + '</div></div>';
    }
    render() {
      const y = this.view.getFullYear();
      const m = this.view.getMonth();
      const n = new Date(y, m + 1, 1);
      const minV = parse(this.min);
      const canPrev = y > minV.getFullYear() || (y === minV.getFullYear() && m > minV.getMonth());
      const nights = this.start && this.end ? diffDays(this.start, this.end) : 0;
      const summary = this.start && this.end
        ? `<strong>${nights} ${nights === 1 ? 'noche' : 'noches'}</strong> · ${fmtShort(this.start)} – ${fmtShort(this.end)}`
        : this.start ? 'Ahora elige la fecha de <strong>salida</strong>' : 'Elige la fecha de <strong>llegada</strong>';
      this.el.innerHTML = `<div class="cal">
        <div class="cal__top">
          <button type="button" class="cal__nav" data-cal-nav="-1" aria-label="Mes anterior" ${canPrev ? '' : 'disabled'}>${ICON.chevL}</button>
          <div class="cal__summary" aria-live="polite">${summary}</div>
          <button type="button" class="cal__nav" data-cal-nav="1" aria-label="Mes siguiente">${ICON.chevR}</button>
        </div>
        <div class="cal__months">${this.monthHtml(y, m)}${this.monthHtml(n.getFullYear(), n.getMonth())}</div>
        <div class="cal__foot"><div class="cal__legend">${this.occupied.size ? '<span><s>12</s> No disponible</span>' : '<span>Elige tu llegada y tu salida</span>'}</div><button type="button" class="cal__clear" data-cal-clear>Borrar fechas</button></div>
      </div>`;
      this.paint();
    }
    paint() {
      const end = this.end || (this.start && this.hover > this.start && !this.blocked(this.start, this.hover) ? this.hover : null);
      $$('[data-day]', this.el).forEach((b) => {
        const d = b.dataset.day;
        b.classList.toggle('is-start', d === this.start);
        b.classList.toggle('has-range', d === this.start && !!end);
        b.classList.toggle('is-end', !!end && d === end);
        b.classList.toggle('in-range', !!(this.start && end && d > this.start && d < end));
      });
    }
  }

  // ---------- Popovers ----------
  // Se montan en <body> con posición fija: así no quedan cortados por el hero ni tapados
  // por el header, y siempre se abren dentro de la vista actual.
  const mqSheet = matchMedia('(max-width: 640px)');
  const HEADER_SPACE = 84;
  function placePopover(pop, anchor, align, allowScroll) {
    pop.hidden = false;
    if (mqSheet.matches) { pop.style.cssText = ''; return; } // hoja inferior en móvil (CSS)
    pop.style.visibility = 'hidden';
    const vw = document.documentElement.clientWidth;
    const w = Math.min(align === 'center' ? 720 : 340, vw - 32);
    pop.style.width = `${w}px`;
    let r = anchor.getBoundingClientRect();
    const h = pop.offsetHeight;
    const gap = 12;
    let top;
    // Debajo o encima del campo sólo si el campo está a la vista (antes podía abrirse "encima" de un
    // buscador que estaba más abajo de la pantalla y quedar cortado, p. ej. en un celular de lado).
    if (r.bottom >= 0 && innerHeight - r.bottom - gap >= h) top = r.bottom + gap;
    else if (r.top <= innerHeight && r.top - gap - HEADER_SPACE >= h) top = r.top - gap - h;
    else {
      if (allowScroll) {
        // Desplaza lo justo para que el campo quede arriba y el calendario completo debajo.
        window.scrollBy({ top: r.top - HEADER_SPACE, behavior: 'instant' });
        r = anchor.getBoundingClientRect();
      }
      top = Math.max(8, Math.min(r.bottom + gap, innerHeight - h - 8));
    }
    let left = align === 'center' ? r.left + r.width / 2 - w / 2 : r.right - w;
    left = Math.max(16, Math.min(left, vw - w - 16));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
    pop.style.visibility = '';
  }

  /**
   * Conecta un formulario de búsqueda (píldora) con calendario y huéspedes.
   * opts: { maxGuests, occupied, onSubmit(state), onChange(state), openGuestsAfterDates }
   */
  function bindSearch(form, opts = {}) {
    const state = { checkIn: null, checkOut: null, guests: 2 };
    const q = new URLSearchParams(location.search);
    if (isDate(q.get('checkIn')) && isDate(q.get('checkOut')) && q.get('checkIn') >= todayStr() && q.get('checkOut') > q.get('checkIn')) {
      state.checkIn = q.get('checkIn'); state.checkOut = q.get('checkOut');
    }
    const g = Number(q.get('guests'));
    if (Number.isInteger(g) && g >= 1 && g <= 20) state.guests = g;
    let maxGuests = opts.maxGuests || Number(form.dataset.maxGuests) || 8; // data-max-guests en el formulario
    state.guests = Math.min(state.guests, maxGuests);

    const datesPop = $('[data-pop="dates"]', form);
    const guestsPop = $('[data-pop="guests"]', form);
    const dateBtns = $$('[data-open="dates"]', form);
    const guestsBtn = $('[data-open="guests"]', form);
    const guestsOut = guestsPop && $('[data-guests-out]', guestsPop);
    const minus = guestsPop && $('[data-step="-1"]', guestsPop);
    const plus = guestsPop && $('[data-step="1"]', guestsPop);
    [datesPop, guestsPop].forEach((p) => p && document.body.appendChild(p));
    let unbind = null;
    let cal = null;
    let current = null; // { pop, anchor, align }

    const sync = () => {
      const vin = $('[data-value="in"]', form);
      const vout = $('[data-value="out"]', form);
      const vg = $('[data-value="guests"]', form);
      if (vin) { vin.textContent = state.checkIn ? fmtShort(state.checkIn) : 'Agregar fecha'; vin.classList.toggle('is-set', !!state.checkIn); }
      if (vout) { vout.textContent = state.checkOut ? fmtShort(state.checkOut) : 'Agregar fecha'; vout.classList.toggle('is-set', !!state.checkOut); }
      if (vg) vg.textContent = `${state.guests} ${state.guests === 1 ? 'huésped' : 'huéspedes'}`;
      if (guestsOut) guestsOut.textContent = state.guests;
      if (minus) minus.disabled = state.guests <= 1;
      if (plus) plus.disabled = state.guests >= maxGuests;
      if (form.checkIn) form.checkIn.value = state.checkIn || '';
      if (form.checkOut) form.checkOut.value = state.checkOut || '';
      if (form.guests) form.guests.value = state.guests;
    };
    const markActive = (btn) => {
      $$('.is-active', form).forEach((b) => b.classList.remove('is-active'));
      if (btn) btn.classList.add('is-active');
    };
    const reposition = () => { if (current && !mqSheet.matches) placePopover(current.pop, current.anchor, current.align, false); };
    const closeAll = () => {
      if (datesPop) datesPop.hidden = true;
      if (guestsPop) guestsPop.hidden = true;
      markActive(null);
      current = null;
      document.body.classList.remove('pop-open');
      if (unbind) { unbind(); unbind = null; }
    };
    const open = (which, trigger) => {
      const pop = which === 'dates' ? datesPop : guestsPop;
      const wasOpen = pop && !pop.hidden && current && current.trigger === trigger;
      closeAll();
      if (wasOpen || !pop) return;
      markActive(trigger);
      document.body.classList.add('pop-open');
      if (which === 'dates') {
        const wantsOut = trigger === dateBtns[1] && !!state.checkIn;
        if (!cal) {
          cal = new RangeCalendar(datesPop, {
            start: state.checkIn, end: wantsOut ? null : state.checkOut, occupied: opts.occupied || [],
            onChange: (a, b) => {
              state.checkIn = a; state.checkOut = b; sync();
              // Tras elegir la llegada, pasa automáticamente a elegir la salida.
              markActive(a && !b ? (dateBtns[1] || dateBtns[0]) : dateBtns[0]);
              if (opts.onChange) opts.onChange({ ...state });
            },
            onDone: () => setTimeout(() => {
              closeAll();
              if (opts.openGuestsAfterDates !== false && guestsBtn) open('guests', guestsBtn);
            }, 250),
          });
        } else cal.set(state.checkIn, wantsOut ? null : state.checkOut);
        if (wantsOut) markActive(dateBtns[1]);
      }
      // El calendario se ancla al formulario completo; huéspedes, a su campo.
      current = { pop, trigger, anchor: which === 'dates' ? form : trigger, align: which === 'dates' ? 'center' : 'right' };
      placePopover(pop, current.anchor, current.align, true);
      const inside = (e) => { const p = e.composedPath(); return p.includes(form) || p.includes(datesPop) || p.includes(guestsPop); };
      const onDoc = (e) => { if (!inside(e)) closeAll(); };
      const onKey = (e) => { if (e.key === 'Escape') closeAll(); };
      setTimeout(() => {
        document.addEventListener('click', onDoc);
        document.addEventListener('keydown', onKey);
      });
      window.addEventListener('scroll', reposition, { passive: true });
      window.addEventListener('resize', reposition);
      unbind = () => {
        document.removeEventListener('click', onDoc);
        document.removeEventListener('keydown', onKey);
        window.removeEventListener('scroll', reposition);
        window.removeEventListener('resize', reposition);
      };
    };
    $$('[data-open]', form).forEach((b) => b.addEventListener('click', () => open(b.dataset.open, b)));
    [minus, plus].forEach((b) => b && b.addEventListener('click', () => {
      state.guests = Math.min(maxGuests, Math.max(1, state.guests + Number(b.dataset.step)));
      sync();
      if (opts.onChange) opts.onChange({ ...state });
    }));
    form.addEventListener('submit', (e) => {
      if (!state.checkIn || !state.checkOut) {
        e.preventDefault();
        form.classList.remove('has-error'); void form.offsetWidth; form.classList.add('has-error');
        open('dates', dateBtns[state.checkIn ? 1 : 0] || dateBtns[0]);
        return;
      }
      if (opts.onSubmit) { e.preventDefault(); closeAll(); opts.onSubmit({ ...state }); }
    });
    sync();
    const self = {
      state,
      setOccupied(list) { opts.occupied = list; if (cal) cal.setOccupied(list); },
      setMaxGuests(n) { maxGuests = n; state.guests = Math.min(state.guests, n); sync(); },
      set(s) { Object.assign(state, s); sync(); if (cal) cal.set(state.checkIn, state.checkOut); },
      openDates() { open('dates', dateBtns[0]); },
      close: closeAll,
    };
    // Fechas sin disponibilidad (reservas, bloqueos, Airbnb/Booking) tachadas en el calendario.
    // Se piden al primer contacto con el buscador, para no cargar la página de más.
    // La ficha de un alojamiento pide las suyas (opts.autoOccupied = false).
    if (opts.autoOccupied !== false) {
      let asked = false;
      const load = () => {
        if (asked) return;
        asked = true;
        const from = todayStr();
        api(`/api/occupied?from=${from}&to=${addDays(from, 400)}`).then((r) => self.setOccupied(r.occupied || [])).catch(() => { asked = false; });
      };
      ['pointerenter', 'focusin', 'touchstart'].forEach((ev) => form.addEventListener(ev, load, { passive: true }));
      if (state.checkIn) load(); // ya trae fechas (desde la URL): mostrar la ocupación de inmediato
    }
    return self;
  }

  // ---------- Botón volver arriba ----------
  function initToTop() {
    if (document.body.classList.contains('admin')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'to-top';
    b.setAttribute('aria-label', 'Volver arriba');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>';
    b.addEventListener('click', () => scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }));
    document.body.appendChild(b);
    const onScroll = () => b.classList.toggle('is-visible', scrollY > innerHeight * 1.2);
    addEventListener('scroll', onScroll, { passive: true });
    onScroll();
  }

  // ---------- Lightbox ----------
  function lightbox(images, startIndex = 0, title = '') {
    let i = startIndex;
    const el = document.createElement('div');
    el.className = 'lightbox';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-label', `Galería ${title}`);
    el.innerHTML = `<div class="lightbox__bar"><strong>${esc(title)}</strong><button type="button" data-lb="close" aria-label="Cerrar">✕</button></div>
      <div class="lightbox__stage">${images.map((_, n) => `<div class="lightbox__slide"><img alt="${esc(`${title} — foto ${n + 1}`)}"></div>`).join('')}</div>
      <div class="lightbox__count"></div>
      <button type="button" class="lightbox__prev" data-lb="-1" aria-label="Anterior">‹</button>
      <button type="button" class="lightbox__next" data-lb="1" aria-label="Siguiente">›</button>`;
    // Las fotos van en una fila que se desliza: con el dedo la mueve el navegador, con flechas o teclado se anima.
    const stage = $('.lightbox__stage', el);
    const slides = $$('img', stage);
    const count = $('.lightbox__count', el);
    const load = (n) => { if (slides[n] && !slides[n].getAttribute('src')) slides[n].src = images[n]; };
    const show = () => { load(i); load(i + 1); load(i - 1); count.textContent = `${i + 1} / ${images.length}`; };
    const place = (behavior) => stage.scrollTo({ left: i * stage.clientWidth, behavior });
    let animating = false; let settle;
    const onScroll = () => {
      clearTimeout(settle);
      settle = setTimeout(() => { animating = false; }, 150);
      if (animating) return; // va camino a la foto elegida con la flecha
      const n = Math.max(0, Math.min(images.length - 1, Math.round(stage.scrollLeft / (stage.clientWidth || 1))));
      if (n !== i) { i = n; show(); }
    };
    const onResize = () => place('instant');
    const close = () => { el.remove(); clearTimeout(settle); document.removeEventListener('keydown', key); removeEventListener('resize', onResize); document.body.style.overflow = ''; prev?.focus(); };
    const move = (d) => {
      const from = i;
      i = (i + d + images.length) % images.length;
      for (let n = Math.min(from, i); n <= Math.max(from, i); n += 1) load(n); // de la última a la primera pasa por todas
      show();
      animating = !reduceMotion;
      place(reduceMotion ? 'instant' : 'smooth');
    };
    const key = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') move(1); if (e.key === 'ArrowLeft') move(-1); };
    const prev = document.activeElement;
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lb]');
      if (b) { b.dataset.lb === 'close' ? close() : move(Number(b.dataset.lb)); }
      else if (e.target === el || e.target.classList.contains('lightbox__slide')) close();
    });
    stage.addEventListener('scroll', onScroll, { passive: true });
    stage.addEventListener('touchstart', () => { animating = false; }, { passive: true });
    addEventListener('resize', onResize); // al girar el celular, sigue en la misma foto
    document.addEventListener('keydown', key);
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    show();
    place('instant');
    $('[data-lb="close"]', el).focus();
  }

  window.CC = { KIND_LABEL, KIND_PLURAL, $, $$, api, clp, esc, iso, parse, addDays, diffDays, isDate, fmtShort, fmtLong, todayStr, ICON, cabinCard, RangeCalendar, bindSearch, lightbox, observeReveals, initHScroll, initRail, onFrame, requestTick, reduceMotion };

  document.addEventListener('DOMContentLoaded', () => {
    initHeader();
    observeReveals();
    initMotion();
    initCounters();
    $$('[data-rail]').forEach(initRail);
    initToTop();
    // Videos con botón de reproducir (se cargan sólo al hacer clic)
    $$('[data-video]').forEach((box) => {
      const v = $('video', box);
      $('[data-video-play]', box)?.addEventListener('click', () => {
        box.classList.add('is-playing');
        v.controls = true;
        v.play().catch(() => {});
      });
    });
    // Buscadores genéricos (hero): redirigen a /reservar
    $$('form[data-search]').forEach((f) => { if (!f.dataset.custom) bindSearch(f); });
  });
})();
