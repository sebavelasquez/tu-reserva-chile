'use strict';
const nodemailer = require('nodemailer');
const config = require('./config');
const { currentTenant, hasTenant } = require('./tenancy');

const siteName = () => (hasTenant() ? currentTenant().name : 'Tu Reserva Chile');
const ownerOf = (settings) => config.mail.ownerOverride || (settings && settings.email) || '';
/** "Nombre del cliente" <dirección del remitente configurado> */
function fromHeader() {
  const addr = (config.mail.from.match(/<([^>]+)>/) || [null, config.mail.from])[1];
  const name = hasTenant() ? currentTenant().name.replace(/["<>]/g, '') : 'Tu Reserva Chile';
  return `"${name}" <${addr}>`;
}

let transporter = null;
if (config.mail.host && (!config.mail.user || config.mail.pass)) {
  transporter = nodemailer.createTransport({
    host: config.mail.host,
    port: config.mail.port,
    secure: config.mail.secure,
    auth: config.mail.user ? { user: config.mail.user, pass: config.mail.pass } : undefined,
  });
}

const clp = (n) => '$' + Number(n).toLocaleString('es-CL');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function send(to, subject, html) {
  if (!to) return;
  if (!transporter) {
    console.log(`[mail] (SMTP no configurado) Para: ${to} | ${subject}`);
    return;
  }
  try {
    await transporter.sendMail({ from: fromHeader(), to, subject, html });
  } catch (e) {
    console.error('[mail] error enviando correo:', e.message);
  }
}

function bookingHtml(b, cabinName, extras, settings) {
  const rows = extras.map((e) => `<tr><td>${esc(e.name)} × ${e.qty}</td><td align="right">${clp(e.total)}</td></tr>`).join('');
  return `<div style="font-family:Arial,sans-serif;color:#2f2e2e;max-width:560px">
  <h2 style="color:#002e5d">¡Reserva confirmada! 🌲</h2>
  <p>Hola ${esc(b.guest_name)}, gracias por reservar en ${esc(siteName())}.</p>
  <table width="100%" cellpadding="6" style="border-collapse:collapse;border:1px solid #d9d9d9">
    <tr><td><b>Código</b></td><td align="right"><b>${esc(b.code)}</b></td></tr>
    <tr><td>Alojamiento</td><td align="right">${esc(cabinName)}</td></tr>
    <tr><td>Llegada</td><td align="right">${esc(b.check_in)} desde las ${esc(settings.check_in_time)}</td></tr>
    <tr><td>Salida</td><td align="right">${esc(b.check_out)} hasta las ${esc(settings.check_out_time)}</td></tr>
    <tr><td>Huéspedes</td><td align="right">${b.guests}</td></tr>
    <tr><td>Alojamiento (${b.nights} noches)</td><td align="right">${clp(b.lodging_total)}</td></tr>
    ${rows}
    <tr><td><b>Total pagado</b></td><td align="right"><b>${clp(b.total)}</b></td></tr>
  </table>
  <p>Dirección: ${esc(settings.address)}</p>
  <p>¿Dudas? Escríbenos por WhatsApp al ${esc(settings.phone)}.</p>
</div>`;
}

async function sendBookingConfirmation(b, cabinName, extras, settings) {
  const html = bookingHtml(b, cabinName, extras, settings);
  await send(b.guest_email, `Reserva confirmada ${b.code} · ${siteName()}`, html);
  await send(ownerOf(settings), `Nueva reserva pagada ${b.code} · ${cabinName}`,
    html + `<p>Pago: ${esc(b.payment_method)} · País: ${esc(b.guest_country || '—')} · Teléfono huésped: ${esc(b.guest_phone)} · Email: ${esc(b.guest_email)}${b.notes ? `<br>Notas: ${esc(b.notes)}` : ''}</p>`);
}

async function sendTransferInstructions(b, cabinName, settings) {
  const until = new Date(b.expires_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'full', timeStyle: 'short' });
  const html = `<div style="font-family:Arial,sans-serif;color:#2f2e2e;max-width:560px">
  <h2 style="color:#002e5d">Recibimos tu reserva 🌲</h2>
  <p>Hola ${esc(b.guest_name)}, tus fechas en <b>${esc(cabinName)}</b> (${esc(b.check_in)} al ${esc(b.check_out)}) quedan reservadas hasta el <b>${esc(until)}</b>.</p>
  <p>Para confirmar, transfiere <b>${clp(b.total)}</b> indicando el código <b>${esc(b.code)}</b>:</p>
  <pre style="background:#f6f6f6;padding:12px;border-radius:8px;font-family:Arial,sans-serif">${esc(settings.transfer_info)}</pre>
  <p>Luego envía el comprobante por WhatsApp al ${esc(settings.phone)}. Si no recibimos el pago a tiempo, las fechas se liberan automáticamente.</p>
</div>`;
  await send(b.guest_email, `Reserva ${b.code}: datos para transferir · ${siteName()}`, html);
  await send(ownerOf(settings), `Reserva por transferencia ${b.code} · ${cabinName} · ${clp(b.total)}`,
    html + `<p>Huésped: ${esc(b.guest_name)} · ${esc(b.guest_phone)} · ${esc(b.guest_email)} · ${esc(b.guest_country || '')}</p><p>Cuando llegue el pago, confírmalo en el panel (Reservas → detalle → "Confirmar pago recibido").</p>`);
}

async function sendContactNotice(m, settings) {
  await send(ownerOf(settings), `Mensaje web de ${m.name}`,
    `<p><b>${esc(m.name)}</b> (${esc(m.email)}${m.phone ? ', ' + esc(m.phone) : ''}) escribió:</p><p>${esc(m.message).replace(/\n/g, '<br>')}</p>`);
}

module.exports = { sendBookingConfirmation, sendTransferInstructions, sendContactNotice };
