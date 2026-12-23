'use strict';
// Correos de cada cliente: se envían desde el SMTP de la plataforma, pero con el NOMBRE del
// cliente como remitente, "responder a" su email y los colores de su marca.
const nodemailer = require('nodemailer');
const config = require('./config');
const { currentTenant, hasTenant } = require('./tenancy');
const { getContent } = require('./content');
const { guestGuide } = require('./guest-guide');

const siteName = () => (hasTenant() ? currentTenant().name : config.platformName);
const ownerOf = (settings) => config.mail.ownerOverride || (settings && settings.email) || '';
const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** "Nombre del cliente" <dirección del remitente de la plataforma> */
function fromHeader() {
  const addr = (config.mail.from.match(/<([^>]+)>/) || [null, config.mail.from])[1];
  return `"${siteName().replace(/["<>\r\n]/g, '')}" <${addr}>`;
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

/** Colores de la marca del cliente (validados como #RRGGBB en content.js). */
function brand() {
  try {
    const c = getContent();
    return { dark: c.theme.dark, primary: c.theme.primary };
  } catch { return { dark: '#002e5d', primary: '#397dcf' }; }
}

/** Plantilla común: cabecera con el nombre del cliente en su color, cuerpo y pie. */
function layout(title, body, settings) {
  const b = brand();
  return `<div style="background:#f6f6f6;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#2f2e2e">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e5e5">
    <div style="background:${b.dark};color:#ffffff;padding:18px 24px;font-size:18px;font-weight:bold">${esc(siteName())}</div>
    <div style="padding:24px">
      <h2 style="margin:0 0 12px;color:${b.dark};font-size:22px">${esc(title)}</h2>
      ${body}
    </div>
    <div style="padding:14px 24px;background:#fafafa;color:#777;font-size:12px;border-top:1px solid #eee">
      ${settings && settings.address ? `${esc(settings.address)}<br>` : ''}${settings && settings.phone ? `WhatsApp ${esc(settings.phone)} · ` : ''}${settings && settings.email ? esc(settings.email) : ''}
    </div>
  </div>
</div>`;
}

/** Versión en texto plano del HTML (los filtros de spam castigan los correos sólo-HTML). */
function htmlToText(html) {
  return String(html)
    .replace(/<(br|\/p|\/div|\/tr|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<\/td>\s*<td[^>]*>/gi, ': ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

/** Envía un correo. Devuelve { ok, error }. Nunca lanza excepción. replyTo: a quién va la respuesta (por defecto, el email del alojamiento). */
async function send(to, subject, html, settings, { replyTo: replyToOverride } = {}) {
  if (!to || !EMAIL_RE.test(to)) return { ok: false, error: 'Destinatario inválido' };
  if (!transporter) {
    console.log(`[mail] (SMTP no configurado) Para: ${to} | ${subject}`);
    return { ok: false, error: 'El correo saliente (SMTP) no está configurado en el servidor.' };
  }
  const replyTo = EMAIL_RE.test(replyToOverride || '') ? replyToOverride
    : settings && EMAIL_RE.test(settings.email || '') ? settings.email : undefined;
  try {
    await transporter.sendMail({ from: fromHeader(), replyTo, to, subject, html, text: htmlToText(html) });
    return { ok: true };
  } catch (e) {
    console.error('[mail] error enviando correo:', e.message);
    return { ok: false, error: 'El servidor de correo rechazó el envío.' };
  }
}

function bookingTable(b, cabinName, extras, settings, totalLabel = 'Total pagado') {
  const rows = extras.map((e) => `<tr><td>${esc(e.name)} × ${e.qty}</td><td align="right">${clp(e.total)}</td></tr>`).join('');
  return `<table width="100%" cellpadding="8" style="border-collapse:collapse;border:1px solid #e5e5e5;font-size:14px">
    <tr><td><b>Código</b></td><td align="right"><b>${esc(b.code)}</b></td></tr>
    <tr><td>Alojamiento</td><td align="right">${esc(cabinName)}</td></tr>
    <tr><td>Llegada</td><td align="right">${esc(b.check_in)} desde las ${esc(settings.check_in_time)}</td></tr>
    <tr><td>Salida</td><td align="right">${esc(b.check_out)} hasta las ${esc(settings.check_out_time)}</td></tr>
    <tr><td>Huéspedes</td><td align="right">${b.guests}</td></tr>
    <tr><td>Alojamiento (${b.nights} noches)</td><td align="right">${clp(b.lodging_total)}</td></tr>
    ${rows}
    <tr><td><b>${esc(totalLabel)}</b></td><td align="right"><b>${clp(b.total)}</b></td></tr>
  </table>`;
}

/** Avisos importantes y enlace a la guía del huésped (sólo clientes que la tienen). */
function guideBlock(siteUrl) {
  const g = hasTenant() ? guestGuide() : null;
  if (!g || !siteUrl) return '';
  return `${g.tips.length ? `<h3 style="margin:22px 0 8px;font-size:17px;color:${brand().dark}">Antes de tu llegada</h3>
      <ul style="margin:0 0 16px;padding-left:20px">${g.tips.map((t) => `<li style="margin-bottom:6px">${esc(t)}</li>`).join('')}</ul>` : ''}
      <p style="margin:16px 0"><a href="${esc(siteUrl + g.path)}" style="display:inline-block;background:${brand().dark};color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:999px">Ver la guía de tu estadía</a></p>
      <p style="color:#777;font-size:13px">Si el botón no abre, copia esta dirección: ${esc(siteUrl + g.path)}</p>`;
}

async function sendBookingConfirmation(b, cabinName, extras, settings, siteUrl = '') {
  const table = bookingTable(b, cabinName, extras, settings);
  await send(b.guest_email, `Reserva confirmada ${b.code} · ${siteName()}`,
    layout('¡Reserva confirmada!', `<p>Hola ${esc(b.guest_name)}, gracias por reservar en ${esc(siteName())}. Te esperamos.</p>${table}${guideBlock(siteUrl)}
      <p style="margin-top:16px">¿Dudas? Responde este correo${settings.phone ? ` o escríbenos por WhatsApp al ${esc(settings.phone)}` : ''}.</p>`, settings), settings);
  // Aviso al dueño: "Responder" le escribe directo al huésped
  await send(ownerOf(settings), `Nueva reserva ${b.code} · ${cabinName}`,
    layout('Nueva reserva pagada', `${table}<p style="margin-top:16px">Pago: ${esc(b.payment_method)} · País: ${esc(b.guest_country || '—')}<br>Huésped: ${esc(b.guest_name)} · ${esc(b.guest_phone)} · ${esc(b.guest_email)}${b.notes ? `<br>Notas: ${esc(b.notes)}` : ''}</p>
      <p style="color:#777;font-size:13px">Si respondes este correo, le escribes directamente al huésped.</p>`, settings), settings, { replyTo: b.guest_email });
}

async function sendTransferInstructions(b, cabinName, settings, extras = []) {
  const until = new Date(b.expires_at).toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'full', timeStyle: 'short' }).replace(/\.$/, ''); // "p. m." sin punto final (sigue un punto en la frase)
  const body = `<p>Hola ${esc(b.guest_name)}, tus fechas en <b>${esc(cabinName)}</b> (${esc(b.check_in)} al ${esc(b.check_out)}) quedan reservadas hasta el <b>${esc(until)}</b>.</p>
  <p>Para confirmar, transfiere <b>${clp(b.total)}</b> indicando el código <b>${esc(b.code)}</b>:</p>
  <div style="background:#f6f6f6;padding:12px 14px;border-radius:8px;white-space:pre-line">${esc(settings.transfer_info)}</div>
  <p>Luego envía el comprobante respondiendo este correo${settings.phone ? ` o por WhatsApp al ${esc(settings.phone)}` : ''}. Si no recibimos el pago a tiempo, las fechas se liberan automáticamente.</p>`;
  await send(b.guest_email, `Reserva ${b.code}: datos para transferir · ${siteName()}`, layout('Recibimos tu reserva', body, settings), settings);
  // Aviso al dueño: un resumen SIN los datos bancarios ni la instrucción de transferir (eso, repetido
  // en un correo al propio dueño, se parece a una estafa y los filtros lo mandan a spam).
  const owner = `<p><b>${esc(b.guest_name)}</b> reservó y pagará por transferencia. Las fechas quedan apartadas hasta el <b>${esc(until)}</b>.</p>
  ${bookingTable(b, cabinName, extras, settings, 'Total de la reserva')}
  <p style="margin-top:16px">Huésped: ${esc(b.guest_name)} · ${esc(b.guest_phone)} · ${esc(b.guest_email)}${b.guest_country ? ` · ${esc(b.guest_country)}` : ''}${b.notes ? `<br>Notas: ${esc(b.notes)}` : ''}</p>
  <p>Cuando recibas el pago, confírmalo en el panel: <b>Resumen → Transferencias por confirmar</b>. Si no llega a tiempo, las fechas se liberan solas.</p>
  <p style="color:#777;font-size:13px">Si respondes este correo, le escribes directamente al huésped.</p>`;
  await send(ownerOf(settings), `Nueva reserva ${b.code} · ${cabinName} (pendiente de pago)`,
    layout('Nueva reserva por transferencia', owner, settings), settings, { replyTo: b.guest_email });
}

async function sendContactNotice(m, settings) {
  await send(ownerOf(settings), `Mensaje web de ${String(m.name).replace(/[\r\n]+/g, ' ')}`,
    layout('Nuevo mensaje desde la web', `<p><b>${esc(m.name)}</b> (${esc(m.email)}${m.phone ? ', ' + esc(m.phone) : ''}) escribió:</p><p>${esc(m.message).replace(/\n/g, '<br>')}</p>`, settings),
    { ...settings, email: EMAIL_RE.test(m.email) ? m.email : settings.email }); // responder = al visitante
}

/** Correo de prueba al email del cliente (botón del panel). */
async function sendTest(settings) {
  const to = ownerOf(settings);
  if (!to) return { ok: false, error: 'Primero ingresa el email del alojamiento en Ajustes.' };
  const r = await send(to, `Correo de prueba · ${siteName()}`,
    layout('¡Los correos funcionan!', '<p>Así verán tus huéspedes las confirmaciones de reserva. Si responden, la respuesta llegará a tu email.</p>', settings), settings);
  return { ...r, to };
}

module.exports = { guideBlock, sendBookingConfirmation, sendTransferInstructions, sendContactNotice, sendTest };
