/* Panel de administración — todo dato se escapa con esc() antes de insertarlo (los nombres
   de huéspedes y mensajes vienen del público). */
document.addEventListener('DOMContentLoaded', () => {
  'use strict';
  const { $, $$, esc, clp, todayStr, addDays, diffDays, parse, fmtShort } = window.CC;
  let csrf = '';
  let me = '';
  const panel = $('[data-panel]');

  // ---------- API con CSRF ----------
  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch('/api/admin' + path, {
      method,
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...(method !== 'GET' ? { 'X-CSRF-Token': csrf } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = null;
    try { data = await res.json(); } catch { /* vacío */ }
    if (res.status === 401 && path !== '/login' && path !== '/me') { showLogin('Tu sesión expiró. Ingresa nuevamente.'); throw new Error('Sesión expirada'); }
    if (!res.ok) throw new Error((data && data.error) || 'Error');
    return data;
  }

  function toast(msg, error = false) {
    const t = $('[data-toast]');
    t.textContent = msg;
    t.classList.toggle('is-error', error);
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { t.hidden = true; }, 3500);
  }

  // ---------- Modal ----------
  const modal = $('[data-modal]');
  function openModal(title, bodyHtml, buttons = []) {
    $('[data-modal-title]').textContent = title;
    $('[data-modal-body]').innerHTML = bodyHtml;
    const foot = $('[data-modal-foot]');
    foot.innerHTML = '';
    buttons.forEach((b) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `btn ${b.cls || 'btn--outline'}`;
      el.textContent = b.label;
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
  const val = (name) => { const el = $(`[data-modal-body] [name="${name}"]`); return el ? (el.type === 'checkbox' ? el.checked : el.value.trim()) : null; };

  // ---------- Sesión ----------
  function showLogin(msg) {
    $('[data-view="app"]').hidden = true;
    $('[data-view="login"]').hidden = false;
    $('[data-login-status]').innerHTML = msg ? `<div class="alert alert--info">${esc(msg)}</div>` : '';
    $('#l-email').focus();
  }
  function showApp() {
    $('[data-view="login"]').hidden = true;
    $('[data-view="app"]').hidden = false;
    $('[data-me]').textContent = me;
    go(location.hash.slice(1) || 'dashboard');
  }
  $('[data-login]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('button[type="submit"]', f);
    btn.classList.add('is-loading');
    try {
      const r = await api('/login', { method: 'POST', body: { email: f.email.value, password: f.password.value } });
      csrf = r.csrf; me = r.email; f.reset(); showApp();
    } catch (err) {
      $('[data-login-status]').innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    } finally { btn.classList.remove('is-loading'); }
  });
  $('[data-logout]').addEventListener('click', async () => { try { await api('/logout', { method: 'POST' }); } catch { /* */ } csrf = ''; showLogin(); });

  // ---------- Navegación ----------
  const VIEWS = { dashboard, calendar, bookings, cabins, rates, extras, messages, settings };
  function go(tab) {
    if (!VIEWS[tab]) tab = 'dashboard';
    $$('[data-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tab));
    history.replaceState(null, '', '#' + tab);
    panel.innerHTML = '<p class="muted">Cargando…</p>';
    VIEWS[tab]().catch((e) => { panel.innerHTML = `<div class="alert alert--error">${esc(e.message)}</div>`; });
  }
  $$('[data-tab]').forEach((b) => b.addEventListener('click', () => go(b.dataset.tab)));
  addEventListener('hashchange', () => { if (csrf && !$('[data-view="app"]').hidden) go(location.hash.slice(1)); });

  const STATUS = { paid: 'Pagada', manual: 'Manual', pending: 'Pendiente de pago', cancelled: 'Cancelada', expired: 'Expirada', failed: 'Fallida', refunded: 'Reembolsada' };
  const PAY = { webpay: 'Webpay', mercadopago: 'Mercado Pago', transfer: 'Transferencia', manual: 'Manual (panel)' };
  const st = (s) => `<span class="st st--${esc(s)}">${esc(STATUS[s] || s)}</span>`;
  const dshort = (s) => s ? fmtShort(s) : '';
  let cabinsCache = null;
  const getCabins = async (force) => { if (!cabinsCache || force) cabinsCache = await api('/cabins'); return cabinsCache; };

  // ---------- Resumen ----------
  async function dashboard() {
    const d = await api('/dashboard');
    $('[data-env]').hidden = d.webpayEnv !== 'integration';
    const u = $('[data-unread]');
    u.hidden = !d.stats.unreadMessages; u.textContent = d.stats.unreadMessages;
    panel.innerHTML = `
      <div class="ph"><div><h1>Resumen</h1><p>Hoy es ${esc(parse(d.today).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }))}</p></div>
        <div class="ph__actions"><button class="btn btn--primary" data-act="block">Bloquear fechas</button><button class="btn btn--outline" data-act="manual">Reserva manual</button></div></div>
      <div class="kpis">
        <div class="kpi"><span>Ingresos Webpay del mes</span><strong>${clp(d.stats.revenueMonth)}</strong></div>
        <div class="kpi"><span>Reservas con llegada este mes</span><strong>${d.stats.bookingsMonth}</strong></div>
        <div class="kpi"><span>Alojamientos ocupados hoy</span><strong>${d.stats.inHouse}</strong></div>
        <div class="kpi"><span>Pagos online en curso</span><strong>${d.stats.pending}</strong></div>
        <div class="kpi${d.stats.transfersPending ? ' kpi--warn' : ''}"><span>Transferencias por confirmar</span><strong>${d.stats.transfersPending}</strong></div>
        ${d.stats.needsRefund ? `<div class="kpi kpi--warn"><span>Pagos que requieren devolución manual</span><strong>${d.stats.needsRefund}</strong></div>` : ''}
      </div>
      <div class="card"><h2>Próximas llegadas</h2>${d.arrivals.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Llegada</th><th>Salida</th><th>Alojamiento</th><th>Huésped</th><th>Teléfono</th><th>Pers.</th><th>Total</th><th>Estado</th></tr></thead><tbody>
        ${d.arrivals.map((b) => `<tr data-row="${b.id}"><td>${esc(dshort(b.check_in))}</td><td>${esc(dshort(b.check_out))}</td><td>${esc(b.cabin)}</td><td>${esc(b.guest_name)}</td><td>${esc(b.guest_phone)}</td><td>${b.guests}</td><td>${clp(b.total)}</td><td>${st(b.status)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No hay llegadas próximas.</p>'}</div>`;
    bindRows();
    $('[data-act="block"]').addEventListener('click', () => blockModal());
    $('[data-act="manual"]').addEventListener('click', () => manualModal());
  }

  function bindRows() { $$('[data-row]', panel).forEach((r) => r.addEventListener('click', () => bookingModal(Number(r.dataset.row)))); }

  // ---------- Detalle reserva ----------
  async function bookingModal(id) {
    const b = await api('/bookings/' + id);
    const rows = [
      ['Código', b.code], ['Estado', null], ['Alojamiento', b.cabin], ['Fechas', `${b.check_in} → ${b.check_out} (${b.nights} noches)`],
      ['Huéspedes', String(b.guests)], ['Nombre', b.guest_name], ['País', b.guest_country || '—'], ['Email', b.guest_email], ['Teléfono', b.guest_phone], ['RUT/DNI', b.guest_rut || '—'],
      ['Método de pago', PAY[b.payment_method] || b.payment_method], ...(b.status === 'pending' && b.expires_at ? [['Retención hasta', new Date(b.expires_at).toLocaleString('es-CL')]] : []),
      ['Notas', b.notes || '—'], ['Alojamiento $', clp(b.lodging_total)], ...b.extras.map((e) => [`Extra: ${e.name}`, `${e.qty} × ${clp(e.unit_price)} = ${clp(e.total)}`]),
      ['Total', clp(b.total)], ['Origen', b.source === 'admin' ? 'Creada en el panel' : 'Web'],
      ['Pasarela', b.webpay_status ? `${b.webpay_status}${b.webpay_auth_code ? ' · aut. ' + b.webpay_auth_code : ''}${b.webpay_card ? ' · tarjeta ****' + b.webpay_card : ''}` : '—'],
      ['Creada', b.created_at],
    ];
    const html = `<dl class="dl">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v === null ? st(b.status) : esc(v)}</dd>`).join('')}</dl>
      ${b.guest_phone ? `<p><a class="btn btn--outline btn--sm" href="https://wa.me/${esc(b.guest_phone.replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp al huésped</a></p>` : ''}`;
    const btns = [];
    if (b.payment_method === 'transfer' && ['pending', 'expired', 'cancelled'].includes(b.status)) {
      btns.push({ label: 'Confirmar pago recibido', cls: 'btn--primary', onClick: async () => {
        if (!confirm(`¿Confirmas que recibiste la transferencia de ${clp(b.total)}? Se enviará la confirmación al huésped.`)) return true;
        await api(`/bookings/${id}/confirm-payment`, { method: 'POST', body: {} });
        toast('Pago confirmado y reserva pagada'); refresh();
      } });
    }
    if (['paid', 'manual', 'pending'].includes(b.status)) {
      btns.push({ label: 'Cancelar reserva', cls: 'btn--danger', onClick: async () => {
        if (!confirm(`¿Cancelar la reserva ${b.code}? Las fechas quedarán libres.`)) return true;
        const r = await api(`/bookings/${id}/cancel`, { method: 'POST', body: {} });
        toast(r.note || 'Reserva cancelada'); refresh();
      } });
    }
    const canRefund = ['paid', 'cancelled', 'failed'].includes(b.status) && ((b.payment_method === 'webpay' && b.webpay_token && (b.webpay_auth_code || b.webpay_status === 'NEEDS_MANUAL_REFUND')) || (b.payment_method === 'mercadopago' && b.mp_payment_id));
    if (canRefund) {
      btns.push({ label: `Reembolsar por ${PAY[b.payment_method]}`, onClick: async () => {
        const amount = prompt(`Monto a reembolsar (máximo ${b.total}):`, String(b.total));
        if (!amount) return true;
        if (!confirm(`¿Confirmas el reembolso de ${clp(amount)} al huésped? Esta acción no se puede deshacer.`)) return true;
        await api(`/bookings/${id}/refund`, { method: 'POST', body: { amount: Number(amount) } });
        toast('Reembolso solicitado'); refresh();
      } });
    }
    btns.push({ label: 'Cerrar', cls: 'btn--primary' });
    openModal(`Reserva ${b.code}`, html, btns);
  }

  function refresh() { go(location.hash.slice(1) || 'dashboard'); }

  // ---------- Bloqueo / reserva manual ----------
  async function blockModal(pre = {}) {
    const cabs = await getCabins();
    const start = pre.start || todayStr();
    const end = pre.end || addDays(start, 1);
    openModal('Bloquear fechas', `
      <p class="muted">Las fechas bloqueadas no se pueden reservar en la web (mantención, uso personal, reservas por otros canales, etc.). La fecha final es el día en que la cabaña vuelve a estar disponible.</p>
      <div class="grid2">
        <div class="field"><label>Desde (primera noche)</label><input type="date" name="start" value="${esc(start)}"></div>
        <div class="field"><label>Hasta (día de salida)</label><input type="date" name="end" value="${esc(end)}"></div>
        <div class="field full"><label>Motivo (interno)</label><input name="reason" maxlength="200" placeholder="Ej: reservado por Booking, mantención…"></div>
        <div class="field full"><label>Alojamientos</label><div class="cab-checks">
          <label class="chk"><input type="checkbox" data-all> Todos</label>
          ${cabs.map((c) => `<label class="chk"><input type="checkbox" name="cab" value="${c.id}" ${pre.cabinId === c.id ? 'checked' : ''}> ${esc(c.name)}</label>`).join('')}
        </div></div>
      </div>`, [
      { label: 'Cancelar' },
      { label: 'Bloquear', cls: 'btn--primary', onClick: async () => {
        const ids = $$('[data-modal-body] [name="cab"]:checked').map((i) => Number(i.value));
        if (!ids.length) { toast('Elige al menos un alojamiento', true); return true; }
        await api('/blocks', { method: 'POST', body: { cabinIds: ids, start: val('start'), end: val('end'), reason: val('reason') } });
        toast('Fechas bloqueadas'); refresh();
      } },
    ]);
    $('[data-all]').addEventListener('change', (e) => $$('[data-modal-body] [name="cab"]').forEach((i) => { i.checked = e.target.checked; }));
  }

  async function manualModal(pre = {}) {
    const cabs = await getCabins();
    const start = pre.start || todayStr();
    openModal('Reserva manual', `
      <p class="muted">Para reservas recibidas por teléfono, WhatsApp, transferencia u otras plataformas. Ocupa las fechas igual que una reserva web.</p>
      <div class="grid2">
        <div class="field full"><label>Alojamiento</label><select name="cabinId">${cabs.map((c) => `<option value="${c.id}" ${pre.cabinId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Llegada</label><input type="date" name="checkIn" value="${esc(start)}"></div>
        <div class="field"><label>Salida</label><input type="date" name="checkOut" value="${esc(pre.end || addDays(start, 1))}"></div>
        <div class="field"><label>Nombre huésped</label><input name="name" maxlength="100"></div>
        <div class="field"><label>Huéspedes</label><input type="number" name="guests" min="1" max="20" value="2"></div>
        <div class="field"><label>Teléfono</label><input name="phone" maxlength="25"></div>
        <div class="field"><label>Email</label><input name="email" maxlength="150"></div>
        <div class="field"><label>Monto total (CLP)</label><input type="number" name="total" min="0" value="0"></div>
        <div class="field full"><label>Notas</label><input name="notes" maxlength="1000" placeholder="Ej: pagó por transferencia el 50%"></div>
      </div>`, [
      { label: 'Cancelar' },
      { label: 'Crear reserva', cls: 'btn--primary', onClick: async () => {
        await api('/bookings', { method: 'POST', body: {
          cabinId: Number(val('cabinId')), checkIn: val('checkIn'), checkOut: val('checkOut'), name: val('name'), guests: Number(val('guests')),
          phone: val('phone'), email: val('email'), total: Number(val('total')), notes: val('notes'),
        } });
        toast('Reserva creada'); refresh();
      } },
    ]);
  }

  // ---------- Calendario ----------
  let calFrom = null;
  async function calendar() {
    if (!calFrom) { const t = parse(todayStr()); calFrom = todayStr(); calFrom = addDays(calFrom, -((t.getDay() + 6) % 7)); }
    const days = 28;
    const d = await api(`/calendar?from=${calFrom}&days=${days}`);
    const dates = Array.from({ length: days }, (_, i) => addDays(d.from, i));
    const today = todayStr();
    const cellMap = new Map(); // `${cabin}|${date}` -> {type, ref}
    d.bookings.forEach((b) => { for (let x = b.check_in; x < b.check_out; x = addDays(x, 1)) cellMap.set(`${b.cabin_id}|${x}`, { type: b.status, b }); });
    d.blocks.forEach((k) => { for (let x = k.start_date; x < k.end_date; x = addDays(x, 1)) if (!cellMap.has(`${k.cabin_id}|${x}`)) cellMap.set(`${k.cabin_id}|${x}`, { type: 'block', k }); });

    panel.innerHTML = `
      <div class="ph"><div><h1>Calendario</h1><p>Disponibilidad por alojamiento. Haz clic en dos días libres de una cabaña para bloquear o crear una reserva manual.</p></div>
        <div class="ph__actions"><button class="btn btn--outline btn--sm" data-nav="-28">← Anterior</button><button class="btn btn--outline btn--sm" data-nav="0">Hoy</button><button class="btn btn--outline btn--sm" data-nav="28">Siguiente →</button><button class="btn btn--primary btn--sm" data-act="block">Bloquear fechas</button></div></div>
      <div class="cal-legend"><span><i></i>Pagada (web)</span><span><i></i>Manual</span><span><i></i>Pago en curso</span><span><i></i>Bloqueada</span></div>
      <div class="cal-admin"><table><thead><tr><th class="cab">${esc(parse(d.from).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' }))}</th>
        ${dates.map((x) => { const dt = parse(x); const we = dt.getDay() === 5 || dt.getDay() === 6; return `<th class="${we ? 'we' : ''}${x === today ? ' today' : ''}">${['do', 'lu', 'ma', 'mi', 'ju', 'vi', 'sá'][dt.getDay()]}<br>${dt.getDate()}</th>`; }).join('')}</tr></thead>
        <tbody>${d.cabins.map((c) => `<tr><th class="cab">${esc(c.name)}${c.active ? '' : ' <small class="muted">(oculta)</small>'}</th>${dates.map((x) => {
          const m = cellMap.get(`${c.id}|${x}`);
          if (!m) return `<td class="cell" data-cab="${c.id}" data-d="${x}" title="${esc(c.name)} · ${x}"></td>`;
          if (m.type === 'block') return `<td class="occ occ--block" data-block="${m.k.id}" title="Bloqueado: ${esc(m.k.reason || '')}">${x === m.k.start_date || x === d.from ? '■' : ''}</td>`;
          return `<td class="occ occ--${esc(m.type)}" data-booking="${m.b.id}" title="${esc(m.b.guest_name)} · ${esc(m.b.code)}">${x === m.b.check_in || x === d.from ? esc(m.b.guest_name.split(' ')[0]) : ''}</td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="cal-hint" data-cal-hint>Las columnas son noches: una reserva del 10 al 12 ocupa las noches 10 y 11.</p>`;
    $$('.cal-legend i').forEach((i, n) => { i.style.background = ['var(--navy)', 'var(--teal)', 'var(--sky)', '#bbb'][n]; });
    $$('[data-nav]').forEach((b) => b.addEventListener('click', () => { const n = Number(b.dataset.nav); calFrom = n ? addDays(calFrom, n) : null; calendar(); }));
    $('[data-act="block"]').addEventListener('click', () => blockModal());
    $$('[data-booking]').forEach((td) => td.addEventListener('click', () => bookingModal(Number(td.dataset.booking))));
    $$('[data-block]').forEach((td) => td.addEventListener('click', () => {
      const k = d.blocks.find((x) => x.id === Number(td.dataset.block));
      openModal('Bloqueo', `<dl class="dl"><dt>Alojamiento</dt><dd>${esc(d.cabins.find((c) => c.id === k.cabin_id)?.name)}</dd><dt>Noches</dt><dd>${esc(k.start_date)} → ${esc(k.end_date)} (salida)</dd><dt>Motivo</dt><dd>${esc(k.reason || '—')}</dd></dl>`, [
        { label: 'Eliminar bloqueo', cls: 'btn--danger', onClick: async () => { await api('/blocks/' + k.id, { method: 'DELETE' }); toast('Bloqueo eliminado'); refresh(); } },
        { label: 'Cerrar', cls: 'btn--primary' },
      ]);
    }));
    // Selección de rango con dos clics
    let first = null;
    const hint = $('[data-cal-hint]');
    $$('td.cell').forEach((td) => td.addEventListener('click', () => {
      const cab = Number(td.dataset.cab);
      if (!first || first.cab !== cab || td.dataset.d < first.d) {
        $$('td.sel').forEach((x) => x.classList.remove('sel'));
        first = { cab, d: td.dataset.d };
        td.classList.add('sel');
        hint.textContent = 'Ahora haz clic en la última noche del rango (puede ser la misma).';
        return;
      }
      const start = first.d;
      const end = addDays(td.dataset.d, 1);
      $$(`td.cell[data-cab="${cab}"]`).forEach((x) => { if (x.dataset.d >= start && x.dataset.d < end) x.classList.add('sel'); });
      first = null;
      hint.textContent = 'Las columnas son noches: una reserva del 10 al 12 ocupa las noches 10 y 11.';
      const name = d.cabins.find((c) => c.id === cab).name;
      openModal(`${name}: ${diffDays(start, end)} noche(s)`, `<p>Del <strong>${esc(start)}</strong> al <strong>${esc(end)}</strong> (salida). ¿Qué quieres hacer?</p>`, [
        { label: 'Cancelar', onClick: async () => { $$('td.sel').forEach((x) => x.classList.remove('sel')); } },
        { label: 'Reserva manual', onClick: async () => { setTimeout(() => manualModal({ cabinId: cab, start, end })); } },
        { label: 'Bloquear', cls: 'btn--primary', onClick: async () => { setTimeout(() => blockModal({ cabinId: cab, start, end })); } },
      ]);
    }));
  }

  // ---------- Reservas ----------
  async function bookings() {
    panel.innerHTML = `<div class="ph"><div><h1>Reservas</h1><p>Busca por código, nombre, email o teléfono.</p></div><div class="ph__actions"><button class="btn btn--primary" data-act="manual">Reserva manual</button></div></div>
      <div class="toolbar"><input class="input" type="search" data-q placeholder="Buscar…"><select class="input" data-status>
        <option value="active">Activas</option><option value="">Todas</option><option value="paid">Pagadas</option><option value="manual">Manuales</option><option value="pending">Pendientes</option><option value="cancelled">Canceladas</option><option value="failed">Fallidas</option><option value="expired">Expiradas</option><option value="refunded">Reembolsadas</option>
      </select></div><div class="card" data-list><p class="muted">Cargando…</p></div>`;
    $('[data-act="manual"]').addEventListener('click', () => manualModal());
    const load = async () => {
      const q = new URLSearchParams({ q: $('[data-q]').value, status: $('[data-status]').value });
      const rows = await api('/bookings?' + q);
      $('[data-list]').innerHTML = rows.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Código</th><th>Llegada</th><th>Salida</th><th>Alojamiento</th><th>Huésped</th><th>Total</th><th>Estado</th></tr></thead><tbody>
        ${rows.map((b) => `<tr data-row="${b.id}"><td>${esc(b.code)}</td><td>${esc(b.check_in)}</td><td>${esc(b.check_out)}</td><td>${esc(b.cabin)}</td><td>${esc(b.guest_name)}<br><small class="muted">${esc(b.guest_email)}</small></td><td>${clp(b.total)}</td><td>${st(b.status)}</td></tr>`).join('')}
        </tbody></table></div>` : '<p class="muted">Sin resultados.</p>';
      bindRows();
    };
    let t;
    $('[data-q]').addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 300); });
    $('[data-status]').addEventListener('change', load);
    await load();
  }

  // ---------- Cabañas ----------
  async function cabins() {
    const cabs = await getCabins(true);
    panel.innerHTML = `<div class="ph"><div><h1>Cabañas y precios</h1><p>Precio base (domingo a jueves), precio de fin de semana (noches de viernes y sábado), capacidad y visibilidad.</p></div></div>
      ${cabs.map((c) => `<div class="card cab-row"><img src="${esc(c.images[0] || '')}" alt=""><div><h3>${esc(c.name)} ${c.active ? '' : '<span class="st st--cancelled">Oculta</span>'}</h3>
        <p>${clp(c.base_price)} semana · ${clp(c.weekend_price)} fin de semana · hasta ${c.capacity} pers. · incluye ${c.included_guests}, adicional ${clp(c.extra_guest_price)}/noche · mín. ${c.min_nights} noche(s)</p></div>
        <button class="btn btn--outline btn--sm" data-edit="${c.id}">Editar</button></div>`).join('')}`;
    $$('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const c = cabs.find((x) => x.id === Number(b.dataset.edit));
      openModal(`Editar ${c.name}`, `<div class="grid2">
        <div class="field"><label>Nombre</label><input name="name" value="${esc(c.name)}" maxlength="80"></div>
        <div class="field"><label>Frase corta</label><input name="tagline" value="${esc(c.tagline)}" maxlength="160"></div>
        <div class="field"><label>Precio noche (dom–jue)</label><input type="number" name="base_price" value="${c.base_price}" min="1"></div>
        <div class="field"><label>Precio noche (vie–sáb)</label><input type="number" name="weekend_price" value="${c.weekend_price}" min="1"></div>
        <div class="field"><label>Capacidad máxima</label><input type="number" name="capacity" value="${c.capacity}" min="1" max="20"></div>
        <div class="field"><label>Huéspedes incluidos en el precio</label><input type="number" name="included_guests" value="${c.included_guests}" min="1" max="20"></div>
        <div class="field"><label>Cobro por huésped adicional / noche</label><input type="number" name="extra_guest_price" value="${c.extra_guest_price}" min="0"></div>
        <div class="field"><label>Noches mínimas</label><input type="number" name="min_nights" value="${c.min_nights}" min="1" max="30"></div>
        <div class="field"><label>Tamaño (m²)</label><input type="number" name="size_m2" value="${c.size_m2 ?? ''}" min="0"></div>
        <div class="field"><label>Camas</label><input name="beds" value="${esc(c.beds)}" maxlength="160"></div>
        <div class="field full"><label>Descripción</label><textarea name="description" rows="5" maxlength="4000">${esc(c.description)}</textarea></div>
        <div class="field full"><label>Comodidades (una por línea)</label><textarea name="amenities" rows="5">${esc(c.amenities.join('\n'))}</textarea></div>
        <label class="chk full"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Visible y reservable en la web</label>
      </div>`, [
        { label: 'Cancelar' },
        { label: 'Guardar', cls: 'btn--primary', onClick: async () => {
          await api('/cabins/' + c.id, { method: 'PUT', body: {
            name: val('name'), tagline: val('tagline'), description: val('description'), capacity: Number(val('capacity')),
            size_m2: val('size_m2') === '' ? null : Number(val('size_m2')), beds: val('beds'), base_price: Number(val('base_price')),
            weekend_price: Number(val('weekend_price')), included_guests: Number(val('included_guests')), extra_guest_price: Number(val('extra_guest_price')),
            min_nights: Number(val('min_nights')), active: val('active'), amenities: val('amenities').split('\n').map((s) => s.trim()).filter(Boolean),
          } });
          toast('Cambios guardados'); cabins();
        } },
      ]);
    }));
  }

  // ---------- Temporadas ----------
  async function rates() {
    const [list, cabs] = await Promise.all([api('/rates'), getCabins()]);
    panel.innerHTML = `<div class="ph"><div><h1>Temporadas y precios especiales</h1><p>Reemplazan el precio por noche en un rango de fechas (ej: temporada alta, fiestas patrias, Año Nuevo). Pueden exigir noches mínimas.</p></div>
      <div class="ph__actions"><button class="btn btn--primary" data-act="new">Nueva temporada</button></div></div>
      <div class="card">${list.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Nombre</th><th>Alojamiento</th><th>Desde</th><th>Hasta</th><th>Precio/noche</th><th>Mín. noches</th><th></th></tr></thead><tbody>
      ${list.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.cabin || 'Todos')}</td><td>${esc(r.start_date)}</td><td>${esc(r.end_date)}</td><td>${clp(r.price)}</td><td>${r.min_nights || '—'}</td><td><button class="btn btn--danger btn--sm" data-del="${r.id}">Eliminar</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No hay temporadas. Se usan los precios base de cada cabaña.</p>'}</div>`;
    $$('[data-del]').forEach((b) => b.addEventListener('click', async () => { if (!confirm('¿Eliminar esta temporada?')) return; await api('/rates/' + b.dataset.del, { method: 'DELETE' }); toast('Eliminada'); rates(); }));
    $('[data-act="new"]').addEventListener('click', () => openModal('Nueva temporada', `<div class="grid2">
      <div class="field full"><label>Nombre</label><input name="name" placeholder="Temporada alta verano" maxlength="80"></div>
      <div class="field full"><label>Alojamiento</label><select name="cabinId"><option value="">Todos</option>${cabs.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Desde (noche)</label><input type="date" name="start"></div><div class="field"><label>Hasta (noche, inclusive)</label><input type="date" name="end"></div>
      <div class="field"><label>Precio por noche</label><input type="number" name="price" min="1"></div><div class="field"><label>Noches mínimas (opcional)</label><input type="number" name="minNights" min="1" max="30"></div>
      </div>`, [{ label: 'Cancelar' }, { label: 'Crear', cls: 'btn--primary', onClick: async () => {
      await api('/rates', { method: 'POST', body: { name: val('name'), cabinId: val('cabinId') ? Number(val('cabinId')) : null, start: val('start'), end: val('end'), price: Number(val('price')), minNights: val('minNights') ? Number(val('minNights')) : null } });
      toast('Temporada creada'); rates();
    } }]));
  }

  // ---------- Extras ----------
  async function extras() {
    const list = await api('/extras');
    panel.innerHTML = `<div class="ph"><div><h1>Extras y promociones</h1><p>Productos que el huésped puede agregar a su reserva: tinaja, leña, desayuno, late check-out… Marca “Promo” para destacarlo (ej: tinaja a $1 reservando 3+ noches).</p></div>
      <div class="ph__actions"><button class="btn btn--primary" data-act="new">Nuevo extra</button></div></div>
      ${list.map((x) => `<div class="card cab-row">${x.image ? `<img src="${esc(x.image)}" alt="">` : '<span></span>'}<div><h3>${esc(x.name)} ${x.is_promo ? '<span class="st st--manual">Promo</span>' : ''} ${x.active ? '' : '<span class="st st--cancelled">Inactivo</span>'}</h3>
        <p>${clp(x.price)} ${x.pricing === 'per_night' ? 'por noche (todas)' : x.pricing === 'nightly_qty' ? 'por noche elegida' : 'por estadía'}${x.compare_price ? ` (antes ${clp(x.compare_price)})` : ''} · máx. ${x.max_qty} · desde ${x.min_nights} noche(s)${x.valid_from || x.valid_to ? ` · llegadas ${esc(x.valid_from || '…')} a ${esc(x.valid_to || '…')}` : ''}</p></div>
        <button class="btn btn--outline btn--sm" data-edit="${x.id}">Editar</button></div>`).join('')}`;
    const form = (x = {}) => `<div class="grid2">
      <div class="field full"><label>Nombre</label><input name="name" value="${esc(x.name || '')}" maxlength="80"></div>
      <div class="field full"><label>Descripción</label><textarea name="description" rows="3" maxlength="400">${esc(x.description || '')}</textarea></div>
      <div class="field"><label>Precio (CLP)</label><input type="number" name="price" min="1" value="${x.price ?? ''}"></div>
      <div class="field"><label>Precio normal tachado (opcional)</label><input type="number" name="compare_price" min="0" value="${x.compare_price ?? ''}"></div>
      <div class="field"><label>Cobro</label><select name="pricing"><option value="per_stay" ${x.pricing === 'per_night' ? '' : 'selected'}>Por estadía</option><option value="per_night" ${x.pricing === 'per_night' ? 'selected' : ''}>Por noche (todas las noches)</option><option value="nightly_qty" ${x.pricing === 'nightly_qty' ? 'selected' : ''}>Por noche elegida (el huésped elige cuántas)</option></select></div>
      <div class="field"><label>Cantidad máxima</label><input type="number" name="max_qty" min="1" max="20" value="${x.max_qty ?? 1}"></div>
      <div class="field"><label>Requiere mínimo de noches</label><input type="number" name="min_nights" min="1" max="30" value="${x.min_nights ?? 1}"></div>
      <div class="field"><label>Orden</label><input type="number" name="sort" min="0" max="999" value="${x.sort ?? 0}"></div>
      <div class="field"><label>Válido para llegadas desde (opcional)</label><input type="date" name="valid_from" value="${esc(x.valid_from || '')}"></div>
      <div class="field"><label>hasta (opcional)</label><input type="date" name="valid_to" value="${esc(x.valid_to || '')}"></div>
      <div class="field full"><label>Imagen (ruta, opcional)</label><input name="image" value="${esc(x.image || '')}" placeholder="/media/….webp"></div>
      <label class="chk"><input type="checkbox" name="is_promo" ${x.is_promo ? 'checked' : ''}> Es promoción (se destaca)</label>
      <label class="chk"><input type="checkbox" name="active" ${x.active !== false ? 'checked' : ''}> Activo</label></div>`;
    const body = () => ({
      name: val('name'), description: val('description'), price: Number(val('price')), compare_price: val('compare_price') ? Number(val('compare_price')) : null,
      pricing: val('pricing'), max_qty: Number(val('max_qty')), min_nights: Number(val('min_nights')), sort: Number(val('sort')),
      valid_from: val('valid_from') || null, valid_to: val('valid_to') || null, image: val('image') || null, is_promo: val('is_promo'), active: val('active'),
    });
    $('[data-act="new"]').addEventListener('click', () => openModal('Nuevo extra', form(), [{ label: 'Cancelar' }, { label: 'Crear', cls: 'btn--primary', onClick: async () => { await api('/extras', { method: 'POST', body: body() }); toast('Extra creado'); extras(); } }]));
    $$('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const x = list.find((e) => e.id === Number(b.dataset.edit));
      openModal(`Editar ${x.name}`, form(x), [
        { label: 'Eliminar', cls: 'btn--danger', onClick: async () => { if (!confirm('¿Eliminar este extra? Las reservas antiguas conservan su detalle.')) return true; await api('/extras/' + x.id, { method: 'DELETE' }); toast('Eliminado'); extras(); } },
        { label: 'Cancelar' },
        { label: 'Guardar', cls: 'btn--primary', onClick: async () => { await api('/extras/' + x.id, { method: 'PUT', body: body() }); toast('Guardado'); extras(); } },
      ]);
    }));
  }

  // ---------- Mensajes ----------
  async function messages() {
    const list = await api('/messages');
    panel.innerHTML = `<div class="ph"><div><h1>Mensajes</h1><p>Recibidos desde el formulario de contacto.</p></div></div>
      ${list.length ? list.map((m) => `<div class="card"><h2>${esc(m.name)} ${m.read ? '' : '<span class="st st--pending">Nuevo</span>'}</h2>
        <p class="muted">${esc(m.created_at)} · <a href="mailto:${esc(m.email)}">${esc(m.email)}</a>${m.phone ? ' · ' + esc(m.phone) : ''}</p><p data-msg></p>
        ${m.read ? '' : `<button class="btn btn--outline btn--sm" data-read="${m.id}">Marcar como leído</button>`}</div>`).join('') : '<div class="card"><p class="muted">No hay mensajes.</p></div>'}`;
    $$('[data-msg]').forEach((p, i) => { p.textContent = list[i].message; p.style.whiteSpace = 'pre-wrap'; });
    $$('[data-read]').forEach((b) => b.addEventListener('click', async () => { await api(`/messages/${b.dataset.read}/read`, { method: 'POST', body: {} }); messages(); }));
  }

  // ---------- Ajustes ----------
  async function settings() {
    const s = await api('/settings');
    panel.innerHTML = `<div class="ph"><div><h1>Ajustes</h1></div></div>
      <form class="card" data-settings><h2>Reservas</h2><div class="grid3">
        <div class="field"><label>Minutos de retención durante el pago</label><input type="number" name="hold_minutes" min="10" max="60" value="${esc(s.hold_minutes)}"></div>
        <div class="field"><label>Máximo de noches por reserva</label><input type="number" name="max_nights" min="1" max="120" value="${esc(s.max_nights)}"></div>
        <div class="field"><label>Días de anticipación mínima</label><input type="number" name="min_advance_days" min="0" max="60" value="${esc(s.min_advance_days)}"></div>
        <div class="field"><label>Hora check-in</label><input type="time" name="check_in_time" value="${esc(s.check_in_time)}"></div>
        <div class="field"><label>Hora check-out</label><input type="time" name="check_out_time" value="${esc(s.check_out_time)}"></div>
        <div class="field"><label>WhatsApp (sólo números)</label><input name="whatsapp" value="${esc(s.whatsapp)}"></div>
        <div class="field"><label>Teléfono visible</label><input name="phone" value="${esc(s.phone)}"></div>
        <div class="field"><label>Email</label><input name="email" value="${esc(s.email)}"></div>
        <div class="field"><label>Dirección</label><input name="address" value="${esc(s.address)}"></div>
        <div class="field full"><label>Nota sobre niños / huéspedes</label><textarea name="booking_note" rows="3">${esc(s.booking_note)}</textarea></div>
        <div class="field full"><h2>Métodos de pago</h2><div class="cab-checks">
          <label class="chk"><input type="checkbox" name="pay_webpay" ${s.pay_webpay === '1' ? 'checked' : ''}> Webpay ${s._webpayEnv === 'integration' ? '<small class="muted">(modo pruebas)</small>' : ''}</label>
          <label class="chk"><input type="checkbox" name="pay_mercadopago" ${s.pay_mercadopago === '1' ? 'checked' : ''}> Mercado Pago ${s._mpEnabled ? '' : '<small class="muted">(falta MP_ACCESS_TOKEN en el servidor)</small>'}</label>
          <label class="chk"><input type="checkbox" name="pay_transfer" ${s.pay_transfer === '1' ? 'checked' : ''}> Transferencia bancaria</label>
        </div></div>
        <div class="field"><label>Horas para transferir antes de liberar fechas</label><input type="number" name="transfer_hours" min="1" max="72" value="${esc(s.transfer_hours)}"></div>
        <div class="field full"><label>Datos para transferencia (se muestran al huésped)</label><textarea name="transfer_info" rows="6">${esc(s.transfer_info)}</textarea></div>
      </div><button class="btn btn--primary" type="submit">Guardar ajustes</button></form>
      <form class="card" data-pass><h2>Cambiar contraseña</h2><div class="grid3">
        <div class="field"><label>Contraseña actual</label><input type="password" name="current" autocomplete="current-password"></div>
        <div class="field"><label>Nueva contraseña</label><input type="password" name="next" autocomplete="new-password" minlength="12"></div>
        <div class="field"><label>Repetir nueva</label><input type="password" name="next2" autocomplete="new-password"></div>
      </div><p class="muted">Mínimo 12 caracteres, combinando mayúsculas, minúsculas, números o símbolos. Se cerrará tu sesión.</p><button class="btn btn--primary" type="submit">Cambiar contraseña</button></form>
      <div class="card"><h2>Actividad reciente</h2><div data-audit class="table-wrap"></div></div>`;
    $('[data-settings]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      ['pay_webpay', 'pay_mercadopago', 'pay_transfer'].forEach((k) => { body[k] = e.target.elements[k].checked ? '1' : '0'; });
      try { await api('/settings', { method: 'PUT', body }); toast('Ajustes guardados'); } catch (err) { toast(err.message, true); }
    });
    $('[data-pass]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      if (f.next.value !== f.next2.value) return toast('Las contraseñas nuevas no coinciden', true);
      try { await api('/password', { method: 'POST', body: { current: f.current.value, next: f.next.value } }); toast('Contraseña actualizada'); showLogin('Ingresa con tu nueva contraseña.'); } catch (err) { toast(err.message, true); }
    });
    const log = await api('/audit');
    $('[data-audit]').innerHTML = `<table class="t"><thead><tr><th>Fecha (UTC)</th><th>Usuario</th><th>Acción</th><th>IP</th></tr></thead><tbody>${log.slice(0, 50).map((l) => `<tr><td>${esc(l.created_at)}</td><td>${esc(l.actor)}</td><td>${esc(l.action)}</td><td>${esc(l.ip || '')}</td></tr>`).join('')}</tbody></table>`;
  }

  // ---------- Inicio ----------
  (async () => {
    try { const r = await api('/me'); csrf = r.csrf; me = r.email; showApp(); } catch { showLogin(); }
  })();
});
