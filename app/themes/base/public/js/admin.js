/* Panel de administración — todo dato se escapa con esc() antes de insertarlo (los nombres
   de huéspedes y mensajes vienen del público). */
document.addEventListener('DOMContentLoaded', () => {
  'use strict';
  const { $, $$, esc, clp, todayStr, addDays, diffDays, parse, fmtShort } = window.CC;
  let csrf = '';
  let me = '';
  let isProtected = false; // cuenta de soporte protegida: además ve Usuarios y crea contraseñas nuevas
  let role = 'support'; // 'owner' = Dueño (todo) · 'support' = Soporte (sin pagos, reembolsos ni usuarios). El servidor es quien lo exige.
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

  // ---------- Ayudas ⓘ: un botón junto a la etiqueta que muestra una explicación corta ----------
  const info = (text) => `<button type="button" class="info" data-info aria-label="¿Qué es esto?" aria-expanded="false">i</button><span class="info__tip" role="note" hidden>${esc(text)}</span>`;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-info]');
    if (!b) return;
    e.preventDefault(); // dentro de un <label>: no activar el campo
    const tip = b.nextElementSibling;
    const open = tip.hidden;
    tip.hidden = !open;
    b.setAttribute('aria-expanded', String(open));
  });

  // La rueda del mouse no cambia números (precios, cantidades): con el campo activo, mover la rueda
  // sólo desplaza la página, sin tocar el valor.
  document.addEventListener('wheel', (e) => {
    const el = e.target.closest?.('input[type="number"]');
    if (el && document.activeElement === el) el.blur();
  }, { passive: true, capture: true });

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

  // ---------- Confirmaciones ----------
  // Pregunta con el diseño del panel (reemplaza a confirm()). Se abre encima de otra ventana si hace falta.
  // text: "¿Pregunta? Explicación opcional". Devuelve true sólo si se acepta; Escape y Volver = false.
  // La respuesta sale del clic mismo, no del evento "close": el navegador puede demorarlo y mezclar dos preguntas.
  const askBox = $('[data-ask]');
  let answer = null; // resuelve la pregunta abierta
  const settle = (yes) => { const done = answer; answer = null; if (askBox.open) askBox.close(); if (done) done(yes); };
  $('[data-ask-ok]').addEventListener('click', (e) => { e.preventDefault(); settle(true); });
  $('[data-ask-no]').addEventListener('click', (e) => { e.preventDefault(); settle(false); });
  askBox.addEventListener('cancel', (e) => { e.preventDefault(); settle(false); }); // Escape
  askBox.addEventListener('close', () => { if (!askBox.open) settle(false); });
  function ask(text, okLabel, danger = false) {
    settle(false); // si quedó otra pregunta abierta, cuenta como "no"
    const cut = text.indexOf('? ') + 1;
    $('[data-ask-title]').textContent = cut ? text.slice(0, cut) : text;
    $('[data-ask-text]').textContent = cut ? text.slice(cut + 1) : '';
    $('[data-ask-body]').hidden = !cut;
    const ok = $('[data-ask-ok]');
    ok.textContent = okLabel;
    ok.className = `btn ${danger ? 'btn--danger' : 'btn--primary'}`;
    askBox.showModal();
    return new Promise((resolve) => { answer = resolve; });
  }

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
    $('[data-me]').innerHTML = esc(me) + (role === 'owner' ? '' : '<br>Usuario Soporte');
    $$('[data-owner]').forEach((b) => { b.hidden = role !== 'owner' && !(isProtected && b.dataset.tab === 'users'); });
    go(location.hash.slice(1) || 'dashboard');
  }
  $('[data-login]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = $('button[type="submit"]', f);
    btn.classList.add('is-loading');
    try {
      const r = await api('/login', { method: 'POST', body: { email: f.email.value, password: f.password.value } });
      csrf = r.csrf; me = r.email; role = r.role; isProtected = r.protected; f.reset(); showApp();
    } catch (err) {
      $('[data-login-status]').innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`;
    } finally { btn.classList.remove('is-loading'); }
  });
  $('[data-logout]').addEventListener('click', async () => { try { await api('/logout', { method: 'POST' }); } catch { /* */ } csrf = ''; showLogin(); });

  // ---------- Navegación ----------
  const VIEWS = { dashboard, calendar, channels, bookings, cabins, site, payments, rates, extras, messages, users, settings };
  const OWNER_TABS = ['payments', 'users'];
  function go(tab) {
    if (!VIEWS[tab] || (role !== 'owner' && OWNER_TABS.includes(tab) && !(isProtected && tab === 'users'))) tab = 'dashboard';
    $$('[data-tab]').forEach((b) => b.classList.toggle('is-active', b.dataset.tab === tab));
    history.replaceState(null, '', '#' + tab);
    panel.onclick = null; // cada vista registra sus propios clics
    panel.onkeydown = null;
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
    $('[data-env]').hidden = !d.testMode;
    const u = $('[data-unread]');
    u.hidden = !d.stats.unreadMessages; u.textContent = d.stats.unreadMessages;
    panel.innerHTML = `
      <div class="ph"><div><h1>Resumen</h1><p>Hoy es ${esc(parse(d.today).toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }))}</p></div>
        <div class="ph__actions"><button class="btn btn--primary" data-act="block">Bloquear fechas</button><button class="btn btn--outline" data-act="manual">Reserva manual</button></div></div>
      <div class="kpis">
        <div class="kpi"><span>Ingresos Webpay del mes</span><strong>${clp(d.stats.revenueMonth)}</strong></div>
        <button type="button" class="kpi kpi--link" data-goto="calendar"><span>Reservas con llegada este mes</span><strong>${d.stats.bookingsMonth}</strong><em>Ver calendario →</em></button>
        <button type="button" class="kpi kpi--link" data-goto="calendar"><span>Alojamientos ocupados hoy</span><strong>${d.stats.inHouse}</strong><em>Ver calendario →</em></button>
        <button type="button" class="kpi kpi--link" data-goto="bookings" data-filter="pending"><span>Pagos online en curso</span><strong>${d.stats.pending}</strong><em>Ver reservas →</em></button>
        <button type="button" class="kpi kpi--link${d.stats.transfersPending ? ' kpi--warn' : ''}" data-goto="bookings" data-filter="pending"><span>Transferencias por confirmar</span><strong>${d.stats.transfersPending}</strong><em>${d.stats.transfersPending ? 'Confirmar pagos →' : 'Ver reservas →'}</em></button>
        ${d.stats.needsRefund ? `<div class="kpi kpi--warn"><span>Pagos que requieren devolución manual</span><strong>${d.stats.needsRefund}</strong></div>` : ''}
      </div>
      <div class="card"><h2>Próximas llegadas</h2>${d.arrivals.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Llegada</th><th>Salida</th><th>Alojamiento</th><th>Huésped</th><th>Teléfono</th><th>Pers.</th><th>Total</th><th>Estado</th></tr></thead><tbody>
        ${d.arrivals.map((b) => `<tr data-row="${b.id}"><td>${esc(dshort(b.check_in))}</td><td>${esc(dshort(b.check_out))}</td><td>${esc(b.cabin)}</td><td>${esc(b.guest_name)}</td><td>${esc(b.guest_phone)}</td><td>${b.guests}</td><td>${clp(b.total)}</td><td>${st(b.status)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No hay llegadas próximas.</p>'}</div>`;
    bindRows();
    $('[data-act="block"]').addEventListener('click', () => blockModal());
    $('[data-act="manual"]').addEventListener('click', () => manualModal());
    $$('[data-goto]', panel).forEach((k) => k.addEventListener('click', () => {
      if (k.dataset.goto === 'calendar') calMonth = null; // mes actual
      bookingsFilter = k.dataset.filter || '';
      go(k.dataset.goto);
    }));
  }

  function bindRows() { $$('[data-row]', panel).forEach((r) => r.addEventListener('click', () => bookingModal(Number(r.dataset.row)))); }

  // ---------- Detalle reserva ----------
  /** Número para wa.me: un celular chileno escrito sin +56 (9 dígitos) también funciona. */
  const waPhone = (t) => { const n = String(t).replace(/\D/g, ''); return /^9\d{8}$/.test(n) ? '56' + n : n; };
  const guideText = (b) => `Hola ${b.guest_name.split(' ')[0]}, ¡gracias por reservar en ${b.siteName}! Tu reserva ${b.code} en ${b.cabin} es del ${dshort(b.check_in)} al ${dshort(b.check_out)}.\n\nAquí está la guía de tu estadía, con horarios, qué traer y las normas del lugar:\n${b.guideUrl}`;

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
      ${b.guest_phone ? `<p class="wa-actions"><a class="btn btn--outline btn--sm" href="https://wa.me/${esc(waPhone(b.guest_phone))}" target="_blank" rel="noopener">WhatsApp al huésped</a>
      ${b.guideUrl ? `<a class="btn btn--primary btn--sm" href="https://wa.me/${esc(waPhone(b.guest_phone))}?text=${encodeURIComponent(guideText(b))}" target="_blank" rel="noopener">Enviar guía por WhatsApp</a>` : ''}</p>` : ''}`;
    const btns = [];
    if (b.payment_method === 'transfer' && ['pending', 'expired', 'cancelled'].includes(b.status)) {
      btns.push({ label: 'Confirmar pago recibido', cls: 'btn--primary', onClick: async () => {
        if (!(await ask(`¿Confirmas que recibiste la transferencia de ${clp(b.total)}? Se enviará la confirmación al huésped.`, 'Sí, la recibí'))) return true;
        await api(`/bookings/${id}/confirm-payment`, { method: 'POST', body: {} });
        toast('Pago confirmado y reserva pagada'); refresh();
      } });
    }
    if (['paid', 'manual', 'pending'].includes(b.status)) {
      btns.push({ label: 'Cancelar reserva', cls: 'btn--danger', onClick: async () => {
        if (!(await ask(`¿Cancelar la reserva ${b.code}? Las fechas quedarán libres.`, 'Cancelar reserva', true))) return true;
        const r = await api(`/bookings/${id}/cancel`, { method: 'POST', body: {} });
        toast(r.note || 'Reserva cancelada'); refresh();
      } });
    }
    const canRefund = ['paid', 'cancelled', 'failed'].includes(b.status) && ((b.payment_method === 'webpay' && b.webpay_token && (b.webpay_auth_code || b.webpay_status === 'NEEDS_MANUAL_REFUND')) || (b.payment_method === 'mercadopago' && b.mp_payment_id));
    if (canRefund && role === 'owner') {
      btns.push({ label: `Reembolsar por ${PAY[b.payment_method]}`, onClick: () => { modal.close(); refundModal(b); return true; } });
    }
    btns.push({ label: 'Cerrar', cls: 'btn--primary' });
    openModal(`Reserva ${b.code}`, html, btns);
  }

  // ---------- Reembolso ----------
  function refundModal(b) {
    const via = PAY[b.payment_method];
    let sending = false; // evita dos devoluciones por un doble clic o Enter repetido
    openModal('Reembolsar pago', `
      <dl class="dl"><dt>Reserva</dt><dd>${esc(b.code)}</dd><dt>Huésped</dt><dd>${esc(b.guest_name)}</dd><dt>Pagado</dt><dd>${clp(b.total)} con ${esc(via)}</dd></dl>
      <div class="field refund__amount"><label for="r-amount">Monto a reembolsar (CLP)</label>
        <input id="r-amount" type="number" name="amount" inputmode="numeric" min="1" max="${b.total}" step="1" value="${b.total}" aria-describedby="r-note"></div>
      <div id="r-note" data-refund-note aria-live="polite"></div>`, [
      { label: 'Volver', onClick: () => { modal.close(); bookingModal(b.id).catch((e) => toast(e.message, true)); return true; } },
      { label: 'Reembolsar', cls: 'btn--primary', onClick: async () => {
        const amount = Number(val('amount'));
        if (sending || !valid(amount)) return true;
        sending = true;
        try { await api(`/bookings/${b.id}/refund`, { method: 'POST', body: { amount } }); } finally { sending = false; }
        toast(`Reembolso de ${clp(amount)} solicitado`); refresh();
      } },
    ]);
    const valid = (n) => Number.isInteger(n) && n >= 1 && n <= b.total;
    const input = $('#r-amount');
    const go2 = $('[data-modal-foot] .btn--primary');
    const paint = () => {
      const n = Number(input.value);
      const ok = valid(n);
      input.setAttribute('aria-invalid', String(!ok));
      go2.disabled = !ok;
      go2.textContent = ok ? `Reembolsar ${clp(n)}` : 'Reembolsar';
      const effect = n === b.total
        ? `La reserva quedará como <strong>Reembolsada</strong>${b.status === 'paid' ? ' y sus fechas se liberarán' : ''}.`
        : b.status === 'paid' ? 'Es una devolución parcial: la reserva seguirá <strong>Pagada</strong> y sus fechas ocupadas.' : 'Es una devolución parcial: el estado de la reserva no cambia.';
      $('[data-refund-note]').innerHTML = ok
        ? `<div class="alert alert--info">${effect} El dinero vuelve al medio de pago del huésped y puede tardar varios días. <strong>No se puede deshacer.</strong></div>`
        : `<div class="alert alert--error">Escribe un monto entre $1 y ${clp(b.total)}, sin decimales.</div>`;
    };
    input.addEventListener('input', paint);
    paint();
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
        <div class="field"><label>Teléfono</label><input type="tel" name="phone" maxlength="25" placeholder="+56 9 1234 5678"></div>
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
  let calView = localStorage.getItem('calView') === 'timeline' ? 'timeline' : 'month';
  const viewSwitch = () => `<div class="seg" role="group" aria-label="Vista del calendario"><button type="button" data-view-btn="month" class="${calView === 'month' ? 'is-on' : ''}">Mes</button><button type="button" data-view-btn="timeline" class="${calView === 'timeline' ? 'is-on' : ''}">Línea de tiempo</button></div>`;
  const bindViewSwitch = () => $$('[data-view-btn]').forEach((b) => b.addEventListener('click', () => { calView = b.dataset.viewBtn; localStorage.setItem('calView', calView); calendar(); }));
  const CAL_COLORS = ['var(--navy)', 'var(--teal)', 'var(--sky)', '#9aa3ad', '#e0607e'];
  const calLegend = () => `<div class="cal-legend"><span><i></i>Pagada (web)</span><span><i></i>Manual</span><span><i></i>Pago en curso</span><span><i></i>Bloqueada</span><span><i></i>Otra plataforma (Airbnb, Booking…)</span></div>`;
  const paintLegend = () => $$('.cal-legend i').forEach((i, n) => { i.style.background = CAL_COLORS[n]; });

  function blockInfo(k, cabins) {
    openModal('Fechas bloqueadas', `<dl class="dl"><dt>Alojamiento</dt><dd>${esc(cabins.find((c) => c.id === k.cabin_id)?.name)}</dd><dt>Noches</dt><dd>${esc(dshort(k.start_date))} → ${esc(dshort(k.end_date))} (salida)</dd><dt>Motivo</dt><dd>${esc(k.reason || '—')}</dd></dl>`, [
      { label: 'Eliminar bloqueo', cls: 'btn--danger', onClick: async () => { if (!(await ask('¿Eliminar el bloqueo? Esas fechas quedarán disponibles en la web.', 'Eliminar bloqueo', true))) return true; await api('/blocks/' + k.id, { method: 'DELETE' }); toast('Bloqueo eliminado'); refresh(); } },
      { label: 'Cerrar', cls: 'btn--primary' },
    ]);
  }
  function externalInfo(e, cabins) {
    openModal(`Ocupado en ${e.source}`, `<dl class="dl"><dt>Alojamiento</dt><dd>${esc(cabins.find((c) => c.id === e.cabin_id)?.name)}</dd><dt>Noches</dt><dd>${esc(dshort(e.start_date))} → ${esc(dshort(e.end_date))} (salida)</dd></dl>
      <p class="muted">Estas fechas vienen del calendario de ${esc(e.source)} y se actualizan solas. Para cambiarlas, hazlo en ${esc(e.source)}.</p>`, [{ label: 'Cerrar', cls: 'btn--primary' }]);
  }
  /** Al terminar de elegir noches: reserva manual o bloqueo. */
  function rangeChoice(cabinId, start, end, cabins) {
    const name = cabinId ? cabins.find((c) => c.id === cabinId).name : 'Fechas elegidas';
    openModal(`${name}: ${diffDays(start, end)} noche(s)`, `<p>Del <strong>${esc(dshort(start))}</strong> al <strong>${esc(dshort(end))}</strong> (día de salida). ¿Qué quieres hacer?</p>`, [
      { label: 'Cancelar', onClick: async () => { $$('.sel, .is-sel').forEach((x) => x.classList.remove('sel', 'is-sel')); } },
      { label: 'Reserva manual', onClick: async () => { setTimeout(() => manualModal({ cabinId, start, end })); } },
      { label: 'Bloquear', cls: 'btn--primary', onClick: async () => { setTimeout(() => blockModal({ cabinId, start, end })); } },
    ]);
  }

  // Vista mensual: un cuadro por día; cada barra de color es una noche ocupada.
  let calMonth = null;
  let calCabin = '';
  async function calendarMonth() {
    if (!calMonth) calMonth = todayStr().slice(0, 8) + '01';
    const first = parse(calMonth);
    const gridStart = addDays(calMonth, -((first.getDay() + 6) % 7));
    const d = await api(`/calendar?from=${gridStart}&days=42`);
    const today = todayStr();
    const single = d.cabins.length === 1;
    if (single) calCabin = String(d.cabins[0].id);
    if (calCabin && !d.cabins.some((c) => String(c.id) === calCabin)) calCabin = '';
    const shown = d.cabins.filter((c) => !calCabin || String(c.id) === calCabin);
    const cabName = (id) => d.cabins.find((c) => c.id === id)?.name || '';
    const nights = new Map(); // fecha → [{type, label, cabin, start, end, ref}]
    const outs = new Map(); // fecha → nombres que salen ese día
    const add = (x, item) => { if (!nights.has(x)) nights.set(x, []); nights.get(x).push(item); };
    const shownIds = new Set(shown.map((c) => c.id));
    d.bookings.filter((b) => shownIds.has(b.cabin_id)).forEach((b) => {
      for (let x = b.check_in; x < b.check_out; x = addDays(x, 1)) add(x, { type: b.status, label: b.guest_name.split(' ')[0], cabin: b.cabin_id, start: b.check_in, end: b.check_out, ref: { booking: b.id } });
      if (!outs.has(b.check_out)) outs.set(b.check_out, []);
      outs.get(b.check_out).push(b.guest_name.split(' ')[0]);
    });
    d.blocks.filter((k) => shownIds.has(k.cabin_id)).forEach((k) => { for (let x = k.start_date; x < k.end_date; x = addDays(x, 1)) add(x, { type: 'block', label: k.reason || 'Bloqueado', cabin: k.cabin_id, start: k.start_date, end: k.end_date, ref: { block: k.id } }); });
    (d.external || []).filter((e) => shownIds.has(e.cabin_id)).forEach((e) => { for (let x = e.start_date; x < e.end_date; x = addDays(x, 1)) add(x, { type: 'external', label: e.source, cabin: e.cabin_id, start: e.start_date, end: e.end_date, ref: { external: e.id } }); });

    const days = Array.from({ length: 42 }, (_, i) => addDays(gridStart, i));
    // Carriles: dentro de cada semana, cada reserva/bloqueo ocupa SIEMPRE la misma fila,
    // así la barra es continua aunque ese día haya otras reservas (llegadas y salidas el mismo día).
    const keyOf = (it) => (it.ref.booking ? `b${it.ref.booking}` : it.ref.block ? `k${it.ref.block}` : `e${it.ref.external}`);
    const laneOf = new Map(); // `${semana}|${clave}` → fila
    const lanesInWeek = [];
    for (let w = 0; w < 6; w++) {
      const week = days.slice(w * 7, w * 7 + 7);
      const segs = new Map(); // clave → { first, last }
      week.forEach((x, i) => (nights.get(x) || []).forEach((it) => {
        const k = keyOf(it);
        const s = segs.get(k) || { first: i, last: i, cabin: it.cabin };
        s.last = i;
        segs.set(k, s);
      }));
      const busyUntil = []; // por fila: último día ocupado
      [...segs.entries()].sort((a, b) => a[1].first - b[1].first || a[1].cabin - b[1].cabin).forEach(([k, s]) => {
        let lane = busyUntil.findIndex((last) => last < s.first);
        if (lane === -1) lane = busyUntil.length;
        busyUntil[lane] = s.last;
        laneOf.set(`${w}|${k}`, lane);
      });
      lanesInWeek[w] = busyUntil.length;
    }
    const monthKey = calMonth.slice(0, 7);
    const title = first.toLocaleDateString('es-CL', { month: 'long', year: 'numeric' });
    panel.innerHTML = `
      <div class="ph"><div><h1>Calendario</h1><p>Cada barra de color es una noche ocupada. Toca una reserva para ver el detalle, o toca un día libre para bloquearlo o anotar una reserva.</p></div>
        <div class="ph__actions">${viewSwitch()}<button class="btn btn--primary btn--sm" data-act="block">Bloquear fechas</button></div></div>
      <div class="toolbar cal-toolbar">
        <button class="btn btn--outline btn--sm" data-mnav="-1" aria-label="Mes anterior">← Anterior</button>
        <h2 class="cal-title">${esc(title.charAt(0).toUpperCase() + title.slice(1))}</h2>
        <button class="btn btn--outline btn--sm" data-mnav="1" aria-label="Mes siguiente">Siguiente →</button>
        <button class="btn btn--outline btn--sm" data-mnav="0">Hoy</button>
        ${single ? '' : `<select class="input" data-cal-cabin aria-label="Alojamiento"><option value="">Todos los alojamientos</option>${d.cabins.map((c) => `<option value="${c.id}" ${String(c.id) === calCabin ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`}
      </div>
      ${calLegend()}
      <div class="cal-month">
        <div class="cal-month__head">${['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'].map((x) => `<div>${x}</div>`).join('')}</div>
        <div class="cal-month__grid">${days.map((x, di) => {
          const dt = parse(x);
          const w = Math.floor(di / 7);
          const items = nights.get(x) || [];
          const weekStart = dt.getDay() === 1;
          const cls = ['cal-day', x.slice(0, 7) !== monthKey ? 'is-out' : '', x === today ? 'is-today' : '', dt.getDay() === 0 || dt.getDay() === 6 ? 'is-we' : ''].join(' ');
          const rows = Array(lanesInWeek[w]).fill(null);
          items.forEach((it) => { rows[laneOf.get(`${w}|${keyOf(it)}`)] = it; });
          const chips = rows.map((it) => {
            if (!it) return '<span class="cal-chip cal-chip--empty" aria-hidden="true"></span>'; // fila libre: mantiene alineadas las demás
            const isStart = x === it.start || weekStart;
            const isEnd = addDays(x, 1) === it.end || dt.getDay() === 0;
            const text = isStart ? `${calCabin || single ? '' : cabName(it.cabin) + ': '}${it.label}` : '';
            const data = it.ref.booking ? `data-booking="${it.ref.booking}"` : it.ref.block ? `data-block="${it.ref.block}"` : `data-external="${it.ref.external}"`;
            return `<span class="cal-chip cal-chip--${esc(it.type)}${isStart ? ' is-start' : ''}${isEnd ? ' is-end' : ''}" ${data} title="${esc(cabName(it.cabin))} · ${esc(it.label)}">${esc(text) || '&nbsp;'}</span>`;
          }).join('');
          const free = shown.length - new Set(items.map((it) => it.cabin)).size;
          const outTxt = outs.has(x) && (single || calCabin) ? `<span class="cal-day__out">Sale ${esc(outs.get(x).join(', '))}</span>` : '';
          const freeTxt = !single && !calCabin && items.length && free > 0 && x >= today ? `<span class="cal-day__free">${free} libre${free > 1 ? 's' : ''}</span>` : '';
          return `<div class="${cls}" data-day="${x}" role="button" tabindex="0" aria-label="${esc(dt.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' }))}${items.length ? ', ' + items.length + ' ocupado(s)' : ', libre'}"><span class="cal-day__n"><span>${dt.getDate()}</span>${outTxt}</span>${chips}${freeTxt}</div>`;
        }).join('')}</div>
      </div>
      <p class="cal-hint" data-cal-hint>Para bloquear o anotar una reserva: toca el día de llegada y luego la última noche. Las fechas de Airbnb/Booking aparecen en rosado y se actualizan solas.</p>`;
    paintLegend();
    bindViewSwitch();
    $('[data-act="block"]').addEventListener('click', () => blockModal({ cabinId: calCabin ? Number(calCabin) : undefined }));
    $$('[data-mnav]').forEach((b) => b.addEventListener('click', () => {
      const n = Number(b.dataset.mnav);
      if (!n) calMonth = null;
      else { const m = parse(calMonth); m.setMonth(m.getMonth() + n); calMonth = `${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`; }
      calendarMonth();
    }));
    $('[data-cal-cabin]')?.addEventListener('change', (e) => { calCabin = e.target.value; calendarMonth(); });
    const hint = $('[data-cal-hint]');
    const hintText = hint.textContent;
    let firstDay = null;
    const pickDay = (x) => {
      if (!firstDay || x < firstDay) {
        $$('.is-sel').forEach((c) => c.classList.remove('is-sel'));
        firstDay = x;
        $(`[data-day="${x}"]`).classList.add('is-sel');
        hint.textContent = 'Ahora toca la última noche (puede ser el mismo día). La salida es al día siguiente.';
        return;
      }
      for (let y = firstDay; y <= x; y = addDays(y, 1)) $(`[data-day="${y}"]`)?.classList.add('is-sel');
      const start = firstDay;
      firstDay = null;
      hint.textContent = hintText;
      rangeChoice(calCabin ? Number(calCabin) : undefined, start, addDays(x, 1), d.cabins);
    };
    panel.onclick = (e) => {
      const chip = e.target.closest('.cal-chip');
      if (chip) {
        if (chip.dataset.booking) return bookingModal(Number(chip.dataset.booking));
        if (chip.dataset.block) return blockInfo(d.blocks.find((k) => k.id === Number(chip.dataset.block)), d.cabins);
        return externalInfo(d.external.find((x) => x.id === Number(chip.dataset.external)), d.cabins);
      }
      const day = e.target.closest('[data-day]');
      if (day) pickDay(day.dataset.day);
    };
    panel.onkeydown = (e) => { const day = e.target.closest('[data-day]'); if (day && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickDay(day.dataset.day); } };
  }

  let calFrom = null;
  async function calendar() {
    if (calView === 'month') return calendarMonth();
    if (!calFrom) { const t = parse(todayStr()); calFrom = todayStr(); calFrom = addDays(calFrom, -((t.getDay() + 6) % 7)); }
    const days = 28;
    const d = await api(`/calendar?from=${calFrom}&days=${days}`);
    const dates = Array.from({ length: days }, (_, i) => addDays(d.from, i));
    const today = todayStr();
    const cellMap = new Map(); // `${cabin}|${date}` -> {type, ref}
    d.bookings.forEach((b) => { for (let x = b.check_in; x < b.check_out; x = addDays(x, 1)) cellMap.set(`${b.cabin_id}|${x}`, { type: b.status, b }); });
    d.blocks.forEach((k) => { for (let x = k.start_date; x < k.end_date; x = addDays(x, 1)) if (!cellMap.has(`${k.cabin_id}|${x}`)) cellMap.set(`${k.cabin_id}|${x}`, { type: 'block', k }); });
    (d.external || []).forEach((e) => { for (let x = e.start_date; x < e.end_date; x = addDays(x, 1)) if (!cellMap.has(`${e.cabin_id}|${x}`)) cellMap.set(`${e.cabin_id}|${x}`, { type: 'external', e }); });

    panel.innerHTML = `
      <div class="ph"><div><h1>Calendario</h1><p>Disponibilidad por alojamiento. Haz clic en dos días libres de una cabaña para bloquear o crear una reserva manual.</p></div>
        <div class="ph__actions">${viewSwitch()}<button class="btn btn--outline btn--sm" data-nav="-28">← Anterior</button><button class="btn btn--outline btn--sm" data-nav="0">Hoy</button><button class="btn btn--outline btn--sm" data-nav="28">Siguiente →</button><button class="btn btn--primary btn--sm" data-act="block">Bloquear fechas</button></div></div>
      <div class="cal-legend"><span><i></i>Pagada (web)</span><span><i></i>Manual</span><span><i></i>Pago en curso</span><span><i></i>Bloqueada</span><span><i></i>Otra plataforma (Airbnb, Booking…)</span></div>
      <div class="cal-admin"><table><thead><tr><th class="cab">${esc(parse(d.from).toLocaleDateString('es-CL', { month: 'long', year: 'numeric' }))}</th>
        ${dates.map((x) => { const dt = parse(x); const we = dt.getDay() === 5 || dt.getDay() === 6; return `<th class="${we ? 'we' : ''}${x === today ? ' today' : ''}">${['do', 'lu', 'ma', 'mi', 'ju', 'vi', 'sá'][dt.getDay()]}<br>${dt.getDate()}</th>`; }).join('')}</tr></thead>
        <tbody>${d.cabins.map((c) => `<tr><th class="cab">${esc(c.name)}${c.active ? '' : ' <small class="muted">(oculta)</small>'}</th>${dates.map((x) => {
          const m = cellMap.get(`${c.id}|${x}`);
          if (!m) return `<td class="cell" data-cab="${c.id}" data-d="${x}" title="${esc(c.name)} · ${x}"></td>`;
          if (m.type === 'external') return `<td class="occ occ--external" title="Ocupado en ${esc(m.e.source)}">${x === m.e.start_date || x === d.from ? esc(m.e.source.slice(0, 3)) : ''}</td>`;
          if (m.type === 'block') return `<td class="occ occ--block" data-block="${m.k.id}" title="Bloqueado: ${esc(m.k.reason || '')}">${x === m.k.start_date || x === d.from ? '■' : ''}</td>`;
          return `<td class="occ occ--${esc(m.type)}" data-booking="${m.b.id}" title="${esc(m.b.guest_name)} · ${esc(m.b.code)}">${x === m.b.check_in || x === d.from ? esc(m.b.guest_name.split(' ')[0]) : ''}</td>`;
        }).join('')}</tr>`).join('')}</tbody></table></div>
      <p class="cal-hint" data-cal-hint>Las columnas son noches: una reserva del 10 al 12 ocupa las noches 10 y 11.</p>`;
    paintLegend();
    bindViewSwitch();
    $$('[data-nav]').forEach((b) => b.addEventListener('click', () => { const n = Number(b.dataset.nav); calFrom = n ? addDays(calFrom, n) : null; calendar(); }));
    $('[data-act="block"]').addEventListener('click', () => blockModal());
    $$('[data-booking]').forEach((td) => td.addEventListener('click', () => bookingModal(Number(td.dataset.booking))));
    $$('[data-block]').forEach((td) => td.addEventListener('click', () => blockInfo(d.blocks.find((x) => x.id === Number(td.dataset.block)), d.cabins)));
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

  // ---------- Airbnb / Booking (calendarios iCal) ----------
  async function channels() {
    const d = await api('/ical');
    const when = (s) => (s ? new Date(s).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca');
    panel.innerHTML = `<div class="ph"><div><h1>Airbnb / Booking</h1><p>Sincroniza la disponibilidad con otras plataformas para evitar reservas dobles. Se actualiza sola cada 30–60 minutos.</p></div>
      <div class="ph__actions"><button class="btn btn--primary" data-sync>Sincronizar ahora</button></div></div>
      <div class="card"><h2>¿Cómo se conecta?</h2><ol class="howto">
        <li><strong>De aquí hacia Airbnb/Booking:</strong> copia el <em>enlace para exportar</em> de cada alojamiento y pégalo en Airbnb (Calendario → Disponibilidad → Conectar otro calendario) o en Booking (Calendario → Sincronizar calendarios → Importar).</li>
        <li><strong>De Airbnb/Booking hacia aquí:</strong> en esas plataformas copia su enlace de <em>exportar</em> (.ics) y agrégalo abajo con "Agregar calendario". Esas fechas quedarán bloqueadas en tu web.</li></ol></div>
      ${d.cabins.map((c) => `<div class="card"><h2>${esc(c.name)}</h2>
        <div class="field"><label>Enlace para exportar (pégalo en Airbnb/Booking; es privado)</label>
          <div class="copy-row"><input readonly value="${esc(c.exportUrl)}" data-copy-src><button type="button" class="btn btn--outline btn--sm" data-copy>Copiar</button><button type="button" class="btn btn--sm btn--danger" data-rotate="${c.id}" title="Genera un enlace nuevo y anula el anterior">Regenerar</button></div></div>
        <table class="t"><thead><tr><th>Calendario importado</th><th>Enlace</th><th>Última sincronización</th><th>Estado</th><th></th></tr></thead><tbody>
          ${c.sources.map((s) => `<tr><td>${esc(s.name)}</td><td><small>${esc(s.url)}</small></td><td>${esc(when(s.last_sync))}</td>
            <td>${s.last_status === 'ok' ? `<span class="st st--paid">OK · ${s.last_count} fechas</span>` : s.last_status ? `<span class="st st--failed" title="${esc(s.last_status)}">Error</span> <small>${esc(s.last_status)}</small>` : '—'}</td>
            <td><button class="btn btn--danger btn--sm" data-rmsrc="${s.id}">Quitar</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">Sin calendarios importados.</td></tr>'}
        </tbody></table>
        <button class="btn btn--outline btn--sm" data-addsrc="${c.id}" data-name="${esc(c.name)}">Agregar calendario</button></div>`).join('')}`;
    panel.onclick = async (e) => {
      const t = e.target;
      if (t.closest('[data-copy]')) {
        const inp = t.closest('.copy-row').querySelector('[data-copy-src]');
        try { await navigator.clipboard.writeText(inp.value); toast('Enlace copiado'); } catch { inp.select(); toast('Selecciona y copia el enlace', true); }
      } else if (t.closest('[data-rotate]')) {
        if (!(await ask('¿Generar un enlace nuevo? El anterior dejará de funcionar y tendrás que actualizarlo en Airbnb/Booking.', 'Generar enlace'))) return;
        await api('/ical/rotate/' + t.closest('[data-rotate]').dataset.rotate, { method: 'POST', body: {} }); toast('Enlace regenerado'); channels();
      } else if (t.closest('[data-rmsrc]')) {
        if (!(await ask('¿Quitar este calendario? Sus fechas dejarán de estar bloqueadas.', 'Quitar calendario', true))) return;
        await api('/ical/sources/' + t.closest('[data-rmsrc]').dataset.rmsrc, { method: 'DELETE' }); toast('Calendario quitado'); channels();
      } else if (t.closest('[data-sync]')) {
        t.classList.add('is-loading');
        try { const r = await api('/ical/sync', { method: 'POST', body: {} }); const bad = r.results.filter((x) => !x.ok); toast(bad.length ? `${bad.length} calendario(s) con error` : 'Calendarios sincronizados', !!bad.length); channels(); } catch (err) { toast(err.message, true); }
      } else if (t.closest('[data-addsrc]')) {
        const b = t.closest('[data-addsrc]');
        openModal(`Agregar calendario · ${b.dataset.name}`, `<div class="grid2">
          <div class="field"><label>Plataforma</label><input name="name" list="ical-names" maxlength="40" value="Airbnb"><datalist id="ical-names"><option>Airbnb</option><option>Booking.com</option><option>Expedia</option><option>Vrbo</option><option>Google Calendar</option></datalist></div>
          <div class="field full"><label>Enlace .ics (exportar) de esa plataforma</label><input name="url" placeholder="https://www.airbnb.cl/calendar/ical/…ics"></div></div>`, [
          { label: 'Cancelar' },
          { label: 'Agregar y sincronizar', cls: 'btn--primary', onClick: async () => {
            const r = await api('/ical/sources', { method: 'POST', body: { cabinId: Number(b.dataset.addsrc), name: val('name'), url: val('url') } });
            toast(r.result.ok ? `Listo: ${r.result.count} fechas importadas` : `Agregado, pero falló la lectura: ${r.result.error}`, !r.result.ok); channels();
          } },
        ]);
      }
    };
  }

  // ---------- Reservas ----------
  let bookingsFilter = ''; // lo fija el Resumen al tocar un recuadro (ej: "pending")
  async function bookings() {
    panel.innerHTML = `<div class="ph"><div><h1>Reservas</h1><p>Busca por código, nombre, email o teléfono.</p></div><div class="ph__actions"><button class="btn btn--primary" data-act="manual">Reserva manual</button></div></div>
      <div class="toolbar"><input class="input" type="search" data-q placeholder="Buscar…"><select class="input" data-status>
        <option value="active">Activas</option><option value="">Todas</option><option value="paid">Pagadas</option><option value="manual">Manuales</option><option value="pending">Pendientes</option><option value="cancelled">Canceladas</option><option value="failed">Fallidas</option><option value="expired">Expiradas</option><option value="refunded">Reembolsadas</option>
      </select></div><div class="card" data-list><p class="muted">Cargando…</p></div>`;
    if (bookingsFilter) { $('[data-status]').value = bookingsFilter; bookingsFilter = ''; }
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

  // ---------- Fotos: subir (reducidas en el navegador) y elegir de la biblioteca ----------
  /** Reduce la imagen a máx. 2000 px y la convierte a WEBP (o JPG) antes de subirla. */
  async function shrink(file) {
    const bmp = await createImageBitmap(file).catch(() => null);
    if (!bmp) throw new Error(`"${file.name}" no es una imagen válida.`);
    const scale = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/webp', 0.82));
    if (blob && blob.type === 'image/webp') return blob;
    return new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
  }
  async function uploadFiles(files) {
    const urls = [];
    for (const f of files) {
      const blob = await shrink(f);
      const res = await fetch('/api/admin/media', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': blob.type, 'X-CSRF-Token': csrf }, body: blob });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'No se pudo subir la foto');
      urls.push(data.url);
    }
    return urls;
  }

  const picker = $('[data-picker]');
  /** Abre la biblioteca de fotos. multiple=true devuelve varias. Resuelve null si se cancela. */
  function pickImages({ multiple = false } = {}) {
    return new Promise((resolve) => {
      const chosen = new Set();
      const body = $('[data-picker-body]');
      const done = (val) => { picker.close(); resolve(val); };
      const load = async () => {
        body.innerHTML = '<p class="muted">Cargando…</p>';
        const list = await api('/media');
        body.innerHTML = `<label class="btn btn--primary upload-btn">Subir fotos<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden data-up></label>
          <p class="muted">Se reducen automáticamente a 2000 px. ${multiple ? 'Puedes elegir varias.' : 'Haz clic en una foto para elegirla.'}</p>
          <div class="media-grid">${list.map((m) => `<button type="button" class="media-item" data-url="${esc(m.url)}"><img src="${esc(m.url)}" alt="" loading="lazy"><span class="media-del" data-del="${esc(m.url)}" title="Eliminar de la biblioteca">✕</span></button>`).join('') || '<p class="muted">Aún no hay fotos. Sube la primera.</p>'}</div>`;
        $('[data-up]', body).addEventListener('change', async (e) => {
          const files = [...e.target.files];
          if (!files.length) return;
          body.insertAdjacentHTML('afterbegin', '<div class="alert alert--info">Subiendo…</div>');
          try { const urls = await uploadFiles(files); urls.forEach((u) => chosen.add(u)); toast(`${urls.length} foto(s) subida(s)`); } catch (err) { toast(err.message, true); }
          await load();
          chosen.forEach((u) => $(`[data-url="${CSS.escape(u)}"]`, body)?.classList.add('is-on'));
        });
      };
      body.onclick = async (e) => {
        const del = e.target.closest('[data-del]');
        if (del) {
          e.stopPropagation();
          if (!(await ask('¿Eliminar esta foto de la biblioteca? Si está en uso en el sitio, dejará de verse.', 'Eliminar foto', true))) return;
          await api('/media/' + del.dataset.del.split('/').pop(), { method: 'DELETE' });
          chosen.delete(del.dataset.del);
          return load();
        }
        const it = e.target.closest('[data-url]');
        if (!it) return;
        if (!multiple) return done(it.dataset.url);
        it.classList.toggle('is-on');
        if (chosen.has(it.dataset.url)) chosen.delete(it.dataset.url); else chosen.add(it.dataset.url);
      };
      $('[data-picker-ok]').hidden = !multiple;
      $('[data-picker-ok]').onclick = () => done([...chosen]);
      $('[data-picker-close]').onclick = () => done(null);
      picker.showModal();
      load().catch((err) => { body.innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`; });
    });
  }

  /** Campo de imagen: miniatura + Elegir/Quitar. Guarda la ruta en un input oculto name=... */
  const imageField = (name, label, value) => `<div class="field img-field" data-img-field><label>${esc(label)}</label>
    <div class="img-field__row"><div class="img-field__thumb">${value ? `<img src="${esc(value)}" alt="">` : '<span>Sin foto</span>'}</div>
    <div class="img-field__btns"><button type="button" class="btn btn--outline btn--sm" data-img-pick>Elegir foto</button><button type="button" class="btn btn--sm btn--danger" data-img-clear ${value ? '' : 'hidden'}>Quitar</button></div></div>
    <input type="hidden" name="${esc(name)}" value="${esc(value || '')}"></div>`;
  function bindImageFields(root) {
    $$('[data-img-field]', root).forEach((f) => {
      const input = $('input[type="hidden"]', f);
      const thumb = $('.img-field__thumb', f);
      const clear = $('[data-img-clear]', f);
      const set = (v) => { input.value = v; thumb.innerHTML = v ? `<img src="${esc(v)}" alt="">` : '<span>Sin foto</span>'; clear.hidden = !v; };
      $('[data-img-pick]', f).addEventListener('click', async () => { const v = await pickImages(); if (v) set(v); });
      clear.addEventListener('click', () => set(''));
    });
  }

  // ---------- Alojamientos ----------
  const KINDS = { cabana: 'Cabaña', domo: 'Domo', habitacion: 'Habitación', departamento: 'Departamento', casa: 'Casa', glamping: 'Glamping', tinyhouse: 'Tiny house', camping: 'Camping' };
  async function cabins() {
    const cabs = await getCabins(true);
    panel.innerHTML = `<div class="ph"><div><h1>Alojamientos y precios</h1><p>Precio base (domingo a jueves), fin de semana (noches de viernes y sábado), capacidad, fotos y visibilidad.</p></div>
      <div class="ph__actions"><button class="btn btn--primary" data-new>Nuevo alojamiento</button></div></div>
      ${cabs.map((c) => `<div class="card cab-row">${c.images[0] ? `<img src="${esc(c.images[0])}" alt="">` : '<span class="cab-row__noimg"></span>'}<div><h3>${esc(c.name)} ${c.active ? '' : '<span class="st st--cancelled">Oculto</span>'}</h3>
        <p>${esc(KINDS[c.kind] || c.kind)} · ${clp(c.base_price)} semana · ${clp(c.weekend_price)} fin de semana · hasta ${c.capacity} pers. · ${c.images.length} foto(s)</p></div>
        <button class="btn btn--outline btn--sm" data-edit="${c.id}">Editar</button></div>`).join('') || '<div class="card"><p class="muted">Aún no hay alojamientos. Crea el primero.</p></div>'}`;
    $('[data-new]').addEventListener('click', () => cabinModal(null));
    $$('[data-edit]').forEach((b) => b.addEventListener('click', () => cabinModal(cabs.find((x) => x.id === Number(b.dataset.edit)))));
  }

  function cabinModal(c) {
    const isNew = !c;
    c = c || { name: '', tagline: '', description: '', kind: 'cabana', bedrooms: 1, capacity: 2, size_m2: null, beds: '', base_price: 50000, weekend_price: 50000, included_guests: 2, extra_guest_price: 0, min_nights: 1, active: true, amenities: [], images: [] };
    let images = [...c.images];
    openModal(isNew ? 'Nuevo alojamiento' : `Editar ${c.name}`, `<div class="grid2">
      <div class="field"><label>Nombre</label><input name="name" value="${esc(c.name)}" maxlength="80"></div>
      <div class="field"><label>Tipo</label><select name="kind">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${c.kind === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="field full"><label>Frase corta</label><input name="tagline" value="${esc(c.tagline)}" maxlength="160"></div>
      <div class="field"><label>Precio noche (dom–jue)</label><input type="number" name="base_price" value="${c.base_price}" min="1"></div>
      <div class="field"><label>Precio noche (vie–sáb) ${info('Se cobra las noches de viernes y sábado. Si cobras lo mismo toda la semana, pon el mismo valor que dom–jue.')}</label><input type="number" name="weekend_price" value="${c.weekend_price}" min="1"></div>
      <div class="field"><label>Capacidad máxima</label><input type="number" name="capacity" value="${c.capacity}" min="1" max="20"></div>
      <div class="field"><label>Huéspedes incluidos en el precio ${info('Cuántas personas incluye el precio por noche. Si vienen más, se suma el cobro por huésped adicional.')}</label><input type="number" name="included_guests" value="${c.included_guests}" min="1" max="20"></div>
      <div class="field"><label>Cobro por huésped adicional / noche ${info('Lo que se suma por cada persona extra, por noche. Pon 0 si no cobras extra.')}</label><input type="number" name="extra_guest_price" value="${c.extra_guest_price}" min="0"></div>
      <div class="field"><label>Noches mínimas ${info('No se puede reservar menos noches que esto. En Temporadas puedes pedir otro mínimo para fechas especiales.')}</label><input type="number" name="min_nights" value="${c.min_nights}" min="1" max="30"></div>
      <div class="field"><label>Habitaciones</label><input type="number" name="bedrooms" value="${c.bedrooms}" min="0" max="20"></div>
      <div class="field"><label>Tamaño (m²)</label><input type="number" name="size_m2" value="${c.size_m2 ?? ''}" min="0"></div>
      <div class="field full"><label>Camas</label><input name="beds" value="${esc(c.beds)}" maxlength="160" placeholder="1 cama doble · 2 individuales"></div>
      <div class="field full"><label>Descripción</label><textarea name="description" rows="5" maxlength="4000">${esc(c.description)}</textarea></div>
      <div class="field full"><label>Comodidades (una por línea) ${info('Escribe una por línea. Si la empiezas con un emoji (ej: 🔥 Chimenea a leña), en la web se muestra ese emoji.')}</label><textarea name="amenities" rows="5">${esc(c.amenities.join('\n'))}</textarea></div>
      <div class="field full"><label>Fotos <small>(la primera es la portada; arrastra con las flechas para ordenar)</small></label><div class="gal-edit" data-gal></div>
        <button type="button" class="btn btn--outline btn--sm" data-gal-add>Agregar fotos</button></div>
      <label class="chk full"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> Visible y reservable en la web</label>
    </div>`, [
      ...(isNew ? [] : [{ label: 'Eliminar', cls: 'btn--danger', onClick: async () => {
        if (!(await ask(`¿Eliminar "${c.name}"? Sólo se puede si no tiene reservas.`, 'Eliminar alojamiento', true))) return true;
        await api('/cabins/' + c.id, { method: 'DELETE' }); toast('Eliminado'); cabins();
      } }]),
      { label: 'Cancelar' },
      { label: isNew ? 'Crear' : 'Guardar', cls: 'btn--primary', onClick: async () => {
        const body = {
          name: val('name'), kind: val('kind'), tagline: val('tagline'), description: val('description'), capacity: Number(val('capacity')),
          bedrooms: Number(val('bedrooms')), size_m2: val('size_m2') === '' ? null : Number(val('size_m2')), beds: val('beds'),
          base_price: Number(val('base_price')), weekend_price: Number(val('weekend_price')), included_guests: Number(val('included_guests')),
          extra_guest_price: Number(val('extra_guest_price')), min_nights: Number(val('min_nights')), active: val('active'),
          amenities: val('amenities').split('\n').map((s) => s.trim()).filter(Boolean), images,
        };
        await api(isNew ? '/cabins' : '/cabins/' + c.id, { method: isNew ? 'POST' : 'PUT', body });
        cabinsCache = null; toast(isNew ? 'Alojamiento creado' : 'Cambios guardados'); cabins();
      } },
    ]);
    const gal = $('[data-gal]');
    const draw = () => {
      gal.innerHTML = images.map((u, i) => `<div class="gal-item"><img src="${esc(u)}" alt=""><div class="gal-item__btns">
        <button type="button" data-mv="${i}" data-d="-1" ${i ? '' : 'disabled'} aria-label="Mover antes">‹</button>
        <button type="button" data-rm="${i}" aria-label="Quitar">✕</button>
        <button type="button" data-mv="${i}" data-d="1" ${i < images.length - 1 ? '' : 'disabled'} aria-label="Mover después">›</button></div></div>`).join('') || '<p class="muted">Sin fotos.</p>';
    };
    gal.addEventListener('click', (e) => {
      const rm = e.target.closest('[data-rm]');
      const mv = e.target.closest('[data-mv]');
      if (rm) images.splice(Number(rm.dataset.rm), 1);
      if (mv) { const i = Number(mv.dataset.mv); const j = i + Number(mv.dataset.d); [images[i], images[j]] = [images[j], images[i]]; }
      draw();
    });
    $('[data-gal-add]').addEventListener('click', async () => {
      const urls = await pickImages({ multiple: true });
      if (urls) { images = [...images, ...urls.filter((u) => !images.includes(u))].slice(0, 30); draw(); }
    });
    draw();
  }

  // ---------- Mi sitio (textos, fotos, colores y secciones) ----------
  async function site() {
    const { content: c, fonts, tenant, editable } = await api('/content');
    const t = (name, label, value, max, area) => `<div class="field${area ? ' full' : ''}"><label>${esc(label)}</label>${area
      ? `<textarea name="${name}" rows="${area}" maxlength="${max}">${esc(value)}</textarea>`
      : `<input name="${name}" value="${esc(value)}" maxlength="${max}">`}</div>`;
    const color = (name, label, value) => `<div class="field"><label>${esc(label)}</label><div class="color-row"><input type="color" name="${name}" value="${esc(value)}"><code>${esc(value)}</code></div></div>`;
    const font = (name, label, value) => `<div class="field"><label>${esc(label)}</label><select name="${name}">${fonts.map((f) => `<option ${f === value ? 'selected' : ''}>${esc(f)}</option>`).join('')}</select></div>`;
    const sec = (k, label) => `<label class="chk"><input type="checkbox" name="sec_${k}" ${c.sections[k] ? 'checked' : ''}> ${esc(label)}</label>`;
    const custom = !!tenant.custom;
    const rv = c.reviews;
    const num = (name, label, value, step, max) => `<div class="field"><label>${esc(label)}</label><input type="number" name="${name}" value="${esc(value)}" min="0" max="${max}" step="${step}"></div>`;
    panel.innerHTML = `<div class="ph"><div><h1>Mi sitio</h1><p>Textos, fotos, colores y secciones de ${esc(tenant.name)}. Los cambios se ven al recargar la web.</p></div>
      <div class="ph__actions"><a class="btn btn--outline" href="/" target="_blank" rel="noopener">Ver sitio</a></div></div>
      ${custom ? '<div class="alert alert--info">Este sitio tiene un <strong>diseño a medida</strong>. Aquí aparece sólo lo que puedes cambiar tú. Los demás textos y fotos son parte del diseño: si quieres cambiarlos, escríbenos.</div>' : ''}
      <form data-site>
        <div class="card" data-mixed><h2>Marca y colores</h2><div class="grid3">
          ${t('brand.tagline', 'Frase de la marca', c.brand.tagline, 120)}
          ${color('theme.primary', 'Color principal (botones)', c.theme.primary)}
          ${color('theme.dark', 'Color oscuro (títulos, menú)', c.theme.dark)}
          ${color('theme.accent', 'Color de acento', c.theme.accent)}
          ${font('theme.font_body', 'Tipografía de textos', c.theme.font_body)}
          ${font('theme.font_display', 'Tipografía de etiquetas', c.theme.font_display)}
          ${imageField('brand.logo', 'Logo (cuadrado)', c.brand.logo)}
        </div></div>
        <div class="card" data-use="hero"><h2>Portada</h2><div class="grid2">
          ${t('hero.eyebrow', 'Texto pequeño superior', c.hero.eyebrow, 80)}${t('hero.title', 'Título principal', c.hero.title, 140)}
          ${t('hero.subtitle', 'Bajada', c.hero.subtitle, 260, 2)}${imageField('hero.image', 'Foto de portada (horizontal, grande)', c.hero.image)}
        </div></div>
        <div class="card" data-use="intro"><h2>Bienvenida (inicio)</h2><div class="grid2">
          ${t('intro.eyebrow', 'Texto pequeño', c.intro.eyebrow, 80)}${t('intro.title', 'Título', c.intro.title, 140)}
          ${t('intro.text', 'Texto (párrafos separados por una línea en blanco)', c.intro.text, 2000, 5)}
          ${t('intro.chips', 'Destacados (uno por línea, máx. 6)', c.intro.chips.join('\n'), 400, 4)}${imageField('intro.image', 'Foto', c.intro.image)}
        </div></div>
        <div class="card" data-use="about"><h2>Sobre nosotros</h2><div class="grid2">
          ${t('about.title', 'Título de la página (y del menú)', c.about.title, 80)}${t('about.host_name', 'Nombre del anfitrión (opcional)', c.about.host_name, 60)}
          ${t('about.text', 'Historia (párrafos separados por una línea en blanco)', c.about.text, 6000, 8)}${imageField('about.image', 'Foto', c.about.image)}
        </div></div>
        <div class="card" data-use="stays"><h2>Página de alojamientos</h2><div class="grid2">
          ${t('stays.title', 'Título', c.stays.title, 120)}${t('stays.text', 'Texto', c.stays.text, 600, 3)}${imageField('stays.image', 'Foto de cabecera', c.stays.image)}
        </div></div>
        <div class="card" data-use="explore"><h2>Qué hacer en la zona</h2><div class="grid2">
          ${t('explore.title', 'Título', c.explore.title, 120)}${t('explore.text', 'Texto', c.explore.text, 600, 3)}${imageField('explore.image', 'Foto de cabecera', c.explore.image)}
        </div><h3 class="h3">Lugares</h3><div data-items></div><button type="button" class="btn btn--outline btn--sm" data-add-item>Agregar lugar</button></div>
        <div class="card" data-use="quote"><h2>Cita destacada</h2><div class="grid2">
          ${t('quote.text', 'Frase', c.quote.text, 300, 2)}${t('quote.author', 'Autor', c.quote.author, 80)}${imageField('quote.image', 'Foto de fondo', c.quote.image)}
        </div></div>
        <div class="card" data-mixed><h2>Ubicación y redes</h2><div class="grid2">
          ${t('location.title', 'Título', c.location.title, 120)}${t('location.map_query', 'Mapa: enlace de Google Maps, o nombre y comuna (ej: "Cabañas X, Pucón")', c.location.map_query, 2000)}
          ${t('location.text', 'Cómo llegar', c.location.text, 800, 3)}
          ${t('social.instagram', 'Instagram (https://www.instagram.com/…)', c.social.instagram, 200)}${t('social.facebook', 'Facebook (https://www.facebook.com/…)', c.social.facebook, 200)}
        </div><p class="muted">Teléfono, WhatsApp, email y dirección se editan en Ajustes.</p></div>
        <div class="card" data-use="reviews"><h2>Opiniones reales</h2>
          <p class="muted">Copia aquí la nota y las reseñas de tu anuncio (Airbnb, Booking, Google). Se muestran con números animados. Actualízalas cuando lleguen reseñas nuevas.</p>
          <div class="grid3">
            ${t('reviews.title', 'Título', rv.title, 120)}${t('reviews.source', 'Fuente (ej: Airbnb)', rv.source, 40)}${t('reviews.url', 'Enlace al anuncio (https://…)', rv.url, 300)}
            ${num('reviews.rating', 'Nota general (0 a 5, ej: 4.98)', rv.rating, '0.01', 5)}${num('reviews.count', 'N° de reseñas', rv.count, '1', 100000)}${t('reviews.badge', 'Distinción (ej: Superanfitriona)', rv.badge, 90)}
            ${t('reviews.text', 'Texto breve (opcional)', rv.text, 400, 2)}
            ${t('reviews.categories', 'Notas por categoría (una por línea: "Limpieza: 5.0")', rv.categories.map((x) => `${x.label}: ${x.score}`).join('\n'), 600, 6)}
            ${t('reviews.highlights', 'Lo más mencionado (una por línea: "Hospitalidad: 41")', rv.highlights.map((x) => `${x.label}: ${x.count}`).join('\n'), 600, 6)}
          </div>
          <h3 class="h3">Reseñas</h3><div data-reviews></div><button type="button" class="btn btn--outline btn--sm" data-add-review>Agregar reseña</button></div>
        <div class="card" data-mixed><h2>Secciones visibles en el inicio</h2><div class="cab-checks">
          ${sec('intro', 'Bienvenida')}${sec('stays', 'Alojamientos')}${sec('promo', 'Promoción')}${sec('explore', 'Qué hacer')}${sec('quote', 'Cita')}${sec('location', 'Ubicación')}${sec('reviews', 'Opiniones')}
        </div></div>
        <div class="card" data-use="seo"><h2>Buscadores (SEO)</h2><div class="grid2">
          ${t('seo.home_title', 'Título del inicio en Google', c.seo.home_title, 90)}${t('seo.home_description', 'Descripción en Google', c.seo.home_description, 200, 2)}
        </div></div>
        <div class="sticky-save"><button class="btn btn--primary btn--lg" type="submit">Guardar cambios</button></div>
      </form>`;
    const form = $('[data-site]');
    let items = c.explore.items.map((x) => ({ ...x }));
    const itemsBox = $('[data-items]');
    const drawItems = () => {
      itemsBox.innerHTML = items.map((it, i) => `<div class="item-card" data-i="${i}"><div class="grid2">
        <div class="field"><label>Nombre</label><input data-k="title" value="${esc(it.title)}" maxlength="100"></div>
        <div class="field"><label>Etiqueta (ej: "A 7 km")</label><input data-k="tag" value="${esc(it.tag)}" maxlength="60"></div>
        <div class="field full"><label>Descripción</label><textarea data-k="text" rows="3" maxlength="1200">${esc(it.text)}</textarea></div>
        ${imageField(`item_img_${i}`, 'Foto', it.image)}</div>
        <button type="button" class="btn btn--danger btn--sm" data-rm-item="${i}">Quitar lugar</button></div>`).join('') || '<p class="muted">Sin lugares. Si no agregas ninguno, la sección "Qué hacer" se oculta.</p>';
      bindImageFields(itemsBox);
    };
    const readItems = () => $$('.item-card', itemsBox).map((card, i) => ({
      title: $('[data-k="title"]', card).value, tag: $('[data-k="tag"]', card).value, text: $('[data-k="text"]', card).value,
      image: $(`[name="item_img_${i}"]`, card).value,
    }));
    itemsBox.addEventListener('click', (e) => { const b = e.target.closest('[data-rm-item]'); if (b) { items = readItems(); items.splice(Number(b.dataset.rmItem), 1); drawItems(); } });
    $('[data-add-item]').addEventListener('click', () => { items = readItems(); if (items.length >= 12) return toast('Máximo 12 lugares', true); items.push({ title: '', tag: '', text: '', image: '' }); drawItems(); });
    drawItems();

    // Reseñas copiadas por el dueño (nombre, origen, fecha, estrellas, texto)
    let reviews = rv.items.map((x) => ({ ...x }));
    const revBox = $('[data-reviews]');
    const drawReviews = () => {
      revBox.innerHTML = reviews.map((r, i) => `<div class="item-card review-card" data-i="${i}"><div class="grid3">
        <div class="field"><label>Nombre</label><input data-k="name" value="${esc(r.name)}" maxlength="60"></div>
        <div class="field"><label>De dónde es (opcional)</label><input data-k="origin" value="${esc(r.origin)}" maxlength="60"></div>
        <div class="field"><label>Fecha (ej: octubre 2026)</label><input data-k="date" value="${esc(r.date)}" maxlength="40"></div>
        <div class="field"><label>Estrellas</label><select data-k="stars">${[5, 4, 3, 2, 1].map((n) => `<option value="${n}" ${n === r.stars ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="field full"><label>Reseña</label><textarea data-k="text" rows="3" maxlength="1500">${esc(r.text)}</textarea></div></div>
        <button type="button" class="btn btn--danger btn--sm" data-rm-review="${i}">Quitar reseña</button></div>`).join('') || '<p class="muted">Sin reseñas. Si no agregas ninguna, se muestran sólo las notas.</p>';
    };
    const readReviews = () => $$('.review-card', revBox).map((card) => ({
      name: $('[data-k="name"]', card).value, origin: $('[data-k="origin"]', card).value, date: $('[data-k="date"]', card).value,
      stars: Number($('[data-k="stars"]', card).value), text: $('[data-k="text"]', card).value,
    }));
    revBox.addEventListener('click', (e) => { const b = e.target.closest('[data-rm-review]'); if (b) { reviews = readReviews(); reviews.splice(Number(b.dataset.rmReview), 1); drawReviews(); } });
    $('[data-add-review]').addEventListener('click', () => { reviews = readReviews(); if (reviews.length >= 30) return toast('Máximo 30 reseñas', true); reviews.push({ name: '', origin: '', date: '', stars: 5, text: '' }); drawReviews(); });
    drawReviews();
    // "Etiqueta: número" por línea → [{ label, n }]
    const pairs = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = /^(.*?)[:=]\s*([\d.,]+)\s*$/.exec(l);
      return m ? { label: m[1].trim(), n: Number(m[2].replace(',', '.')) } : null;
    }).filter((x) => x && x.label && Number.isFinite(x.n));
    if (editable) hideUnused(form, editable);
    bindImageFields(form);
    $$('input[type="color"]', form).forEach((i) => i.addEventListener('input', () => { i.nextElementSibling.textContent = i.value; }));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = form.elements;
      const g = (n) => f[n].value;
      const body = {
        theme: { primary: g('theme.primary'), dark: g('theme.dark'), accent: g('theme.accent'), font_body: g('theme.font_body'), font_display: g('theme.font_display') },
        brand: { tagline: g('brand.tagline'), logo: g('brand.logo') },
        hero: { eyebrow: g('hero.eyebrow'), title: g('hero.title'), subtitle: g('hero.subtitle'), image: g('hero.image') },
        intro: { eyebrow: g('intro.eyebrow'), title: g('intro.title'), text: g('intro.text'), image: g('intro.image'), chips: g('intro.chips').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 6) },
        about: { title: g('about.title'), host_name: g('about.host_name'), text: g('about.text'), image: g('about.image') },
        stays: { title: g('stays.title'), text: g('stays.text'), image: g('stays.image') },
        explore: { title: g('explore.title'), text: g('explore.text'), image: g('explore.image'), items: readItems().filter((it) => it.title.trim()) },
        quote: { text: g('quote.text'), author: g('quote.author'), image: g('quote.image') },
        location: { title: g('location.title'), text: g('location.text'), map_query: g('location.map_query') },
        social: { instagram: g('social.instagram'), facebook: g('social.facebook') },
        reviews: {
          title: g('reviews.title'), text: g('reviews.text'), source: g('reviews.source'), url: g('reviews.url'),
          rating: Number(g('reviews.rating') || 0), count: Number(g('reviews.count') || 0), badge: g('reviews.badge'),
          categories: pairs(g('reviews.categories')).slice(0, 8).map((x) => ({ label: x.label, score: x.n })),
          highlights: pairs(g('reviews.highlights')).slice(0, 10).map((x) => ({ label: x.label, count: Math.round(x.n) })),
          items: readReviews().filter((r) => r.text.trim()),
        },
        sections: Object.fromEntries(['intro', 'stays', 'promo', 'explore', 'quote', 'location', 'reviews'].map((k) => [k, f[`sec_${k}`].checked])),
        seo: { home_title: g('seo.home_title'), home_description: g('seo.home_description') },
      };
      const btn = $('button[type="submit"]', form);
      btn.classList.add('is-loading');
      try { const r = await api('/content', { method: 'PUT', body }); f['location.map_query'].value = r.mapQuery; toast('Sitio actualizado'); } catch (err) { toast(err.message, true); } finally { btn.classList.remove('is-loading'); }
    });
  }

  /** Diseño a medida: oculta lo que ese diseño no usa (los campos ocultos se guardan igual, sin cambios). */
  function hideUnused(form, editable) {
    const keyOf = (name) => {
      if (name === 'brand.tagline') return 'tagline';
      if (name === 'brand.logo') return 'logo';
      if (name.startsWith('theme.font')) return 'fonts';
      if (name.startsWith('theme.')) return 'colors';
      if (name === 'location.map_query') return 'map';
      if (name.startsWith('location.')) return 'location';
      if (name.startsWith('social.')) return 'social';
      return null;
    };
    $$('[data-use]', form).forEach((card) => { card.hidden = !editable.keys.includes(card.dataset.use); });
    $$('[data-mixed] [name]', form).forEach((el) => {
      const box = el.closest('.field, .chk');
      if (!box) return;
      if (el.name.startsWith('sec_')) box.hidden = !editable.sections.includes(el.name.slice(4));
      else { const k = keyOf(el.name); if (k) box.hidden = !editable.keys.includes(k); }
    });
    $$('[data-mixed]', form).forEach((card) => { card.hidden = !$$('.field, .chk', card).some((x) => !x.hidden); });
  }

  // ---------- Temporadas ----------
  async function rates() {
    const [list, cabs] = await Promise.all([api('/rates'), getCabins()]);
    panel.innerHTML = `<div class="ph"><div><h1>Temporadas y precios especiales</h1><p>Reemplazan el precio por noche en un rango de fechas (ej: temporada alta, fiestas patrias, Año Nuevo). Pueden exigir noches mínimas.</p></div>
      <div class="ph__actions"><button class="btn btn--primary" data-act="new">Nueva temporada</button></div></div>
      <div class="card">${list.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>Nombre</th><th>Alojamiento</th><th>Desde</th><th>Hasta</th><th>Precio/noche</th><th>Mín. noches</th><th></th></tr></thead><tbody>
      ${list.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.cabin || 'Todos')}</td><td>${esc(r.start_date)}</td><td>${esc(r.end_date)}</td><td>${clp(r.price)}</td><td>${r.min_nights || '—'}</td><td><button class="btn btn--danger btn--sm" data-del="${r.id}">Eliminar</button></td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">No hay temporadas. Se usan los precios base de cada cabaña.</p>'}</div>`;
    $$('[data-del]').forEach((b) => b.addEventListener('click', async () => { if (!(await ask('¿Eliminar esta temporada?', 'Eliminar temporada', true))) return; await api('/rates/' + b.dataset.del, { method: 'DELETE' }); toast('Eliminada'); rates(); }));
    $('[data-act="new"]').addEventListener('click', () => openModal('Nueva temporada', `<div class="grid2">
      <div class="field full"><label>Nombre</label><input name="name" placeholder="Temporada alta verano" maxlength="80"></div>
      <div class="field full"><label>Alojamiento</label><select name="cabinId"><option value="">Todos</option>${cabs.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
      <div class="field"><label>Desde (noche)</label><input type="date" name="start"></div><div class="field"><label>Hasta (última noche) ${info('La última noche con este precio. Ej: para cobrar distinto sólo la noche de Año Nuevo, pon desde 31-12 hasta 31-12.')}</label><input type="date" name="end"></div>
      <div class="field"><label>Precio por noche</label><input type="number" name="price" min="1"></div><div class="field"><label>Noches mínimas (opcional) ${info('Si en estas fechas exiges más noches que lo normal (ej: 3 noches en Año Nuevo). Vacío = el mínimo normal del alojamiento.')}</label><input type="number" name="minNights" min="1" max="30"></div>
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
      <div class="field"><label>Precio normal tachado (opcional) ${info('El precio de siempre. Aparece tachado al lado del precio de la promo para mostrar el descuento. Déjalo vacío si no es una promoción.')}</label><input type="number" name="compare_price" min="0" value="${x.compare_price ?? ''}"></div>
      <div class="field"><label>Cómo se cobra ${info('Por estadía: se cobra una sola vez. Por noche: se multiplica por todas las noches de la reserva. Por noche elegida: el huésped elige cuántas noches lo quiere (ej: tinaja 2 de sus 4 noches).')}</label><select name="pricing"><option value="per_stay" ${x.pricing === 'per_night' ? '' : 'selected'}>Por estadía</option><option value="per_night" ${x.pricing === 'per_night' ? 'selected' : ''}>Por noche (todas las noches)</option><option value="nightly_qty" ${x.pricing === 'nightly_qty' ? 'selected' : ''}>Por noche elegida (el huésped elige cuántas)</option></select></div>
      <div class="field"><label>Cantidad máxima ${info('Cuántas unidades puede agregar un huésped. Ej: hasta 3 sacos de leña. Si es algo que se pide una vez, deja 1.')}</label><input type="number" name="max_qty" min="1" max="20" value="${x.max_qty ?? 1}"></div>
      <div class="field"><label>Sólo desde estas noches ${info('Se ofrece sólo si la reserva tiene al menos estas noches. Sirve para promos como "reservando 3 noches, la tinaja a $1". Deja 1 para ofrecerlo siempre.')}</label><input type="number" name="min_nights" min="1" max="30" value="${x.min_nights ?? 1}"></div>
      <div class="field"><label>Orden en la lista ${info('El número más bajo aparece primero al reservar. Si no te importa el orden, deja 0.')}</label><input type="number" name="sort" min="0" max="999" value="${x.sort ?? 0}"></div>
      <div class="field"><label>Válido para llegadas desde (opcional) ${info('Si la promo es por temporada, pon entre qué fechas de llegada se ofrece. Vacío = siempre.')}</label><input type="date" name="valid_from" value="${esc(x.valid_from || '')}"></div>
      <div class="field"><label>hasta (opcional)</label><input type="date" name="valid_to" value="${esc(x.valid_to || '')}"></div>
      <div class="full">${imageField('image', 'Foto (opcional)', x.image)}</div>
      <label class="chk"><input type="checkbox" name="is_promo" ${x.is_promo ? 'checked' : ''}> Es promoción ${info('Se destaca en la portada (junto al precio) y al reservar. Si hay varias, se muestra la primera de la lista.')}</label>
      <label class="chk"><input type="checkbox" name="active" ${x.active !== false ? 'checked' : ''}> Activo (se ofrece en la web)</label></div>`;
    const body = () => ({
      name: val('name'), description: val('description'), price: Number(val('price')), compare_price: val('compare_price') ? Number(val('compare_price')) : null,
      pricing: val('pricing'), max_qty: Number(val('max_qty')), min_nights: Number(val('min_nights')), sort: Number(val('sort')),
      valid_from: val('valid_from') || null, valid_to: val('valid_to') || null, image: val('image') || null, is_promo: val('is_promo'), active: val('active'),
    });
    $('[data-act="new"]').addEventListener('click', () => { openModal('Nuevo extra', form(), [{ label: 'Cancelar' }, { label: 'Crear', cls: 'btn--primary', onClick: async () => { await api('/extras', { method: 'POST', body: body() }); toast('Extra creado'); extras(); } }]); bindImageFields($('[data-modal-body]')); });
    $$('[data-edit]').forEach((b) => b.addEventListener('click', () => {
      const x = list.find((e) => e.id === Number(b.dataset.edit));
      openModal(`Editar ${x.name}`, form(x), [
        { label: 'Eliminar', cls: 'btn--danger', onClick: async () => { if (!(await ask('¿Eliminar este extra? Las reservas antiguas conservan su detalle.', 'Eliminar extra', true))) return true; await api('/extras/' + x.id, { method: 'DELETE' }); toast('Eliminado'); extras(); } },
        { label: 'Cancelar' },
        { label: 'Guardar', cls: 'btn--primary', onClick: async () => { await api('/extras/' + x.id, { method: 'PUT', body: body() }); toast('Guardado'); extras(); } },
      ]);
      bindImageFields($('[data-modal-body]'));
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
  // ---------- Pagos (credenciales propias del alojamiento) ----------
  async function payments() {
    const st = await api('/payments');
    const badge = (ok, txt) => `<span class="st ${ok ? 'st--paid' : 'st--cancelled'}">${esc(txt)}</span>`;
    panel.innerHTML = `<div class="ph"><div><h1>Pagos</h1><p>El dinero llega directo a tus cuentas: aquí van <strong>tus</strong> credenciales. Se guardan cifradas y nunca se vuelven a mostrar completas.</p></div></div>
      <form data-pay>
        <div class="card"><h2>Webpay Plus (Transbank) ${st.webpay.ready ? badge(true, st.webpay.env === 'production' ? 'Listo · producción' : 'Listo · pruebas') : badge(false, 'Sin configurar')}</h2>
          <label class="chk"><input type="checkbox" name="pay_webpay" ${st.webpay.enabled ? 'checked' : ''}> Ofrecer Webpay a los huéspedes</label>
          <div class="grid3">
            <div class="field"><label>Ambiente ${info('Pruebas: para ensayar con tarjetas de prueba, no se cobra de verdad. Producción: cobros reales. Usa producción sólo cuando Transbank te entregue tus datos.')}</label><select name="webpay_env">
              <option value="integration" ${st.webpay.env === 'integration' ? 'selected' : ''} ${st.allowTest ? '' : 'disabled'}>Pruebas (integración)${st.allowTest ? '' : ' — no disponible en este servidor'}</option>
              <option value="production" ${st.webpay.env === 'production' ? 'selected' : ''}>Producción (pagos reales)</option></select></div>
            <div class="field"><label>Código de comercio (12 dígitos)</label><input name="webpay_commerce_code" inputmode="numeric" maxlength="12" placeholder="${st.webpay.commerceCode ? esc(st.webpay.commerceCode) : '5970XXXXXXXX'}" autocomplete="off"></div>
            <div class="field"><label>API Key secreta</label><input name="webpay_api_key" type="password" maxlength="128" placeholder="${st.webpay.apiKey ? esc(st.webpay.apiKey) + ' (guardada)' : 'Entregada por Transbank'}" autocomplete="new-password"></div>
          </div>
          <p class="muted">Transbank entrega el código de comercio y la API Key al pasar tu Webpay Plus a producción. Deja los campos vacíos para conservar lo guardado.</p>
          ${st.webpay.commerceCode ? '<label class="chk"><input type="checkbox" name="clear_webpay"> Borrar credenciales de Webpay guardadas</label>' : ''}
        </div>
        <div class="card"><h2>Mercado Pago ${st.mercadopago.ready ? badge(true, st.mercadopago.test ? 'Listo · pruebas' : 'Listo') : badge(false, 'Sin configurar')}</h2>
          <label class="chk"><input type="checkbox" name="pay_mercadopago" ${st.mercadopago.enabled ? 'checked' : ''}> Ofrecer Mercado Pago a los huéspedes</label>
          <div class="grid2">
            <div class="field full"><label>Access Token de producción ${info('Es una clave larga que empieza con APP_USR-. Se copia desde Mercado Pago (Tus integraciones → Credenciales de producción). Se guarda cifrada y nadie más la ve.')}</label><input name="mp_access_token" type="password" maxlength="240" placeholder="${st.mercadopago.token ? esc(st.mercadopago.token) + ' (guardado)' : 'APP_USR-…'}" autocomplete="new-password"></div>
          </div>
          <p class="muted">En tu cuenta de Mercado Pago: <em>Tus integraciones → Crear aplicación → Credenciales de producción → Access Token</em>.</p>
          <div class="ph__actions"><button type="button" class="btn btn--outline btn--sm" data-test-mp>Probar conexión</button>
          ${st.mercadopago.token ? '<label class="chk"><input type="checkbox" name="clear_mercadopago"> Borrar token guardado</label>' : ''}</div>
          <div data-mp-result></div>
        </div>
        <div class="card"><h2>Transferencia bancaria ${st.transfer.enabled ? badge(true, 'Activa') : badge(false, 'Inactiva')}</h2>
          <label class="chk"><input type="checkbox" name="pay_transfer" ${st.transfer.enabled ? 'checked' : ''}> Ofrecer transferencia (confirmas el pago a mano en Reservas)</label>
          <div class="grid2">
            <div class="field"><label>Horas para transferir antes de liberar las fechas ${info('Si alguien reserva por transferencia, sus fechas quedan apartadas estas horas. Si no confirmas el pago en ese plazo, se liberan solas. Puedes confirmar el pago en Reservas.')}</label><input type="number" name="transfer_hours" min="1" max="72" value="${st.transfer.hours}"></div>
            <div class="field full"><label>Datos para transferir (se muestran al huésped) ${info('Nombre, RUT, banco, tipo y número de cuenta y email. El huésped los ve al terminar su reserva y en el correo de confirmación.')}</label><textarea name="transfer_info" rows="6" maxlength="800">${esc(st.transfer.info)}</textarea></div>
          </div>
        </div>
        <div data-pay-warn></div>
        <div class="sticky-save"><button class="btn btn--primary btn--lg" type="submit">Guardar pagos</button></div>
      </form>`;
    const form = $('[data-pay]');
    $('[data-test-mp]')?.addEventListener('click', async (e) => {
      const token = form.elements.mp_access_token.value.trim(); // vacío = probar el guardado
      $('[data-mp-result]').innerHTML = '';
      e.target.classList.add('is-loading');
      try {
        const r = await api('/payments/test-mp', { method: 'POST', body: { token } });
        $('[data-mp-result]').innerHTML = `<div class="alert ${r.chile ? 'alert--ok' : 'alert--error'}">Conectado a la cuenta <strong>${esc(r.account)}</strong>${r.chile ? ' (Chile).' : ` — atención: la cuenta es de ${esc(r.country)}, no de Chile.`}${token ? ' Falta guardarlo: presiona <strong>Guardar pagos</strong>.' : ''}</div>`;
      } catch (err) { $('[data-mp-result]').innerHTML = `<div class="alert alert--error">${esc(err.message)}</div>`; } finally { e.target.classList.remove('is-loading'); }
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = form.elements;
      const body = {
        pay_webpay: f.pay_webpay.checked, pay_mercadopago: f.pay_mercadopago.checked, pay_transfer: f.pay_transfer.checked,
        webpay_env: f.webpay_env.value, webpay_commerce_code: f.webpay_commerce_code.value.trim(), webpay_api_key: f.webpay_api_key.value.trim(),
        mp_access_token: f.mp_access_token.value.trim(), transfer_hours: Number(f.transfer_hours.value), transfer_info: f.transfer_info.value,
        clear: [f.clear_webpay?.checked && 'webpay', f.clear_mercadopago?.checked && 'mercadopago'].filter(Boolean),
      };
      const btn = $('button[type="submit"]', form);
      btn.classList.add('is-loading');
      try {
        const r = await api('/payments', { method: 'PUT', body });
        toast('Pagos guardados');
        await payments();
        if (r.warnings.length) $('[data-pay-warn]').innerHTML = r.warnings.map((w) => `<div class="alert alert--error">${esc(w)}</div>`).join('');
      } catch (err) { toast(err.message, true); } finally { btn.classList.remove('is-loading'); }
    });
  }

  // ---------- Usuarios (sólo Dueño) ----------
  const ROLE_NAME = { owner: 'Dueño', support: 'Soporte' };
  async function users() {
    const list = await api('/users');
    panel.innerHTML = `<div class="ph"><div><h1>Usuarios</h1><p>Quiénes pueden entrar a este panel. Cada persona usa su propio email y contraseña, y sus cambios quedan en Ajustes → Actividad reciente.</p></div>
      ${role === 'owner' ? '<div class="ph__actions"><button class="btn btn--primary" data-act="new">Agregar usuario</button></div>' : ''}</div>
      <div class="card"><div class="table-wrap"><table class="t t--users"><thead><tr><th>Usuario</th><th></th></tr></thead><tbody>
        ${list.map((u) => `<tr><td>${esc(u.email)}${u.me ? ' <span class="muted">(tú)</span>' : ''}<br><span class="st ${u.role === 'owner' ? 'st--paid' : 'st--manual'}">${esc(ROLE_NAME[u.role] || u.role)}</span>${u.protected ? ' <span class="st st--manual">Protegida</span>' : ''}</td>
          <td>${u.me ? '' : u.protected ? '<span class="muted">No se puede modificar</span>' : `<button type="button" class="btn btn--outline btn--sm" data-user="${u.id}" aria-label="Administrar ${esc(u.email)}">Administrar</button>`}</td></tr>`).join('')}
      </tbody></table></div></div>
      <div class="card"><h2>Tipos de usuario</h2><dl class="dl"><dt>Dueño</dt><dd>Puede hacer todo.</dd>
        <dt>Soporte</dt><dd>Edita el sitio, precios, fotos, calendario y reservas. No ve ni cambia los medios de pago, no hace reembolsos y no administra usuarios.</dd>
        ${list.some((u) => u.protected) ? '<dt>Protegida</dt><dd>Cuenta de soporte de Tu Reserva Chile, para ayudarte si pierdes el acceso. Puede crear contraseñas nuevas para los demás usuarios. No se puede eliminar por error, y lo que hace queda en la actividad reciente.</dd>' : ''}</dl></div>`;

    const passField = '<div class="field full"><label for="u-current">Tu contraseña (para confirmar)</label><input id="u-current" type="password" name="current" autocomplete="current-password"></div>';
    const roleField = (r) => `<div class="field full"><label for="u-role">Tipo de usuario</label><select id="u-role" name="role">
      <option value="support" ${r === 'support' ? 'selected' : ''}>Soporte: edita todo, menos pagos, reembolsos y usuarios</option>
      <option value="owner" ${r === 'owner' ? 'selected' : ''}>Dueño: acceso a todo</option></select></div>`;
    // La contraseña temporal se muestra una sola vez.
    const showTemp = (r) => openModal('Contraseña temporal', `<p>Entrégale estos datos a la persona. <strong>La contraseña no se volverá a mostrar.</strong></p>
      <dl class="dl"><dt>Panel</dt><dd>${esc(location.origin)}/admin</dd><dt>Email</dt><dd>${esc(r.email)}</dd><dt>Contraseña</dt><dd><code>${esc(r.tempPassword)}</code></dd></dl>
      <p class="muted">Al entrar, debería cambiarla en Ajustes → Cambiar contraseña.</p>`, [{ label: 'Listo', cls: 'btn--primary' }]);

    $('[data-act="new"]')?.addEventListener('click', () => openModal('Agregar usuario', `<div class="grid2">
      <div class="field full"><label for="u-email">Email</label><input id="u-email" type="email" name="email" maxlength="150" autocomplete="off"></div>${roleField('support')}${passField}</div>`, [
      { label: 'Cancelar' },
      { label: 'Agregar', cls: 'btn--primary', onClick: async () => {
        const r = await api('/users', { method: 'POST', body: { email: val('email'), role: val('role'), current: $('#u-current').value } });
        modal.close(); users(); showTemp(r); return true;
      } },
    ]));

    $$('[data-user]', panel).forEach((b) => b.addEventListener('click', () => {
      const u = list.find((x) => x.id === Number(b.dataset.user));
      const act = (path, extra = {}) => api(`/users/${u.id}/${path}`, { method: 'POST', body: { current: $('#u-current').value, ...extra } });
      const reset = { label: 'Nueva contraseña', onClick: async () => {
        if (!(await ask(`¿Crear una contraseña nueva para ${u.email}? La actual dejará de funcionar.`, 'Crear contraseña'))) return true;
        const r = await act('reset'); modal.close(); showTemp(r); return true;
      } };
      if (role !== 'owner') return openModal(u.email, `<div class="grid2">${passField}</div>`, [{ label: 'Cancelar' }, { ...reset, cls: 'btn--primary' }]);
      openModal(u.email, `<div class="grid2">${roleField(u.role)}${passField}</div>`, [
        { label: 'Eliminar', cls: 'btn--danger', onClick: async () => {
          if (!(await ask(`¿Eliminar a ${u.email}? No podrá volver a entrar al panel.`, 'Eliminar usuario', true))) return true;
          await act('delete'); toast('Usuario eliminado'); users();
        } },
        reset,
        { label: 'Guardar tipo', cls: 'btn--primary', onClick: async () => { await act('role', { role: val('role') }); toast('Usuario actualizado'); users(); } },
      ]);
    }));
  }

  async function settings() {
    const s = await api('/settings');
    panel.innerHTML = `<div class="ph"><div><h1>Ajustes</h1></div></div>
      <form class="card" data-settings><h2>Reservas</h2><div class="grid3">
        <div class="field"><label>Minutos para terminar el pago ${info('Mientras alguien paga con tarjeta, sus fechas quedan apartadas estos minutos. Si no termina de pagar, se liberan solas. 25 está bien.')}</label><input type="number" name="hold_minutes" min="10" max="60" value="${esc(s.hold_minutes)}"></div>
        <div class="field"><label>Máximo de noches por reserva ${info('La estadía más larga que se puede reservar por la web.')}</label><input type="number" name="max_nights" min="1" max="120" value="${esc(s.max_nights)}"></div>
        <div class="field"><label>Días de anticipación mínima ${info('Con cuántos días de anticipación se puede reservar. 0 = se puede reservar para hoy mismo; 1 = desde mañana.')}</label><input type="number" name="min_advance_days" min="0" max="60" value="${esc(s.min_advance_days)}"></div>
        <div class="field"><label>Hora check-in</label><input type="time" name="check_in_time" value="${esc(s.check_in_time)}"></div>
        <div class="field"><label>Hora check-out</label><input type="time" name="check_out_time" value="${esc(s.check_out_time)}"></div>
        <div class="field"><label>WhatsApp (sólo números) ${info('Con código de país, sin + ni espacios. Ej: 56912345678. Es el número de los botones de WhatsApp de la web.')}</label><input name="whatsapp" value="${esc(s.whatsapp)}"></div>
        <div class="field"><label>Teléfono visible ${info('Cómo se muestra el teléfono en la web. Ej: +56 9 1234 5678.')}</label><input name="phone" value="${esc(s.phone)}"></div>
        <div class="field"><label>Email para avisos ${info('A este correo llegan los avisos de reservas nuevas y los mensajes de la web. Si un huésped responde un correo de su reserva, la respuesta llega aquí.')}</label><input name="email" value="${esc(s.email)}"></div>
        <div class="field"><label>Dirección</label><input name="address" value="${esc(s.address)}"></div>
        <div class="field full"><label>Nota para quien reserva ${info('Aparece al momento de reservar. Úsala para avisos como mascotas, niños, horarios o cómo llegar.')}</label><textarea name="booking_note" rows="3">${esc(s.booking_note)}</textarea></div>
      </div><div class="ph__actions"><button class="btn btn--primary" type="submit">Guardar ajustes</button>
        <button class="btn btn--outline" type="button" data-test-mail>Enviar correo de prueba</button></div>
        <p data-test-mail-msg role="status" hidden></p>
        ${role === 'owner' ? '<p class="muted">Los métodos de pago se configuran en la pestaña <a href="#payments">Pagos</a>.</p>' : ''}</form>
      <form class="card" data-pass><h2>Cambiar contraseña</h2><div class="grid3">
        <div class="field"><label>Contraseña actual</label><input type="password" name="current" autocomplete="current-password"></div>
        <div class="field"><label>Nueva contraseña</label><input type="password" name="next" autocomplete="new-password" minlength="12"></div>
        <div class="field"><label>Repetir nueva</label><input type="password" name="next2" autocomplete="new-password"></div>
      </div><p class="muted">Mínimo 12 caracteres, combinando mayúsculas, minúsculas, números o símbolos. Se cerrará tu sesión.</p><button class="btn btn--primary" type="submit">Cambiar contraseña</button></form>
      <form class="card" data-login-email><h2>Cambiar email de acceso</h2><div class="grid3">
        <div class="field"><label>Email actual</label><input type="email" value="${esc(me || '')}" disabled></div>
        <div class="field"><label>Nuevo email</label><input type="email" name="email" maxlength="150" autocomplete="email" required></div>
        <div class="field"><label>Contraseña actual</label><input type="password" name="current" autocomplete="current-password" required></div>
      </div><p class="muted">Es el email con que entras a este panel. Los avisos de reservas van al <strong>Email</strong> de arriba. Se cerrará tu sesión.</p><button class="btn btn--primary" type="submit">Cambiar email</button></form>
      <div class="card"><h2>Actividad reciente</h2><div data-audit class="table-wrap"></div></div>`;
    $('[data-settings]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target));
      try { await api('/settings', { method: 'PUT', body }); toast('Ajustes guardados'); } catch (err) { toast(err.message, true); }
    });
    $('[data-test-mail]').addEventListener('click', async () => {
      const done = $('[data-test-mail-msg]');
      done.hidden = true;
      let dest;
      try { dest = await api('/test-email'); } catch (err) { return toast(err.message, true); }
      let sending = false;
      openModal('¿Enviar un correo de prueba?', `<p>¿Seguro que quieres enviarlo a <strong>${esc(dest.to)}</strong>?</p>
        ${dest.redirected ? '<p class="muted">Los avisos están desviados a esta dirección desde el servidor. Al email guardado en Ajustes no le llegará nada.</p>' : ''}
        <div data-test-mail-state role="status"></div>`, [
        { label: 'Volver' },
        { label: 'Confirmar', cls: 'btn--primary', onClick: async () => {
          if (sending) return true;
          sending = true;
          const state = $('[data-test-mail-state]');
          state.innerHTML = '<p class="muted">Enviando… puede tardar unos segundos.</p>';
          try {
            const r = await api('/test-email', { method: 'POST', body: { to: dest.to } });
            done.textContent = `Correo de prueba enviado a ${r.to}. Si no aparece, revisa spam.`; // queda a la vista bajo el botón
            done.hidden = false;
          } catch (err) { // la ventana sigue abierta con el motivo
            state.innerHTML = `<div class="alert alert--error">No se envió. ${esc(err.message)}</div>`;
            return true;
          } finally { sending = false; }
        } },
      ]);
    });
    $('[data-pass]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      if (f.next.value !== f.next2.value) return toast('Las contraseñas nuevas no coinciden', true);
      try { await api('/password', { method: 'POST', body: { current: f.current.value, next: f.next.value } }); toast('Contraseña actualizada'); showLogin('Ingresa con tu nueva contraseña.'); } catch (err) { toast(err.message, true); }
    });
    $('[data-login-email]').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const email = f.email.value.trim();
      try { await api('/email', { method: 'POST', body: { current: f.current.value, email } }); toast('Email de acceso actualizado'); showLogin(`Ingresa con tu nuevo email: ${email}`); } catch (err) { toast(err.message, true); }
    });
    const log = await api('/audit');
    $('[data-audit]').innerHTML = `<table class="t"><thead><tr><th>Fecha (UTC)</th><th>Usuario</th><th>Acción</th><th>IP</th></tr></thead><tbody>${log.slice(0, 50).map((l) => `<tr><td>${esc(l.created_at)}</td><td>${esc(l.actor)}</td><td>${esc(l.action)}</td><td>${esc(l.ip || '')}</td></tr>`).join('')}</tbody></table>`;
  }

  // ---------- Inicio ----------
  (async () => {
    try { const r = await api('/me'); csrf = r.csrf; me = r.email; role = r.role; isProtected = r.protected; showApp(); } catch { showLogin(); }
  })();
});
