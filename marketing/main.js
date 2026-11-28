// Web comercial de Tu Reserva Chile.
// ⬇️ DATOS DE CONTACTO, PRECIOS Y EJEMPLO: se cambian sólo aquí.
const SITE = {
  whatsapp: '56995262862',                 // sólo números, con código de país
  email: 'contacto@tureservachile.cl',
  demoUrl: 'https://enriched-lightseagreen-penguin-44.hostingersite.com/',
  prices: { 'essential-month': 19990, 'essential-setup': 190000, 'pro-month': 29990, 'pro-setup': 490000 },
};

document.addEventListener('DOMContentLoaded', () => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clp = (n) => '$' + Math.round(n).toLocaleString('es-CL');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const waLink = (plan) => `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(plan
    ? `Hola, me interesa el plan ${plan} de Tu Reserva Chile para mi alojamiento.`
    : 'Hola, me interesa una web con reservas para mi alojamiento.')}`;

  $$('[data-wa]').forEach((a) => { a.href = waLink(a.dataset.plan); a.target = '_blank'; a.rel = 'noopener'; });
  $$('[data-mail]').forEach((a) => { a.href = `mailto:${SITE.email}?subject=${encodeURIComponent('Web con reservas para mi alojamiento')}`; });
  $$('[data-demo]').forEach((a) => { a.href = SITE.demoUrl; });
  $$('[data-price]').forEach((el) => { const v = SITE.prices[el.dataset.price]; if (v) el.textContent = clp(v); });
  $$('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

  // Teléfono con la web real del ejemplo (se carga al acercarse, para no demorar la portada)
  const frame = $('[data-demo-frame]');
  if (frame) {
    const load = () => { if (!frame.src) frame.src = SITE.demoUrl; };
    if ('IntersectionObserver' in window) new IntersectionObserver((e, o) => { if (e[0].isIntersecting) { load(); o.disconnect(); } }, { rootMargin: '400px' }).observe(frame);
    else load();
  }

  // Calculadora de ahorro
  const calc = $('[data-calc]');
  if (calc) {
    const get = (k) => Number($(`[data-in="${k}"]`, calc).value);
    const upd = () => {
      $('[data-out="price"]', calc).textContent = clp(get('price'));
      $('[data-out="nights"]', calc).textContent = get('nights');
      $('[data-out="fee"]', calc).textContent = `${get('fee')}%`;
      $('[data-saving]', calc).textContent = clp(get('price') * get('nights') * get('fee') / 100);
    };
    calc.addEventListener('input', upd); upd();
  }

  // ---------- Simulación de búsqueda ----------
  // Escritorio: avanza con el scroll mientras la portada queda fija. Celular: se reproduce sola.
  const hero = $('[data-hero]');
  const mock = $('[data-mock]');
  const STAGES = 7;
  const setStage = (n) => { for (let i = 1; i <= STAGES; i++) mock.classList.toggle(`s${i}`, i <= n); hero.classList.toggle('is-done', n >= STAGES); };
  const desktop = matchMedia('(min-width: 1001px)');
  let timer = null;
  function autoplay() {
    clearInterval(timer);
    let n = 0;
    setStage(0);
    timer = setInterval(() => { n = n >= STAGES + 3 ? 0 : n + 1; setStage(Math.min(n, STAGES)); }, 1100);
  }
  function onHeroScroll() {
    if (!desktop.matches) return;
    const r = hero.getBoundingClientRect();
    const total = r.height - innerHeight;
    const p = Math.min(1, Math.max(0, -r.top / total));
    setStage(Math.min(STAGES, Math.floor(p * (STAGES + 1.2))));
    // La ventana sube a medida que avanza la búsqueda, hasta quedar arriba
    mock.style.transform = `translateY(${((1 - p) * 70 - p * 30).toFixed(1)}px) scale(${(0.96 + p * 0.04).toFixed(3)})`;
  }
  function setupHero() {
    if (reduce) { setStage(STAGES); return; }
    if (desktop.matches) { clearInterval(timer); onHeroScroll(); } else { mock.style.transform = ''; autoplay(); }
  }
  desktop.addEventListener('change', setupHero);
  setupHero();

  // ---------- Pasos: línea de progreso y pasos que se encienden ----------
  const steps = $('[data-steps]');
  const stepEls = $$('.step', steps);
  const fill = $('[data-steps-fill]');
  function onStepsScroll() {
    const r = steps.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (innerHeight * 0.8 - r.top) / (r.height + innerHeight * 0.3)));
    if (fill) fill.style.width = `${(p * 100).toFixed(1)}%`;
    stepEls.forEach((s, i) => s.classList.toggle('is-on', reduce || p >= i / stepEls.length + 0.02));
  }

  // ---------- Menú y apariciones ----------
  const nav = $('[data-nav]');
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      nav.classList.toggle('is-solid', scrollY > 30);
      onHeroScroll();
      onStepsScroll();
    });
  };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  onScroll();

  const els = $$('.reveal');
  if (reduce || !('IntersectionObserver' in window)) els.forEach((e) => e.classList.add('in'));
  else {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((e) => {
      const sibs = [...e.parentElement.children].filter((c) => c.classList.contains('reveal'));
      e.style.transitionDelay = `${Math.min(sibs.indexOf(e), 7) * 60}ms`;
      io.observe(e);
    });
  }
});
