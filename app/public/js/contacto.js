document.addEventListener('DOMContentLoaded', () => {
  'use strict';
  const { $, api, esc } = window.CC;
  const form = $('[data-contact]');
  const status = $('[data-status]', form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (!data.name.trim() || !/^\S+@\S+\.\S+$/.test(data.email) || data.message.trim().length < 5) {
      status.innerHTML = '<div class="alert alert--error">Completa tu nombre, un email válido y tu mensaje.</div>';
      return;
    }
    const btn = $('button[type="submit"]', form);
    btn.classList.add('is-loading');
    try {
      await api('/api/contact', { method: 'POST', body: data });
      form.reset();
      status.innerHTML = '<div class="alert alert--ok">¡Gracias! Recibí tu mensaje y te responderé pronto.</div>';
    } catch (err) {
      status.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    } finally {
      btn.classList.remove('is-loading');
    }
  });
});
