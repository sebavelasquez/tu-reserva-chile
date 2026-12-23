'use strict';
const express = require('express');
const crypto = require('node:crypto');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const { db, tx, audit } = require('../db');
const core = require('../booking-core');
const { isValidDate, addDays, todayChile } = require('../dates');
const webpay = require('../webpay');
const mail = require('../mail');
const mercadopago = require('../mercadopago');
const { COUNTRIES, isCountry } = require('../countries');
const { getContent } = require('../content');
const ical = require('../ical');
const { guestGuide } = require('../guest-guide');

const router = express.Router();

const bookingLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 15, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Demasiados intentos. Espera unos minutos.' } });
const contactLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Has enviado varios mensajes. Intenta más tarde o escríbenos por WhatsApp.' } });

const publicCabin = (c) => ({
  id: c.id, slug: c.slug, name: c.name, kind: c.kind, tagline: c.tagline, description: c.description,
  capacity: c.capacity, size_m2: c.size_m2, beds: c.beds, bedrooms: c.bedrooms, amenities: c.amenities,
  images: c.images, base_price: c.base_price, weekend_price: c.weekend_price, min_nights: c.min_nights,
  included_guests: c.included_guests, extra_guest_price: c.extra_guest_price,
});
const publicExtra = (e) => ({
  id: e.id, name: e.name, description: e.description, price: e.price, compare_price: e.compare_price,
  pricing: e.pricing, max_qty: e.max_qty, min_nights: e.min_nights, valid_from: e.valid_from, valid_to: e.valid_to,
  is_promo: e.is_promo, image: e.image,
});

const PUBLIC_SETTINGS = ['check_in_time', 'check_out_time', 'whatsapp', 'phone', 'email', 'address', 'booking_note', 'max_nights', 'min_advance_days'];

/** Métodos de pago activos (Ajustes del panel + credenciales disponibles). */
function paymentMethods(s = core.getSettings()) {
  const list = [];
  if (s.pay_webpay === '1' && webpay.enabled()) list.push({ id: 'webpay', label: 'Webpay', desc: 'Tarjetas de débito, crédito y prepago, con Transbank.' });
  if (s.pay_mercadopago === '1' && mercadopago.enabled()) list.push({ id: 'mercadopago', label: 'Mercado Pago', desc: 'Tarjetas, saldo en Mercado Pago y cuotas.' });
  if (s.pay_transfer === '1') list.push({ id: 'transfer', label: 'Transferencia bancaria', desc: `Reservamos tus fechas por ${s.transfer_hours || 24} horas mientras transfieres. Se confirma al recibir el pago.` });
  return list;
}

router.get('/config', (req, res) => {
  const s = core.getSettings();
  res.json({
    settings: Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, s[k]])),
    countries: COUNTRIES,
    paymentMethods: paymentMethods(s),
    today: todayChile(),
    webpayEnv: webpay.environment(),
  });
});

router.get('/cabins', (req, res) => {
  res.json(core.listCabins().map(publicCabin));
});

router.get('/cabins/:slug', (req, res) => {
  const c = core.getCabinBySlug(String(req.params.slug));
  if (!c || !c.active) return res.status(404).json({ error: 'No encontrado' });
  res.json(publicCabin(c));
});

// Noches sin NINGÚN alojamiento libre (para tachar fechas en los buscadores generales).
// Incluye reservas, bloqueos y fechas importadas de Airbnb/Booking.
router.get('/occupied', async (req, res) => {
  await ical.syncDueWithin(3000); // trae lo último de Airbnb/Booking (máx. 3 s de espera)
  core.expirePending();
  const from = isValidDate(req.query.from) ? req.query.from : todayChile();
  let to = isValidDate(req.query.to) ? req.query.to : addDays(from, 120);
  if (to > addDays(from, 400)) to = addDays(from, 400);
  const cabins = core.listCabins();
  if (!cabins.length) return res.json({ occupied: [] });
  const sets = cabins.map((c) => new Set(core.occupiedNights(c.id, from, to)));
  const [first, ...rest] = sets;
  res.set('Cache-Control', 'no-store');
  res.json({ occupied: [...first].filter((n) => rest.every((s) => s.has(n))).sort() });
});

router.get('/cabins/:slug/occupied', async (req, res) => {
  await ical.syncDueWithin(3000); // trae lo último de Airbnb/Booking (máx. 3 s de espera)
  const c = core.getCabinBySlug(String(req.params.slug));
  if (!c || !c.active) return res.status(404).json({ error: 'No encontrado' });
  core.expirePending();
  const from = isValidDate(req.query.from) ? req.query.from : todayChile();
  let to = isValidDate(req.query.to) ? req.query.to : addDays(from, 120);
  if (to > addDays(from, 400)) to = addDays(from, 400);
  res.json({ occupied: core.occupiedNights(c.id, from, to) });
});

router.get('/extras', (req, res) => {
  res.json(core.listExtras().map(publicExtra));
});

/** Búsqueda: disponibilidad + cotización de todas las cabañas. */
router.get('/availability', async (req, res) => {
  await ical.syncDueWithin(3000);
  const { checkIn, checkOut } = req.query;
  const guests = Number(req.query.guests || 2);
  core.expirePending();
  try {
    core.validateStay(null, checkIn, checkOut, guests);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const results = core.listCabins().map((c) => {
    const base = { cabin: publicCabin(c) };
    if (guests > c.capacity) return { ...base, available: false, reason: `Máximo ${c.capacity} huéspedes` };
    if (!core.isAvailable(c.id, checkIn, checkOut)) return { ...base, available: false, reason: 'Sin disponibilidad en estas fechas' };
    try {
      const q = core.quote(c, checkIn, checkOut, guests, []);
      return { ...base, available: true, quote: { nights: q.nights, lodgingTotal: q.lodgingTotal, nightsTotal: q.nightsTotal, extraGuestsTotal: q.extraGuestsTotal } };
    } catch (e) {
      return { ...base, available: false, reason: e.message };
    }
  });
  results.sort((a, b) => Number(b.available) - Number(a.available));
  const onlySlug = typeof req.query.cabin === 'string' ? req.query.cabin.slice(0, 60) : ''; // ficha de un alojamiento
  // Sin nada disponible: sugerir las próximas fechas con la misma cantidad de noches (hasta 120 días después)
  const suggestion = results.some((r) => r.available && (!onlySlug || r.cabin.slug === onlySlug)) ? null : nextAvailable(checkIn, checkOut, guests, onlySlug);
  res.json({ checkIn, checkOut, guests, results, suggestion });
});

/** Primer rango libre que empieza después de checkIn, con las mismas noches, en algún alojamiento con capacidad. */
function nextAvailable(checkIn, checkOut, guests, onlySlug = '') {
  const nights = Math.round((Date.parse(checkOut) - Date.parse(checkIn)) / 86400000);
  const cabins = core.listCabins().filter((c) => guests <= c.capacity && (!onlySlug || c.slug === onlySlug));
  if (!cabins.length || nights < 1) return null;
  for (let i = 1; i <= 120; i++) {
    const ci = addDays(checkIn, i);
    const co = addDays(ci, nights);
    try { core.validateStay(null, ci, co, guests); } catch { continue; }
    const free = cabins.filter((c) => {
      if (!core.isAvailable(c.id, ci, co)) return false;
      try { core.quote(c, ci, co, guests, []); return true; } catch { return false; }
    });
    if (free.length) return { checkIn: ci, checkOut: co, nights, cabins: free.length };
  }
  return null;
}

const extrasSchema = z.array(z.object({ id: z.coerce.number().int().positive(), qty: z.coerce.number().int().min(0).max(20) })).max(20).default([]);

router.post('/quote', (req, res) => {
  const p = z.object({
    cabin: z.string().max(60), checkIn: z.string(), checkOut: z.string(), guests: z.coerce.number().int().min(1).max(20), extras: extrasSchema,
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Datos inválidos' });
  const c = core.getCabinBySlug(p.data.cabin);
  if (!c || !c.active) return res.status(404).json({ error: 'Alojamiento no encontrado' });
  core.expirePending();
  try {
    const q = core.quote(c, p.data.checkIn, p.data.checkOut, p.data.guests, p.data.extras);
    const available = core.isAvailable(c.id, p.data.checkIn, p.data.checkOut);
    const eligibleExtras = core.listExtras().filter((e) => core.extraEligible(e, p.data.checkIn, q.nights)).map(publicExtra);
    res.json({ ...q, available, eligibleExtras });
  } catch (e) {
    if (e instanceof core.BookingError) return res.status(e.status).json({ error: e.message, code: e.code });
    throw e;
  }
});

// RUT chileno opcional (validación de dígito verificador)
function validRut(rut) {
  const clean = rut.replace(/[.\-\s]/g, '').toUpperCase();
  if (!/^\d{7,8}[0-9K]$/.test(clean)) return false;
  const body = clean.slice(0, -1);
  let sum = 0;
  let mul = 2;
  for (let i = body.length - 1; i >= 0; i--) { sum += Number(body[i]) * mul; mul = mul === 7 ? 2 : mul + 1; }
  const dv = 11 - (sum % 11);
  const expected = dv === 11 ? '0' : dv === 10 ? 'K' : String(dv);
  return clean.slice(-1) === expected;
}

const bookingSchema = z.object({
  cabin: z.string().max(60),
  checkIn: z.string(),
  checkOut: z.string(),
  guests: z.coerce.number().int().min(1).max(20),
  extras: extrasSchema,
  name: z.string().trim().min(3, 'Ingresa tu nombre completo').max(100),
  email: z.string().trim().toLowerCase().email('Email inválido').max(150),
  phone: z.string().trim().regex(/^\+?[0-9\s()-]{8,22}$/, 'Teléfono inválido'),
  country: z.string().trim().refine(isCountry, 'Elige tu país'),
  rut: z.string().trim().max(20).optional().or(z.literal('')).refine((v) => !v || (/^\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]$/.test(v) ? validRut(v) : /^[A-Za-z0-9.\- ]{4,20}$/.test(v)), 'RUT/DNI inválido'),
  paymentMethod: z.enum(['webpay', 'mercadopago', 'transfer']),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  acceptTerms: z.literal(true, { message: 'Debes aceptar las condiciones de reserva' }),
  website: z.string().max(0).optional().or(z.literal('')), // honeypot anti-bots
});

/** Crea reserva pendiente (bloquea fechas) e inicia transacción Webpay. */
router.post('/bookings', bookingLimiter, async (req, res) => {
  const p = bookingSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.issues[0]?.message || 'Datos inválidos' });
  const d = p.data;
  const cabin = core.getCabinBySlug(d.cabin);
  if (!cabin || !cabin.active) return res.status(404).json({ error: 'Alojamiento no encontrado' });

  const settings = core.getSettings();
  if (!paymentMethods(settings).some((m) => m.id === d.paymentMethod)) return res.status(400).json({ error: 'Ese método de pago no está disponible.' });
  const holdMin = d.paymentMethod === 'transfer'
    ? Math.min(72, Math.max(1, Number(settings.transfer_hours || 24))) * 60
    : Math.min(60, Math.max(10, Number(settings.hold_minutes || 25)));
  let booking;
  await ical.syncDueWithin(6000, 15); // antes de cobrar, revisa calendarios externos recientes
  try {
    core.expirePending();
    // Bloque síncrono + transacción: chequeo de disponibilidad e inserción son atómicos.
    booking = tx(() => {
      const q = core.quote(cabin, d.checkIn, d.checkOut, d.guests, d.extras, settings);
      if (!core.isAvailable(cabin.id, d.checkIn, d.checkOut)) {
        throw new core.BookingError('Lo sentimos, esas fechas acaban de ser reservadas. Elige otras fechas u otro alojamiento.', 409, 'unavailable');
      }
      const code = 'CC' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase();
      const publicToken = crypto.randomBytes(24).toString('base64url');
      const expires = new Date(Date.now() + holdMin * 60000).toISOString();
      const r = db.prepare(`INSERT INTO bookings (code, public_token, cabin_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone, guest_rut, guest_country, notes, lodging_total, extras_total, total, status, source, expires_at, payment_method)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending','web',?,?)`)
        .run(code, publicToken, cabin.id, d.checkIn, d.checkOut, q.nights, d.guests, d.name, d.email, d.phone, d.rut || null, d.country, d.notes || null, q.lodgingTotal, q.extrasTotal, q.total, expires, d.paymentMethod);
      const ins = db.prepare('INSERT INTO booking_extras (booking_id, extra_id, name, qty, unit_price, total) VALUES (?,?,?,?,?,?)');
      for (const l of q.extras) ins.run(r.lastInsertRowid, l.id, l.name, l.qty, l.unit_price, l.total);
      return { id: Number(r.lastInsertRowid), code, publicToken, total: q.total, nights: q.nights, expires };
    });
  } catch (e) {
    if (e instanceof core.BookingError) return res.status(e.status).json({ error: e.message, code: e.code });
    throw e;
  }

  const resultPath = `/reserva/resultado?ref=${encodeURIComponent(booking.publicToken)}`;
  if (d.paymentMethod === 'transfer') {
    audit('public', 'booking.transfer', { code: booking.code, total: booking.total }, req.ip);
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id);
    const extras = db.prepare('SELECT name, qty, total FROM booking_extras WHERE booking_id = ?').all(b.id);
    mail.sendTransferInstructions(b, cabin.name, settings, extras);
    return res.json({ redirect: resultPath, code: booking.code });
  }
  try {
    if (d.paymentMethod === 'mercadopago') {
      const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(booking.id);
      const url = await mercadopago.createPreference(b, cabin.name, req.siteUrl);
      return res.json({ redirect: url, code: booking.code });
    }
    const returnUrl = `${req.siteUrl}/api/webpay/return`;
    const resp = await webpay.create(booking.code, booking.publicToken.slice(0, 20), booking.total, returnUrl);
    db.prepare("UPDATE bookings SET webpay_token = ?, updated_at = datetime('now') WHERE id = ?").run(resp.token, booking.id);
    res.json({ webpay: { url: resp.url, token: resp.token }, code: booking.code });
  } catch (e) {
    console.error(`[${d.paymentMethod}] error al iniciar el pago:`, e.message);
    db.prepare("UPDATE bookings SET status = 'failed', updated_at = datetime('now') WHERE id = ?").run(booking.id);
    res.status(502).json({ error: 'No pudimos conectar con el medio de pago. Intenta nuevamente en unos minutos o elige otro método.' });
  }
});

/** Resultado de una reserva para la página de confirmación. */
router.get('/bookings/result/:token', (req, res) => {
  const t = String(req.params.token);
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(t)) return res.status(404).json({ error: 'No encontrada' });
  const b = db.prepare(`SELECT b.*, c.name AS cabin_name, c.slug AS cabin_slug, c.images AS cabin_images FROM bookings b JOIN cabins c ON c.id = b.cabin_id WHERE public_token = ?`).get(t);
  if (!b) return res.status(404).json({ error: 'No encontrada' });
  const extras = db.prepare('SELECT name, qty, total FROM booking_extras WHERE booking_id = ?').all(b.id);
  const s = core.getSettings();
  res.json({
    code: b.code, status: b.status, cabin: b.cabin_name, cabinSlug: b.cabin_slug, image: JSON.parse(b.cabin_images)[0] || null,
    checkIn: b.check_in, checkOut: b.check_out, nights: b.nights, guests: b.guests, name: b.guest_name.split(' ')[0],
    lodgingTotal: b.lodging_total, extras, total: b.total,
    card: b.webpay_card ? `**** ${b.webpay_card}` : null, authCode: b.webpay_auth_code, paidAt: b.paid_at,
    checkInTime: s.check_in_time, checkOutTime: s.check_out_time, whatsapp: s.whatsapp, address: s.address,
    paymentMethod: b.payment_method, expiresAt: b.expires_at, hostName: getContent().about.host_name,
    guideUrl: b.status === 'paid' ? guestGuide()?.path || null : null,
    transferInfo: b.payment_method === 'transfer' && b.status === 'pending' ? s.transfer_info : null,
  });
});

router.post('/contact', contactLimiter, async (req, res) => {
  const p = z.object({
    name: z.string().trim().min(2).max(100),
    email: z.string().trim().email().max(150),
    phone: z.string().trim().max(25).optional().or(z.literal('')),
    message: z.string().trim().min(5).max(3000),
    website: z.string().max(0).optional().or(z.literal('')),
  }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Revisa los campos del formulario.' });
  const m = p.data;
  db.prepare('INSERT INTO messages (name, email, phone, message) VALUES (?, ?, ?, ?)').run(m.name, m.email, m.phone || null, m.message);
  audit('public', 'contact.message', { email: m.email }, req.ip);
  mail.sendContactNotice(m, core.getSettings());
  res.json({ ok: true });
});

module.exports = router;
