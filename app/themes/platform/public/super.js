/* Panel superadmin de Tu Reserva Chile. Todo dato se escapa con esc() antes de insertarlo. */
document.addEventListener('DOMContentLoaded', () => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clp = (n) => '$' + Math.round(Number(n) || 0).toLocaleString('es-CL');
  let csrf = '';

  async function api(p, { method = 'GET', body } = {}) {
    const res = await fetch('/api/super' + p, {
      method, credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { const e = new Error(data.error || 'Error'); e.data = data; e.status = res.status; throw e; }
    return data;
  }
  const show = (v) => $$('[data-view]').forEach((el) => { el.hidden = el.dataset.view !== v; });
  function toast(msg, err) { const t = $('[data-toast]'); t.textContent = msg; t.classList.toggle('is-error', !!err); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3500); }

  const modal = $('[data-modal]');
  function openModal(title, html, buttons) {
    $('[data-modal-title]').textContent = title;
    $('[data-modal-body]').innerHTML = html;
    const foot = $('[data-modal-foot]'); foot.innerHTML = '';
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.type = 'button'; el.className = `btn ${b.cls || 'btn--outline'}`; el.textContent = b.label;
      el.addEventListener('click', async () => {
        if (!b.onClick) return modal.close();
        el.classList.add('is-loading');
        try { const keep = await b.onClick(); if (!keep) modal.close(); } catch (e) { toast(e.message, true); } finally { el.classList.remove('is-loading'); }
      });
      foot.appendChild(el);
    });
    modal.showModal();
  }
  $('[data-modal-close]').addEventListener('click', () => modal.close());
  const v = (n) => $(`[data-modal-body] [name="${n}"]`).value.trim();

  // ---------- Ingreso ----------
  $('[data-login]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const msg = $('[data-msg]', f);
    try {
      const r = await api('/login', { method: 'POST', body: { email: f.email.value, password: f.password.value, code: f.code.value.trim() } });
      csrf = r.csrf;
      if (r.enroll) return startEnroll();
      f.reset(); load();
    } catch (err) { msg.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`; if (err.data?.needCode) f.code.focus(); }
  });

  async function startEnroll() {
    show('enroll');
    const r = await api('/2fa/start', { method: 'POST', body: {} });
    $('[data-secret]').textContent = r.secret.replace(/(.{4})/g, '$1 ').trim();
    $('[data-otpauth]').href = r.otpauth;
    $('[data-qr]').src = r.qr;
  }
  $('[data-enroll]').addEventListener('submit', async (e) => {
    e.preventDefault();
    try { const r = await api('/2fa/confirm', { method: 'POST', body: { code: e.target.code.value.trim() } }); csrf = r.csrf; toast('Verificación en dos pasos activada'); load(); } catch (err) { $('[data-msg]', e.target).innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`; }
  });
  $('[data-logout]').addEventListener('click', async () => { await api('/logout', { method: 'POST', body: {} }).catch(() => {}); show('login'); });

  // ---------- Clientes ----------
  async function load() {
    show('app');
    const d = await api('/tenants');
    $('[data-sub]').textContent = `${d.tenants.length} cliente(s) · subdominios de prueba: <cliente>.${d.testBase}${d.tenantMode === 'single' ? ' · ⚠️ este servidor está en modo un-cliente' : ''}`;
    $('[data-list]').innerHTML = d.tenants.map((t) => `<div class="card tenant-card">
      <div class="tenant-card__head"><div><h2>${esc(t.name)} <span class="st ${t.status === 'active' ? 'st--paid' : 'st--cancelled'}">${t.status === 'active' ? 'Activo' : 'Suspendido'}</span> ${t.custom ? '<span class="st st--manual">Diseño a medida</span>' : ''}</h2>
        <p class="muted">${esc(t.slug)} · <a href="${location.protocol}//${esc(t.slug)}.${esc(d.testBase)}" target="_blank" rel="noopener">${esc(t.slug)}.${esc(d.testBase)}</a></p></div></div>
      <div class="kpis kpis--sm">
        <div class="kpi"><span>Alojamientos</span><strong>${t.stats.cabins ?? '—'}</strong></div>
        <div class="kpi"><span>Reservas 30 días</span><strong>${t.stats.bookings30 ?? '—'}</strong></div>
        <div class="kpi"><span>Pagos online 30 días</span><strong>${clp(t.stats.revenue30)}</strong></div>
        <div class="kpi"><span>Admins</span><strong>${t.stats.admins ?? '—'}</strong></div>
      </div>
      <p><strong>Dominios:</strong> ${t.domains.map((x) => `<span class="dom">${esc(x.domain)}${x.primary ? ' ★' : ''} <button type="button" class="dom__x" data-rmdom="${esc(x.domain)}" aria-label="Quitar ${esc(x.domain)}">✕</button></span>`).join(' ') || '<span class="muted">sin dominio propio</span>'}</p>
      <div class="ph__actions">
        <button class="btn btn--outline btn--sm" data-act="domain" data-slug="${esc(t.slug)}">Agregar dominio</button>
        <button class="btn btn--outline btn--sm" data-act="admin" data-slug="${esc(t.slug)}">Crear / reiniciar admin</button>
        <a class="btn btn--outline btn--sm" href="/api/super/tenants/${encodeURIComponent(t.slug)}/export">Descargar respaldo</a>
        <button class="btn btn--outline btn--sm" data-act="status" data-slug="${esc(t.slug)}" data-status="${t.status === 'active' ? 'suspended' : 'active'}">${t.status === 'active' ? 'Suspender' : 'Reactivar'}</button>
        <button class="btn btn--danger btn--sm" data-act="archive" data-slug="${esc(t.slug)}">Archivar</button>
      </div></div>`).join('') || '<div class="card"><p class="muted">Aún no hay clientes.</p></div>';
    const log = await api('/audit');
    $('[data-audit]').innerHTML = `<table class="t"><thead><tr><th>Fecha (UTC)</th><th>Quién</th><th>Acción</th><th>Detalle</th></tr></thead><tbody>${log.map((l) => `<tr><td>${esc(l.created_at)}</td><td>${esc(l.actor)}</td><td>${esc(l.action)}</td><td><small>${esc(l.detail || '')}</small></td></tr>`).join('')}</tbody></table>`;
  }

  $('[data-new]').addEventListener('click', () => openModal('Nuevo cliente', `<div class="grid2">
    <div class="field full"><label>Nombre del alojamiento</label><input name="name" maxlength="120" placeholder="Hostal Los Coihues"></div>
    <div class="field"><label>Identificador (minúsculas, números y guiones)</label><input name="slug" maxlength="40" placeholder="loscoihues"></div>
    <div class="field"><label>Dominio propio (opcional)</label><input name="domain" maxlength="253" placeholder="www.loscoihues.cl"></div></div>
    <p class="muted">Se crea con el tema base y sin alojamientos. Después crea su admin y carga el contenido desde su panel.</p>`, [
    { label: 'Cancelar' },
    { label: 'Crear', cls: 'btn--primary', onClick: async () => { await api('/tenants', { method: 'POST', body: { name: v('name'), slug: v('slug'), domain: v('domain') } }); toast('Cliente creado'); load(); } },
  ]));
  $('[data-modal-body]').addEventListener('input', (e) => {
    if (e.target.name === 'name') { const s = $('[data-modal-body] [name="slug"]'); if (s && !s.dataset.touched) s.value = e.target.value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40); }
    if (e.target.name === 'slug') e.target.dataset.touched = '1';
  });

  $('[data-list]').addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-rmdom]');
    if (rm) {
      if (!confirm(`¿Quitar el dominio ${rm.dataset.rmdom}?`)) return;
      try { await api('/domains/' + encodeURIComponent(rm.dataset.rmdom), { method: 'DELETE' }); toast('Dominio quitado'); load(); } catch (err) { toast(err.message, true); }
      return;
    }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const slug = b.dataset.slug;
    if (b.dataset.act === 'domain') {
      openModal(`Dominio para ${slug}`, `<div class="field"><label>Dominio</label><input name="domain" placeholder="www.ejemplo.cl"></div>
        <label class="chk"><input type="checkbox" name="primary" checked> Dominio principal</label>
        <p class="muted">Recuerda apuntar el DNS del dominio a tu servidor.</p>`, [
        { label: 'Cancelar' },
        { label: 'Agregar', cls: 'btn--primary', onClick: async () => { await api(`/tenants/${slug}/domains`, { method: 'POST', body: { domain: v('domain'), primary: $('[data-modal-body] [name="primary"]').checked } }); toast('Dominio agregado'); load(); } },
      ]);
    } else if (b.dataset.act === 'admin') {
      openModal(`Admin de ${slug}`, '<div class="field"><label>Email del administrador</label><input name="email" type="email"></div><p class="muted">Se generará una contraseña temporal que verás una sola vez. Pídele que la cambie en Ajustes.</p>', [
        { label: 'Cancelar' },
        { label: 'Crear', cls: 'btn--primary', onClick: async () => {
          const r = await api(`/tenants/${slug}/admin`, { method: 'POST', body: { email: v('email') } });
          setTimeout(() => openModal('Contraseña temporal', `<p>Usuario: <strong>${esc(r.email)}</strong></p><p>Contraseña temporal (cópiala ahora, no se volverá a mostrar):</p><p><code class="secret">${esc(r.tempPassword)}</code></p>`, [{ label: 'Listo', cls: 'btn--primary' }]));
        } },
      ]);
    } else if (b.dataset.act === 'status') {
      const s = b.dataset.status;
      if (s === 'suspended' && !confirm(`¿Suspender ${slug}? Su sitio mostrará "no disponible" hasta reactivarlo.`)) return;
      try { await api(`/tenants/${slug}/status`, { method: 'POST', body: { status: s } }); toast(s === 'suspended' ? 'Cliente suspendido' : 'Cliente reactivado'); load(); } catch (err) { toast(err.message, true); }
    } else if (b.dataset.act === 'archive') {
      openModal(`Archivar ${slug}`, `<p>El sitio dejará de existir en la plataforma. Su base de datos <strong>no se borra</strong>: se mueve a la carpeta de archivados.</p><p>Descarga un respaldo antes. Para confirmar, escribe <strong>${esc(slug)}</strong>:</p><div class="field"><input name="confirm"></div>`, [
        { label: 'Cancelar' },
        { label: 'Archivar', cls: 'btn--danger', onClick: async () => { await api(`/tenants/${slug}/archive`, { method: 'POST', body: { confirm: v('confirm') } }); toast('Cliente archivado'); load(); } },
      ]);
    }
  });

  (async () => { try { const r = await api('/me'); csrf = r.csrf; load(); } catch { show('login'); } })();
});
