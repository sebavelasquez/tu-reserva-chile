document.addEventListener('DOMContentLoaded', async () => {
  'use strict';
  const { $, api, esc, clp, fmtLong } = window.CC;
  const box = $('[data-result]');
  const p = new URLSearchParams(location.search);
  const ref = p.get('ref');
  const icon = (kind) => kind === 'ok'
    ? '<div class="result-icon result-icon--ok"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg></div>'
    : '<div class="result-icon result-icon--bad"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17"/></svg></div>';

  let waLink = '/contacto';
  try { const c = await api('/api/config'); if (c.settings.whatsapp) waLink = `https://wa.me/${c.settings.whatsapp}`; } catch { /* sin config */ }
  const fail = (title, msg) => {
    box.innerHTML = `${icon('bad')}<h1 class="panel__title">${esc(title)}</h1><p class="panel__sub">${msg}</p>
      <div class="step-actions step-actions--center"><a class="btn btn--primary" href="/reservar">Intentar nuevamente</a><a class="btn btn--outline" href="${esc(waLink)}" target="_blank" rel="noopener">Escríbenos</a></div>`;
  };

  if (!ref) return fail('No encontramos la reserva', 'El enlace no es válido.');
  let b;
  try { b = await api(`/api/bookings/result/${encodeURIComponent(ref)}`); } catch { return fail('No encontramos la reserva', 'El enlace no es válido o expiró.'); }

  if (b.status === 'paid') {
    const wa = `https://wa.me/${b.whatsapp}?text=${encodeURIComponent(`Hola${b.hostName ? ' ' + b.hostName : ''}, hice la reserva ${b.code} en ${b.cabin} del ${b.checkIn} al ${b.checkOut}.`)}`;
    box.innerHTML = `${icon('ok')}
      <p class="eyebrow">Reserva confirmada</p>
      <h1 class="panel__title">¡Gracias, ${esc(b.name)}! Te esperamos en el bosque 🌲</h1>
      <p class="panel__sub">Código de reserva <strong>${esc(b.code)}</strong>. Te enviamos el detalle a tu email.</p>
      <div class="summary__dates"><div><small>Llegada · desde ${esc(b.checkInTime)}</small>${esc(fmtLong(b.checkIn))}</div><div><small>Salida · hasta ${esc(b.checkOutTime)}</small>${esc(fmtLong(b.checkOut))}</div></div>
      <ul class="breakdown">
        <li><span>${esc(b.cabin)} · ${b.nights} ${b.nights === 1 ? 'noche' : 'noches'} · ${b.guests} huésped${b.guests > 1 ? 'es' : ''}</span><span>${clp(b.lodgingTotal)}</span></li>
        ${b.extras.map((e) => `<li><span>${esc(e.name)}${e.qty > 1 ? ` × ${e.qty}` : ''}</span><span>${clp(e.total)}</span></li>`).join('')}
        <li class="total"><span>Total pagado</span><span>${clp(b.total)}</span></li>
      </ul>
      <p class="note">${b.paymentMethod === 'transfer' ? 'Pagado por transferencia' : `Pagado con ${b.paymentMethod === 'mercadopago' ? 'Mercado Pago' : 'Webpay'}`}${b.card ? ` · tarjeta ${esc(b.card)}` : ''}${b.authCode && b.paymentMethod === 'webpay' ? ` · autorización ${esc(b.authCode)}` : ''}</p>
      <p class="note">${esc(b.address)}</p>
      <div class="step-actions"><a class="btn btn--primary" href="${esc(wa)}" target="_blank" rel="noopener">Avisar${b.hostName ? ' a ' + esc(b.hostName) : ''} por WhatsApp</a><a class="btn btn--outline" href="/que-hacer">Planifica tu visita</a></div>`;
    if (b.guideUrl) { // guía del huésped, sólo si el sitio la tiene
      box.querySelector('.step-actions').insertAdjacentHTML('beforebegin', `<div class="alert alert--info guide-note"><p><strong>Antes de viajar, lee la guía de tu estadía.</strong> Tiene los horarios, qué traer y las normas del lugar.</p><a class="btn btn--primary" href="${esc(b.guideUrl)}">Ver guía de tu estadía</a></div>`);
      box.querySelector('.step-actions .btn--primary').className = 'btn btn--outline';
    }
    return;
  }
  if (b.status === 'pending' && b.paymentMethod === 'transfer') {
    const until = new Date(b.expiresAt).toLocaleString('es-CL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const wa = `https://wa.me/${b.whatsapp}?text=${encodeURIComponent(`Hola, envío el comprobante de transferencia de la reserva ${b.code} (${clp(b.total)}).`)}`;
    box.innerHTML = `<div class="result-icon result-icon--wait"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg></div>
      <p class="eyebrow">Reserva recibida · pendiente de pago</p>
      <h1 class="panel__title">¡Gracias, ${esc(b.name)}! Tus fechas quedan apartadas</h1>
      <p class="panel__sub">Transfiere <strong>${clp(b.total)}</strong> antes del <strong>${esc(until)}</strong> indicando el código <strong>${esc(b.code)}</strong>. Si no recibimos el pago a tiempo, las fechas se liberan.</p>
      <div class="bank-box" data-bank></div>
      <div class="copy-actions"><button type="button" class="btn btn--primary" data-copy-bank>📋 Copiar datos para transferir</button><button type="button" class="btn btn--outline btn--sm" data-copy-amount>Copiar monto</button></div>
      <p class="copy-status" data-copy-status role="status" aria-live="polite"></p>
      <div class="summary__dates"><div><small>Llegada</small>${esc(fmtLong(b.checkIn))}</div><div><small>Salida</small>${esc(fmtLong(b.checkOut))}</div></div>
      <ul class="breakdown"><li><span>${esc(b.cabin)} · ${b.nights} ${b.nights === 1 ? 'noche' : 'noches'}</span><span>${clp(b.lodgingTotal)}</span></li>
        ${b.extras.map((e) => `<li><span>${esc(e.name)}${e.qty > 1 ? ` × ${e.qty}` : ''}</span><span>${clp(e.total)}</span></li>`).join('')}
        <li class="total"><span>Total a transferir</span><span>${clp(b.total)}</span></li></ul>
      <div class="step-actions step-actions--center"><a class="btn btn--primary" href="${esc(wa)}" target="_blank" rel="noopener">Enviar comprobante por WhatsApp</a><a class="btn btn--outline" href="/que-hacer">Planifica tu visita</a></div>
      <p class="note">También te enviamos estos datos por email.</p>`;
    box.querySelector('[data-bank]').textContent = b.transferInfo || '';
    // Copiar al portapapeles (Windows, Mac, Android, iPhone). Si el navegador no lo permite, se selecciona el texto.
    const status = box.querySelector('[data-copy-status]');
    const copy = async (text, okMsg, btn) => {
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch { /* sin permiso o sitio sin https */ }
      if (!ok) { // respaldo para navegadores antiguos
        const ta = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
        ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
        document.body.appendChild(ta);
        ta.select(); ta.setSelectionRange(0, text.length);
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        ta.remove();
      }
      if (ok) {
        status.textContent = okMsg;
        const prev = btn.textContent;
        btn.textContent = '✓ Copiado';
        setTimeout(() => { btn.textContent = prev; }, 2500);
      } else {
        const sel = getSelection();
        sel.removeAllRanges();
        const range = document.createRange();
        range.selectNodeContents(box.querySelector('[data-bank]'));
        sel.addRange(range);
        status.textContent = 'No se pudo copiar automáticamente: los datos quedaron seleccionados, cópialos con el menú del teléfono o Ctrl+C.';
      }
    };
    const bankText = `${(b.transferInfo || '').trim()}\nMonto: ${clp(b.total)}\nComentario / asunto: ${b.code}`;
    box.querySelector('[data-copy-bank]').addEventListener('click', (e) => copy(bankText, 'Datos copiados: pégalos en la app de tu banco.', e.currentTarget));
    box.querySelector('[data-copy-amount]').addEventListener('click', (e) => copy(String(b.total), `Monto copiado: ${b.total}`, e.currentTarget));
    return;
  }
  if (p.get('conflict')) {
    return fail('Las fechas se ocuparon mientras pagabas', b.status === 'refunded'
      ? 'Tu pago fue reversado automáticamente. Lamentamos la molestia: elige otras fechas o escríbenos.'
      : 'Te contactaremos para gestionar la devolución de tu pago. Lamentamos la molestia.');
  }
  if (b.status === 'cancelled') return fail('Pago cancelado', 'No se completó el pago, así que no se hizo ningún cargo. Las fechas quedaron liberadas.');
  if (b.status === 'expired') return fail('La reserva expiró', 'No recibimos el pago dentro del plazo y las fechas se liberaron. Puedes reservar nuevamente.');
  if (b.status === 'pending') return fail('Pago en proceso', 'Aún no recibimos la confirmación del pago. Si ya pagaste, escríbenos con el código ' + esc(b.code) + '.');
  if (b.status === 'refunded') return fail('Pago reversado', 'Esta reserva fue reembolsada.');
  return fail('El pago no se completó', 'El medio de pago rechazó la transacción o expiró el tiempo. No se realizó ningún cargo. Puedes intentarlo nuevamente.');
});
