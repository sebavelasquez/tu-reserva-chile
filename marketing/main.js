// Web comercial de Tu Reserva Chile.
// ⬇️ DATOS DE CONTACTO Y PRECIOS: se cambian sólo aquí.
const SITE = {
  whatsapp: '56995262862',                 // sólo números, con código de país
  email: 'contacto@tureservachile.cl',
  demoUrl: 'https://enriched-lightseagreen-penguin-44.hostingersite.com/',
  prices: { 'essential-month': 19990, 'essential-setup': 190000, 'pro-month': 29990, 'pro-setup': 490000 },
};

document.addEventListener('DOMContentLoaded', () => {
  const clp = (n) => '$' + Math.round(n).toLocaleString('es-CL');
  const waLink = (plan) => `https://wa.me/${SITE.whatsapp}?text=${encodeURIComponent(plan
    ? `Hola, me interesa el plan ${plan} de Tu Reserva Chile para mi alojamiento.`
    : 'Hola, me interesa una web con reservas para mi alojamiento.')}`;

  document.querySelectorAll('[data-wa]').forEach((a) => { a.href = waLink(a.dataset.plan); a.target = '_blank'; a.rel = 'noopener'; });
  document.querySelectorAll('[data-mail]').forEach((a) => { a.href = `mailto:${SITE.email}?subject=${encodeURIComponent('Web con reservas para mi alojamiento')}`; });
  document.querySelectorAll('[data-demo]').forEach((a) => { a.href = SITE.demoUrl; });
  document.querySelectorAll('[data-price]').forEach((el) => { const v = SITE.prices[el.dataset.price]; if (v) el.textContent = clp(v); });
  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });

  // Calculadora de ahorro en comisiones
  const calc = document.querySelector('[data-calc]');
  if (calc) {
    const get = (k) => Number(calc.querySelector(`[data-in="${k}"]`).value);
    const upd = () => {
      calc.querySelector('[data-out="price"]').textContent = clp(get('price'));
      calc.querySelector('[data-out="nights"]').textContent = get('nights');
      calc.querySelector('[data-out="fee"]').textContent = `${get('fee')}%`;
      calc.querySelector('[data-saving]').textContent = clp(get('price') * get('nights') * get('fee') / 100);
    };
    calc.addEventListener('input', upd);
    upd();
  }

  // Menú sólido al hacer scroll
  const nav = document.querySelector('[data-nav]');
  const onScroll = () => nav.classList.toggle('is-solid', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // Animaciones al hacer scroll (respeta "reducir movimiento")
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const els = [...document.querySelectorAll('.reveal')];
  if (reduce || !('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('in')); }
  else {
    const io = new IntersectionObserver((entries) => entries.forEach((en) => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { rootMargin: '0px 0px -8% 0px' });
    els.forEach((e) => {
      const sibs = [...e.parentElement.children].filter((c) => c.classList.contains('reveal'));
      e.style.transitionDelay = `${Math.min(sibs.indexOf(e), 6) * 70}ms`;
      io.observe(e);
    });
    // Leve inclinación del mockup según el scroll
    const mock = document.querySelector('[data-tilt]');
    if (mock) addEventListener('scroll', () => { const p = Math.min(1, scrollY / 600); mock.style.transform = `perspective(1200px) rotateX(${(6 - p * 6).toFixed(2)}deg) rotateY(${(-10 + p * 10).toFixed(2)}deg) translateY(${(-p * 30).toFixed(1)}px)`; }, { passive: true });
  }
});
