'use strict';
const express = require('express');
const path = require('node:path');
const fs = require('node:fs');
const config = require('../config');
const { currentTenant } = require('../tenancy');
const { getContent, saveContent, FONT_NAMES } = require('../content');
const { resolveMapQuery } = require('../map-link');
const { editableSite } = require('../panel-fields');
const crypto = require('node:crypto');
const { z } = require('zod');
const rateLimit = require('express-rate-limit');
const { db, tx, audit } = require('../db');
const core = require('../booking-core');
const auth = require('../auth');
const webpay = require('../webpay');
const mercadopago = require('../mercadopago');
const { sendConfirmation } = require('./payments');
const mail = require('../mail');
const ical = require('../ical');
const { guestGuide } = require('../guest-guide');
const { getSecret, setSecret, mask } = require('../secrets');
const { webpayConfig, mpConfig, allowTest, testModeActive } = require('../payment-config');
const { isValidDate, addDays, diffDays, todayChile } = require('../dates');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false,
  skipSuccessfulRequests: true, message: { error: 'Demasiados intentos fallidos. Espera 15 minutos.' },
});

// Las respuestas del panel nunca se guardan en caché.
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

const dateStr = z.string().refine(isValidDate, 'Fecha inválida');
// Errores de validación en palabras simples (el panel lo usan personas sin conocimientos técnicos).
const FIELD_LABELS = {
  email: 'Email', whatsapp: 'WhatsApp', phone: 'Teléfono', address: 'Dirección', booking_note: 'Nota para quien reserva',
  hold_minutes: 'Minutos para terminar el pago', max_nights: 'Máximo de noches por reserva', min_advance_days: 'Días de anticipación mínima',
  check_in_time: 'Hora check-in', check_out_time: 'Hora check-out', name: 'Nombre', description: 'Descripción',
  price: 'Precio', compare_price: 'Precio normal tachado', max_qty: 'Cantidad máxima', min_nights: 'Noches mínimas', sort: 'Orden',
  valid_from: 'Válido desde', valid_to: 'Válido hasta', image: 'Foto', base_price: 'Precio noche (dom–jue)', weekend_price: 'Precio noche (vie–sáb)',
  capacity: 'Capacidad máxima', included_guests: 'Huéspedes incluidos', extra_guest_price: 'Cobro por huésped adicional', start: 'Desde', end: 'Hasta',
  transfer_hours: 'Horas para transferir', transfer_info: 'Datos para transferir',
};
function friendlyIssue(i) {
  const field = FIELD_LABELS[i.path[i.path.length - 1]] || i.path.join('.') || 'Dato';
  if (!/^(Invalid|Too |Expected|Unrecognized)/.test(i.message)) return i.message.includes(':') ? i.message : `${field}: ${i.message}`; // mensaje propio, ya en español
  if (i.code === 'too_small') return i.origin === 'string' ? `${field}: está vacío o es muy corto` : `${field}: el mínimo es ${i.minimum}`;
  if (i.code === 'too_big') return i.origin === 'string' ? `${field}: es demasiado largo (máx. ${i.maximum} caracteres)` : `${field}: el máximo es ${i.maximum}`;
  if (i.code === 'invalid_format' && i.format === 'email') return `${field}: no es un email válido`;
  if (i.code === 'invalid_type') return `${field}: falta completar este dato`;
  return `${field}: revisa este dato`;
}
const bad = (res, p) => res.status(400).json({ error: p.error.issues.map(friendlyIssue).join(' · ') });

// ---------- Sesión ----------
router.post('/login', loginLimiter, async (req, res) => {
  const p = z.object({ email: z.string().max(150), password: z.string().max(200) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Datos inválidos' });
  const admin = await auth.verifyLogin(p.data.email, p.data.password);
  if (!admin) {
    audit('anon', 'login.failed', { email: p.data.email.slice(0, 100) }, req.ip);
    return res.status(401).json({ error: 'Email o contraseña incorrectos' });
  }
  const csrf = auth.createSession(res, admin.id, req.ip);
  audit(admin.email, 'login.ok', null, req.ip);
  res.json({ email: admin.email, role: admin.role, protected: Boolean(admin.protected), csrf });
});

router.get('/me', (req, res) => {
  const s = auth.loadSession(req);
  if (!s) return res.status(401).json({ error: 'No autorizado' });
  res.json({ email: s.email, role: s.role, protected: Boolean(s.protected), csrf: s.csrf });
});

router.use(auth.requireAdmin);

// Reservado al Dueño: credenciales de pago, reembolsos y usuarios. "Soporte" puede hacer todo lo demás.
router.use('/payments', auth.requireOwner);
router.use('/users', auth.requireUsersAccess);

router.post('/logout', (req, res) => {
  auth.destroySession(req, res);
  res.json({ ok: true });
});

router.post('/password', async (req, res) => {
  const p = z.object({ current: z.string().max(200), next: z.string().max(200) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Datos inválidos' });
  const err = await auth.changePassword(req.admin.id, p.data.current, p.data.next);
  if (err) return res.status(400).json({ error: err });
  audit(req.admin.email, 'password.changed', null, req.ip);
  auth.destroySession(req, res);
  res.json({ ok: true });
});

router.post('/email', async (req, res) => {
  const p = z.object({ current: z.string().max(200), email: z.string().max(150) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Datos inválidos' });
  const err = await auth.changeEmail(req.admin.id, p.data.current, p.data.email);
  if (err) return res.status(400).json({ error: err });
  audit(req.admin.email, 'email.changed', { to: p.data.email.toLowerCase().trim() }, req.ip);
  auth.destroySession(req, res);
  res.json({ ok: true });
});

// ---------- Usuarios del panel (sólo Dueño) ----------
// Nadie se modifica a sí mismo aquí: así siempre queda al menos un Dueño (el que está operando).
const userLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Demasiados cambios seguidos. Espera unos minutos.' } });
const ROLE = z.enum(auth.ROLES);
const confirmPassword = async (req, res, next) => {
  if (await auth.checkPassword(req.admin.id, String(req.body?.current ?? '').slice(0, 200))) return next();
  res.status(400).json({ error: 'Tu contraseña no es correcta.' });
};
const targetUser = (req, res, next) => {
  req.target = auth.getUser(Number(req.params.id));
  if (!req.target) return res.status(404).json({ error: 'Ese usuario ya no existe.' });
  if (req.target.id === req.admin.id) return res.status(400).json({ error: 'No puedes modificar tu propio usuario aquí. Tu email y contraseña se cambian en Ajustes.' });
  if (req.target.protected) return res.status(403).json({ error: 'La cuenta de soporte está protegida: no se puede modificar desde el panel.' });
  next();
};
router.get('/users', (req, res) => res.json(auth.listUsers().map((u) => ({ ...u, me: u.id === req.admin.id }))));
router.post('/users', userLimiter, confirmPassword, async (req, res) => {
  const role = ROLE.safeParse(req.body.role);
  if (!role.success) return res.status(400).json({ error: 'Elige un tipo de usuario.' });
  const r = await auth.createUser(req.body.email ?? '', role.data);
  if (r.error) return res.status(400).json({ error: r.error });
  audit(req.admin.email, 'user.create', { email: r.email, role: role.data }, req.ip);
  res.json({ ok: true, ...r });
});
router.post('/users/:id/role', userLimiter, confirmPassword, targetUser, (req, res) => {
  const role = ROLE.safeParse(req.body.role);
  if (!role.success) return res.status(400).json({ error: 'Elige un tipo de usuario.' });
  auth.setUserRole(req.target.id, role.data);
  audit(req.admin.email, 'user.role', { email: req.target.email, from: req.target.role, to: role.data }, req.ip);
  res.json({ ok: true });
});
router.post('/users/:id/reset', userLimiter, confirmPassword, targetUser, async (req, res) => {
  const temp = await auth.resetUserPassword(req.target.id);
  audit(req.admin.email, 'user.password.reset', { email: req.target.email }, req.ip);
  res.json({ ok: true, email: req.target.email, tempPassword: temp });
});
router.post('/users/:id/delete', userLimiter, confirmPassword, targetUser, (req, res) => {
  auth.deleteUser(req.target.id);
  audit(req.admin.email, 'user.delete', { email: req.target.email, role: req.target.role }, req.ip);
  res.json({ ok: true });
});

// ---------- Dashboard ----------
router.get('/dashboard', (req, res) => {
  core.expirePending();
  const today = todayChile();
  const month = today.slice(0, 7);
  const arrivals = db.prepare(`SELECT b.id, b.code, b.check_in, b.check_out, b.guests, b.guest_name, b.guest_phone, b.total, b.status, c.name AS cabin
     FROM bookings b JOIN cabins c ON c.id = b.cabin_id
     WHERE b.status IN ('paid','manual') AND b.check_out >= ? ORDER BY b.check_in LIMIT 12`).all(today);
  const stats = {
    revenueMonth: db.prepare(`SELECT COALESCE(SUM(total),0) AS n FROM bookings WHERE status = 'paid' AND substr(paid_at,1,7) = ?`).get(month).n,
    bookingsMonth: db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE status IN ('paid','manual') AND substr(check_in,1,7) = ?`).get(month).n,
    inHouse: db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE status IN ('paid','manual') AND check_in <= ? AND check_out > ?`).get(today, today).n,
    pending: db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE status = 'pending' AND payment_method != 'transfer'`).get().n,
    transfersPending: db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE status = 'pending' AND payment_method = 'transfer'`).get().n,
    unreadMessages: db.prepare('SELECT COUNT(*) AS n FROM messages WHERE read = 0').get().n,
    needsRefund: db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE webpay_status = 'NEEDS_MANUAL_REFUND'`).get().n,
  };
  res.json({ today, stats, arrivals, testMode: testModeActive() });
});

// ---------- Reservas ----------
router.get('/bookings', (req, res) => {
  core.expirePending();
  const where = [];
  const args = [];
  const status = String(req.query.status || '');
  if (status === 'active') where.push("b.status IN ('paid','manual','pending')");
  else if (/^[a-z]{3,10}$/.test(status)) { where.push('b.status = ?'); args.push(status); }
  if (isValidDate(req.query.from)) { where.push('b.check_out > ?'); args.push(req.query.from); }
  if (isValidDate(req.query.to)) { where.push('b.check_in < ?'); args.push(req.query.to); }
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (q) { where.push('(b.code LIKE ? OR b.guest_name LIKE ? OR b.guest_email LIKE ? OR b.guest_phone LIKE ?)'); args.push(...Array(4).fill(`%${q}%`)); }
  const rows = db.prepare(`SELECT b.id, b.code, b.check_in, b.check_out, b.nights, b.guests, b.guest_name, b.guest_email, b.guest_phone, b.total, b.status, b.source, b.created_at, b.webpay_status, c.name AS cabin
     FROM bookings b JOIN cabins c ON c.id = b.cabin_id ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY b.check_in DESC LIMIT 300`).all(...args);
  res.json(rows);
});

router.get('/bookings/:id', (req, res) => {
  const b = db.prepare('SELECT b.*, c.name AS cabin FROM bookings b JOIN cabins c ON c.id = b.cabin_id WHERE b.id = ?').get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: 'No encontrada' });
  b.extras = db.prepare('SELECT name, qty, unit_price, total FROM booking_extras WHERE booking_id = ?').all(b.id);
  delete b.public_token;
  const guide = ['paid', 'manual'].includes(b.status) ? guestGuide() : null;
  if (guide) Object.assign(b, { guideUrl: req.siteUrl + guide.path, siteName: req.tenant.name });
  res.json(b);
});

router.post('/bookings', (req, res) => {
  const p = z.object({
    cabinId: z.coerce.number().int().positive(), checkIn: dateStr, checkOut: dateStr,
    guests: z.coerce.number().int().min(1).max(20), name: z.string().trim().min(2).max(100),
    email: z.string().trim().max(150).optional().or(z.literal('')), phone: z.string().trim().max(25).optional().or(z.literal('')),
    total: z.coerce.number().int().min(0).max(100000000), notes: z.string().trim().max(1000).optional().or(z.literal('')),
  }).safeParse(req.body);
  if (!p.success) return bad(res, p);
  const d = p.data;
  const cabin = core.getCabinById(d.cabinId);
  if (!cabin) return res.status(404).json({ error: 'Cabaña no existe' });
  const nights = diffDays(d.checkIn, d.checkOut);
  if (nights < 1 || nights > 120) return res.status(400).json({ error: 'Rango de fechas inválido' });
  core.expirePending();
  try {
    const id = tx(() => {
      if (!core.isAvailable(cabin.id, d.checkIn, d.checkOut)) throw new core.BookingError('La cabaña no está disponible en esas fechas.', 409);
      const code = 'AD' + Date.now().toString(36).toUpperCase() + crypto.randomBytes(2).toString('hex').toUpperCase();
      const r = db.prepare(`INSERT INTO bookings (code, public_token, cabin_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone, notes, lodging_total, extras_total, total, status, source, payment_method)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?,'manual','admin','manual')`)
        .run(code, crypto.randomBytes(24).toString('base64url'), cabin.id, d.checkIn, d.checkOut, nights, d.guests, d.name, d.email || '', d.phone || '', d.notes || null, d.total, d.total);
      return Number(r.lastInsertRowid);
    });
    audit(req.admin.email, 'booking.manual.create', { id, cabin: cabin.slug, ...d }, req.ip);
    res.json({ id });
  } catch (e) {
    if (e instanceof core.BookingError) return res.status(e.status).json({ error: e.message });
    throw e;
  }
});

router.post('/bookings/:id/cancel', (req, res) => {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: 'No encontrada' });
  if (!['manual', 'pending', 'paid'].includes(b.status)) return res.status(400).json({ error: 'Esta reserva no se puede cancelar.' });
  db.prepare("UPDATE bookings SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?").run(b.id);
  audit(req.admin.email, 'booking.cancel', { code: b.code, prev: b.status }, req.ip);
  res.json({ ok: true, note: b.status === 'paid' ? 'Reserva cancelada. El pago NO se devolvió automáticamente: usa "Reembolsar" si corresponde.' : undefined });
});

router.post('/bookings/:id/confirm-payment', (req, res) => {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(req.params.id));
  if (!b) return res.status(404).json({ error: 'No encontrada' });
  if (b.payment_method !== 'transfer' || !['pending', 'expired', 'cancelled'].includes(b.status)) {
    return res.status(400).json({ error: 'Sólo se confirman manualmente reservas por transferencia pendientes.' });
  }
  const ok = tx(() => {
    if (!core.isAvailable(b.cabin_id, b.check_in, b.check_out, { ignoreBookingId: b.id })) return false;
    db.prepare("UPDATE bookings SET status = 'paid', expires_at = NULL, paid_at = ?, webpay_status = 'TRANSFER_CONFIRMED', updated_at = datetime('now') WHERE id = ?")
      .run(new Date().toISOString(), b.id);
    return true;
  });
  if (!ok) return res.status(409).json({ error: 'Las fechas ya fueron tomadas por otra reserva. Contacta al huésped.' });
  audit(req.admin.email, 'booking.transfer.confirmed', { code: b.code, total: b.total }, req.ip);
  sendConfirmation(b.id, req.siteUrl);
  res.json({ ok: true });
});

router.post('/bookings/:id/refund', auth.requireOwner, async (req, res) => {
  const p = z.object({ amount: z.coerce.number().int().positive() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Monto inválido' });
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(Number(req.params.id));
  const refundable = b && ['paid', 'cancelled', 'failed'].includes(b.status) && (
    (b.payment_method === 'webpay' && b.webpay_token && (b.webpay_auth_code || b.webpay_status === 'NEEDS_MANUAL_REFUND'))
    || (b.payment_method === 'mercadopago' && b.mp_payment_id));
  if (!refundable) return res.status(400).json({ error: 'Esta reserva no tiene un pago online reembolsable (las transferencias se devuelven manualmente).' });
  if (p.data.amount > b.total) return res.status(400).json({ error: 'El monto supera el total pagado.' });
  try {
    const r = b.payment_method === 'mercadopago'
      ? await mercadopago.refund(b.mp_payment_id, p.data.amount)
      : await webpay.refund(b.webpay_token, p.data.amount);
    db.prepare("UPDATE bookings SET status = ?, webpay_status = ?, updated_at = datetime('now') WHERE id = ?")
      .run(p.data.amount === b.total ? 'refunded' : b.status, `REFUND_${r.type || r.status || 'OK'}`, b.id);
    audit(req.admin.email, 'booking.refund', { code: b.code, amount: p.data.amount, method: b.payment_method }, req.ip);
    res.json({ ok: true });
  } catch (e) {
    audit(req.admin.email, 'booking.refund.failed', { code: b.code, error: e.message }, req.ip);
    res.status(502).json({ error: 'La pasarela rechazó el reembolso: ' + e.message });
  }
});

// ---------- Calendario y bloqueos ----------
router.get('/calendar', (req, res) => {
  core.expirePending();
  const from = isValidDate(req.query.from) ? req.query.from : todayChile();
  const days = Math.min(62, Math.max(7, Number(req.query.days) || 31));
  const to = addDays(from, days);
  const cabins = core.listCabins({ includeInactive: true }).map((c) => ({ id: c.id, name: c.name, active: c.active }));
  const now = new Date().toISOString();
  const bookings = db.prepare(`SELECT id, cabin_id, code, check_in, check_out, guest_name, status, guests FROM bookings
     WHERE status IN ('paid','manual','pending') AND (status != 'pending' OR expires_at > ?) AND check_in < ? AND check_out > ?`).all(now, to, from);
  const blocks = db.prepare('SELECT * FROM blocks WHERE start_date < ? AND end_date > ?').all(to, from);
  const external = db.prepare(`SELECT e.id, e.cabin_id, e.start_date, e.end_date, s.name AS source FROM ical_events e JOIN ical_sources s ON s.id = e.source_id
    WHERE e.start_date < ? AND e.end_date > ?`).all(to, from);
  res.json({ from, to, days, cabins, bookings, blocks, external });
});

// ---------- Sincronización de calendarios (Airbnb, Booking… vía iCal) ----------
const maskUrl = (u) => { try { const x = new URL(u); return `${x.host}${x.pathname.length > 18 ? x.pathname.slice(0, 14) + '…' : x.pathname}`; } catch { return '—'; } };
router.get('/ical', (req, res) => {
  const base = `${req.siteUrl}/ical/`;
  const cabins = core.listCabins({ includeInactive: true }).map((c) => ({
    id: c.id, name: c.name,
    exportUrl: `${base}${c.slug}-${ical.cabinToken(c.id)}.ics`,
    sources: db.prepare('SELECT id, name, url, last_sync, last_status, last_count FROM ical_sources WHERE cabin_id = ? ORDER BY id').all(c.id)
      .map((s) => ({ ...s, url: maskUrl(s.url) })),
  }));
  res.json({ cabins });
});

router.post('/ical/sources', async (req, res) => {
  const p = z.object({ cabinId: z.coerce.number().int().positive(), name: z.string().trim().min(2).max(40), url: z.string().trim().max(1000) }).safeParse(req.body);
  if (!p.success) return bad(res, p);
  if (!core.getCabinById(p.data.cabinId)) return res.status(404).json({ error: 'Alojamiento no existe' });
  if (db.prepare('SELECT COUNT(*) AS n FROM ical_sources WHERE cabin_id = ?').get(p.data.cabinId).n >= 6) return res.status(409).json({ error: 'Máximo 6 calendarios por alojamiento.' });
  try { await ical.assertSafeUrl(p.data.url); } catch (e) { return res.status(400).json({ error: e.message }); }
  const r = db.prepare('INSERT INTO ical_sources (cabin_id, name, url) VALUES (?, ?, ?)').run(p.data.cabinId, p.data.name, p.data.url);
  const source = db.prepare('SELECT * FROM ical_sources WHERE id = ?').get(Number(r.lastInsertRowid));
  const result = await ical.syncSource(source);
  audit(req.admin.email, 'ical.source.add', { cabinId: p.data.cabinId, name: p.data.name, ok: result.ok }, req.ip);
  res.json({ ok: true, result });
});

router.delete('/ical/sources/:id', (req, res) => {
  db.prepare('DELETE FROM ical_sources WHERE id = ?').run(Number(req.params.id)); // sus eventos se borran en cascada
  audit(req.admin.email, 'ical.source.delete', { id: req.params.id }, req.ip);
  res.json({ ok: true });
});

router.post('/ical/sync', async (req, res) => {
  const sources = db.prepare('SELECT * FROM ical_sources').all();
  const results = [];
  for (const s of sources) results.push({ name: s.name, ...(await ical.syncSource(s)) });
  res.json({ ok: true, results });
});

router.post('/ical/rotate/:cabinId', (req, res) => {
  const id = Number(req.params.cabinId);
  if (!core.getCabinById(id)) return res.status(404).json({ error: 'No existe' });
  ical.cabinToken(id, { rotate: true });
  audit(req.admin.email, 'ical.token.rotate', { cabinId: id }, req.ip);
  res.json({ ok: true });
});

router.post('/blocks', (req, res) => {
  const p = z.object({
    cabinIds: z.array(z.coerce.number().int().positive()).min(1).max(50),
    start: dateStr, end: dateStr, reason: z.string().trim().max(200).optional().or(z.literal('')),
  }).safeParse(req.body);
  if (!p.success) return bad(res, p);
  const { cabinIds, start, end, reason } = p.data;
  if (end <= start || diffDays(start, end) > 400) return res.status(400).json({ error: 'Rango inválido: la fecha final es el día en que vuelve a estar disponible.' });
  const ins = db.prepare('INSERT INTO blocks (cabin_id, start_date, end_date, reason) VALUES (?, ?, ?, ?)');
  tx(() => cabinIds.forEach((id) => ins.run(id, start, end, reason || '')));
  audit(req.admin.email, 'block.create', p.data, req.ip);
  res.json({ ok: true });
});

router.delete('/blocks/:id', (req, res) => {
  const r = db.prepare('DELETE FROM blocks WHERE id = ?').run(Number(req.params.id));
  audit(req.admin.email, 'block.delete', { id: req.params.id }, req.ip);
  res.json({ ok: r.changes > 0 });
});

// ---------- Cabañas ----------
router.get('/cabins', (req, res) => res.json(core.listCabins({ includeInactive: true })));

const KINDS = ['cabana', 'domo', 'habitacion', 'departamento', 'casa', 'glamping', 'tinyhouse', 'camping'];
const imgPath = z.string().max(300).regex(/^\/(uploads|media)\/[A-Za-z0-9_\-/]+\.(webp|jpg|jpeg|png)$/, 'Imagen inválida').refine((v) => !v.includes('..'), 'Imagen inválida');
const cabinSchema = z.object({
  name: z.string().trim().min(2).max(80), tagline: z.string().trim().max(160), description: z.string().trim().max(4000),
  kind: z.enum(KINDS), bedrooms: z.coerce.number().int().min(0).max(20),
  capacity: z.coerce.number().int().min(1).max(20), size_m2: z.coerce.number().int().min(0).max(1000).nullable(),
  beds: z.string().trim().max(160), base_price: z.coerce.number().int().min(1).max(10000000),
  weekend_price: z.coerce.number().int().min(1).max(10000000), included_guests: z.coerce.number().int().min(1).max(20),
  extra_guest_price: z.coerce.number().int().min(0).max(1000000), min_nights: z.coerce.number().int().min(1).max(30),
  active: z.boolean(), amenities: z.array(z.string().trim().min(1).max(80)).max(30),
  images: z.array(imgPath).max(30),
});
const slugify = (s) => s.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'alojamiento';

router.post('/cabins', (req, res) => {
  const p = cabinSchema.safeParse(req.body);
  if (!p.success) return bad(res, p);
  const d = p.data;
  let slug = slugify(d.name);
  for (let i = 2; db.prepare('SELECT 1 FROM cabins WHERE slug = ?').get(slug); i++) slug = `${slugify(d.name)}-${i}`;
  const sort = db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM cabins').get().n;
  const r = db.prepare(`INSERT INTO cabins (slug, name, kind, tagline, description, capacity, size_m2, beds, bedrooms, amenities, images, base_price, weekend_price, included_guests, extra_guest_price, min_nights, active, sort)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(slug, d.name, d.kind, d.tagline, d.description, d.capacity, d.size_m2, d.beds, d.bedrooms, JSON.stringify(d.amenities), JSON.stringify(d.images),
      d.base_price, d.weekend_price, d.included_guests, d.extra_guest_price, d.min_nights, d.active ? 1 : 0, sort);
  audit(req.admin.email, 'cabin.create', { slug, name: d.name }, req.ip);
  res.json({ id: Number(r.lastInsertRowid), slug });
});

router.put('/cabins/:id', (req, res) => {
  const p = cabinSchema.safeParse(req.body);
  if (!p.success) return bad(res, p);
  const d = p.data;
  const r = db.prepare(`UPDATE cabins SET name=?, tagline=?, description=?, kind=?, bedrooms=?, capacity=?, size_m2=?, beds=?, base_price=?, weekend_price=?,
      included_guests=?, extra_guest_price=?, min_nights=?, active=?, amenities=?, images=?, updated_at=datetime('now') WHERE id = ?`)
    .run(d.name, d.tagline, d.description, d.kind, d.bedrooms, d.capacity, d.size_m2, d.beds, d.base_price, d.weekend_price, d.included_guests,
      d.extra_guest_price, d.min_nights, d.active ? 1 : 0, JSON.stringify(d.amenities), JSON.stringify(d.images), Number(req.params.id));
  if (!r.changes) return res.status(404).json({ error: 'No encontrada' });
  audit(req.admin.email, 'cabin.update', { id: req.params.id, ...d, description: undefined }, req.ip);
  res.json({ ok: true });
});

router.delete('/cabins/:id', (req, res) => {
  const id = Number(req.params.id);
  const used = db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE cabin_id = ?').get(id).n;
  if (used) return res.status(409).json({ error: 'Tiene reservas asociadas: en vez de eliminarlo, desmárcalo como "visible".' });
  db.prepare('DELETE FROM cabins WHERE id = ?').run(id);
  audit(req.admin.email, 'cabin.delete', { id }, req.ip);
  res.json({ ok: true });
});

// ---------- Mi sitio (contenido y tema) ----------
router.get('/content', (req, res) => {
  const t = currentTenant();
  // custom: el cliente tiene diseño a medida (tenants/<slug>/views); "editable" dice qué partes de Mi sitio usa.
  const editable = editableSite(t);
  res.json({ content: getContent(), fonts: FONT_NAMES, tenant: { name: t.name, slug: t.slug, custom: !!editable }, editable });
});
router.put('/content', async (req, res) => {
  const body = req.body || {};
  // Un enlace de Google Maps se guarda como coordenadas o nombre del lugar (un enlace no sirve como búsqueda).
  if (typeof body.location?.map_query === 'string') {
    const m = await resolveMapQuery(body.location.map_query.slice(0, 2000));
    if (m.error) return res.status(400).json({ error: `Mapa: ${m.error}` });
    body.location.map_query = m.query;
  }
  const r = saveContent(body);
  if (r.error) return res.status(400).json({ error: r.error });
  audit(req.admin.email, 'content.update', null, req.ip);
  res.json({ ok: true, mapQuery: r.content.location.map_query });
});

// ---------- Fotos (biblioteca de medios del cliente) ----------
const MAX_FILES = 400;
const uploadDir = () => path.join(config.dataDir, 'uploads', currentTenant().slug);
/** Tipo real por "firma" del archivo (no por su nombre). */
function sniffImage(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}
const FILE_RE = /^[a-f0-9]{24}\.(webp|jpg|png)$/;

router.get('/media', (req, res) => {
  const dir = uploadDir();
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => FILE_RE.test(f)) : [];
  const list = files.map((f) => { const st = fs.statSync(path.join(dir, f)); return { url: `/uploads/${f}`, size: st.size, mtime: st.mtimeMs }; })
    .sort((a, b) => b.mtime - a.mtime);
  res.json(list);
});

router.post('/media', (req, res) => {
  const buf = req.body;
  if (!Buffer.isBuffer(buf) || !buf.length) return res.status(400).json({ error: 'Envía una imagen (JPG, PNG o WEBP) de hasta 6 MB.' });
  const ext = sniffImage(buf);
  if (!ext) return res.status(415).json({ error: 'El archivo no es una imagen JPG, PNG o WEBP válida.' });
  const dir = uploadDir();
  fs.mkdirSync(dir, { recursive: true });
  if (fs.readdirSync(dir).length >= MAX_FILES) return res.status(409).json({ error: `Llegaste al máximo de ${MAX_FILES} fotos. Elimina algunas antes de subir más.` });
  const name = `${crypto.randomBytes(12).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(dir, name), buf, { flag: 'wx' });
  audit(req.admin.email, 'media.upload', { name, size: buf.length }, req.ip);
  res.json({ url: `/uploads/${name}` });
});

router.delete('/media/:file', (req, res) => {
  const f = String(req.params.file);
  if (!FILE_RE.test(f)) return res.status(400).json({ error: 'Archivo inválido' });
  const p = path.join(uploadDir(), f);
  if (fs.existsSync(p)) fs.unlinkSync(p);
  audit(req.admin.email, 'media.delete', { file: f }, req.ip);
  res.json({ ok: true });
});

// ---------- Temporadas / precios especiales ----------
router.get('/rates', (req, res) => {
  res.json(db.prepare('SELECT r.*, c.name AS cabin FROM rates r LEFT JOIN cabins c ON c.id = r.cabin_id ORDER BY start_date DESC').all());
});
router.post('/rates', (req, res) => {
  const p = z.object({
    cabinId: z.coerce.number().int().positive().nullable(), name: z.string().trim().max(80),
    start: dateStr, end: dateStr, price: z.coerce.number().int().min(1).max(10000000),
    minNights: z.coerce.number().int().min(1).max(30).nullable(),
  }).safeParse(req.body);
  if (!p.success) return bad(res, p);
  const d = p.data;
  if (d.end < d.start) return res.status(400).json({ error: 'La fecha final debe ser posterior a la inicial.' });
  db.prepare('INSERT INTO rates (cabin_id, name, start_date, end_date, price, min_nights) VALUES (?,?,?,?,?,?)')
    .run(d.cabinId, d.name, d.start, d.end, d.price, d.minNights);
  audit(req.admin.email, 'rate.create', d, req.ip);
  res.json({ ok: true });
});
router.delete('/rates/:id', (req, res) => {
  db.prepare('DELETE FROM rates WHERE id = ?').run(Number(req.params.id));
  audit(req.admin.email, 'rate.delete', { id: req.params.id }, req.ip);
  res.json({ ok: true });
});

// ---------- Extras / promociones ----------
const extraSchema = z.object({
  name: z.string().trim().min(2).max(80), description: z.string().trim().max(400),
  price: z.coerce.number().int().min(1).max(10000000), compare_price: z.coerce.number().int().min(0).max(10000000).nullable(),
  pricing: z.enum(['per_stay', 'per_night', 'nightly_qty']), max_qty: z.coerce.number().int().min(1).max(20),
  min_nights: z.coerce.number().int().min(1).max(30), valid_from: dateStr.nullable(), valid_to: dateStr.nullable(),
  is_promo: z.boolean(), active: z.boolean(), sort: z.coerce.number().int().min(0).max(999),
  image: imgPath.nullable(), // foto subida desde el panel (/uploads/…) o del diseño (/media/…)
});
const extraArgs = (d) => [d.name, d.description, d.price, d.compare_price || null, d.pricing, d.max_qty, d.min_nights, d.valid_from, d.valid_to, d.is_promo ? 1 : 0, d.active ? 1 : 0, d.sort, d.image];

router.get('/extras', (req, res) => res.json(core.listExtras({ includeInactive: true })));
router.post('/extras', (req, res) => {
  const p = extraSchema.safeParse(req.body);
  if (!p.success) return bad(res, p);
  const r = db.prepare(`INSERT INTO extras (name, description, price, compare_price, pricing, max_qty, min_nights, valid_from, valid_to, is_promo, active, sort, image)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(...extraArgs(p.data));
  audit(req.admin.email, 'extra.create', p.data, req.ip);
  res.json({ id: Number(r.lastInsertRowid) });
});
router.put('/extras/:id', (req, res) => {
  const p = extraSchema.safeParse(req.body);
  if (!p.success) return bad(res, p);
  const r = db.prepare(`UPDATE extras SET name=?, description=?, price=?, compare_price=?, pricing=?, max_qty=?, min_nights=?, valid_from=?, valid_to=?, is_promo=?, active=?, sort=?, image=? WHERE id = ?`)
    .run(...extraArgs(p.data), Number(req.params.id));
  if (!r.changes) return res.status(404).json({ error: 'No encontrado' });
  audit(req.admin.email, 'extra.update', { id: req.params.id, ...p.data }, req.ip);
  res.json({ ok: true });
});
router.delete('/extras/:id', (req, res) => {
  db.prepare('DELETE FROM extras WHERE id = ?').run(Number(req.params.id));
  audit(req.admin.email, 'extra.delete', { id: req.params.id }, req.ip);
  res.json({ ok: true });
});

// ---------- Ajustes ----------
const SETTINGS_SCHEMA = z.object({
  hold_minutes: z.coerce.number().int().min(10).max(60),
  max_nights: z.coerce.number().int().min(1).max(120),
  min_advance_days: z.coerce.number().int().min(0).max(60),
  check_in_time: z.string().regex(/^\d{2}:\d{2}$/), check_out_time: z.string().regex(/^\d{2}:\d{2}$/),
  whatsapp: z.string().regex(/^$|^\d{8,15}$/, 'WhatsApp: sólo números con código de país, ej: 56912345678'),
  phone: z.string().trim().max(30),
  // Puede quedar vacío (p. ej. mientras el dueño no entrega su correo): así se pueden guardar los demás ajustes.
  email: z.string().trim().max(150).refine((v) => !v || z.email().safeParse(v).success, 'Email para avisos: no es un email válido (puedes dejarlo vacío)'),
  address: z.string().trim().max(200), booking_note: z.string().trim().max(600),
});
router.get('/settings', (req, res) => res.json(core.getSettings()));
router.put('/settings', (req, res) => {
  const p = SETTINGS_SCHEMA.safeParse(req.body);
  if (!p.success) return bad(res, p);
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  tx(() => Object.entries(p.data).forEach(([k, v]) => up.run(k, String(v))));
  audit(req.admin.email, 'settings.update', p.data, req.ip);
  res.json({ ok: true });
});

// ---------- Pagos (credenciales del cliente, cifradas; nunca se devuelven) ----------
function paymentsState() {
  const s = core.getSettings();
  const wp = webpayConfig();
  const mp = mpConfig();
  const code = getSecret('webpay_commerce_code');
  return {
    allowTest: allowTest(),
    webpay: { enabled: s.pay_webpay === '1', env: wp.env, ready: wp.ready, commerceCode: code, apiKey: mask(getSecret('webpay_api_key')) },
    mercadopago: { enabled: s.pay_mercadopago === '1', ready: mp.ready, test: mp.test, token: mask(mp.token) },
    transfer: { enabled: s.pay_transfer === '1', hours: Number(s.transfer_hours || 24), info: s.transfer_info || '' },
  };
}
router.get('/payments', (req, res) => res.json(paymentsState()));

const MP_TOKEN = z.string().trim().regex(/^$|^(TEST|APP_USR)-[A-Za-z0-9-]{20,220}$/, 'Access Token de Mercado Pago inválido (empieza con APP_USR- o TEST-)');
const PAYMENTS_SCHEMA = z.object({
  pay_webpay: z.boolean(), pay_mercadopago: z.boolean(), pay_transfer: z.boolean(),
  webpay_env: z.enum(['integration', 'production']),
  webpay_commerce_code: z.string().trim().regex(/^$|^\d{12}$/, 'El código de comercio de Webpay tiene 12 dígitos'),
  webpay_api_key: z.string().trim().regex(/^$|^[A-Za-z0-9]{20,128}$/, 'API Key de Webpay inválida'),
  mp_access_token: MP_TOKEN,
  clear: z.array(z.enum(['webpay', 'mercadopago'])).max(2).default([]),
  transfer_hours: z.coerce.number().int().min(1).max(72),
  transfer_info: z.string().trim().max(800),
});

router.put('/payments', (req, res) => {
  const p = PAYMENTS_SCHEMA.safeParse(req.body);
  if (!p.success) return bad(res, p);
  const d = p.data;
  // Campos de credenciales vacíos = conservar lo guardado. "clear" = borrar.
  if (d.clear.includes('webpay')) { setSecret('webpay_commerce_code', ''); setSecret('webpay_api_key', ''); }
  if (d.clear.includes('mercadopago')) setSecret('mp_access_token', '');
  if (d.webpay_commerce_code) setSecret('webpay_commerce_code', d.webpay_commerce_code);
  if (d.webpay_api_key) setSecret('webpay_api_key', d.webpay_api_key);
  if (d.mp_access_token) {
    if (d.mp_access_token.startsWith('TEST-') && !allowTest()) return res.status(400).json({ error: 'Este servidor no acepta credenciales de prueba de Mercado Pago (TEST-).' });
    setSecret('mp_access_token', d.mp_access_token);
  }
  if (d.webpay_env === 'production' && !(getSecret('webpay_commerce_code') && getSecret('webpay_api_key'))) {
    return res.status(400).json({ error: 'Para usar Webpay en producción ingresa el código de comercio y la API Key que entrega Transbank.' });
  }
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  tx(() => {
    up.run('pay_webpay', d.pay_webpay ? '1' : '0');
    up.run('pay_mercadopago', d.pay_mercadopago ? '1' : '0');
    up.run('pay_transfer', d.pay_transfer ? '1' : '0');
    up.run('webpay_env', d.webpay_env);
    up.run('transfer_hours', String(d.transfer_hours));
    up.run('transfer_info', d.transfer_info);
  });
  // Nunca registrar credenciales en la auditoría
  audit(req.admin.email, 'payments.update', {
    webpay: d.pay_webpay, mercadopago: d.pay_mercadopago, transfer: d.pay_transfer, webpay_env: d.webpay_env,
    changed: ['webpay_commerce_code', 'webpay_api_key', 'mp_access_token'].filter((k) => d[k]), clear: d.clear,
  }, req.ip);
  const st = paymentsState();
  const warn = [];
  if (st.webpay.enabled && !st.webpay.ready) warn.push('Webpay está activado pero no tiene credenciales válidas: no se mostrará.');
  if (st.mercadopago.enabled && !st.mercadopago.ready) warn.push('Mercado Pago está activado pero falta el Access Token: no se mostrará.');
  if (!(st.webpay.enabled && st.webpay.ready) && !(st.mercadopago.enabled && st.mercadopago.ready) && !st.transfer.enabled) warn.push('No hay ningún método de pago disponible: los huéspedes no podrán reservar.');
  res.json({ ok: true, state: st, warnings: warn });
});

const testLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Demasiadas pruebas. Espera unos minutos.' } });
router.post('/payments/test-mp', testLimiter, async (req, res) => {
  // Prueba el token recién escrito (sin guardarlo) o, si el campo está vacío, el guardado.
  const p = z.object({ token: MP_TOKEN.default('') }).safeParse(req.body ?? {});
  if (!p.success) return res.status(400).json({ error: p.error.issues[0].message });
  const tk = p.data.token || mpConfig().token;
  if (!tk) return res.status(400).json({ error: 'Pega primero tu Access Token de Mercado Pago en el campo de arriba.' });
  try {
    const me = await mercadopago.whoami(tk);
    res.json({ ok: true, account: String(me.nickname || me.email || me.id), country: me.site_id, chile: me.site_id === 'MLC' });
  } catch (e) {
    const [msg, code] = e.name === 'TimeoutError' || e.message === 'fetch failed' ? ['No se pudo conectar con Mercado Pago. Intenta de nuevo en unos minutos.', 502]
      : /unauthorized|invalid.*token|policy/i.test(e.message) ? ['Mercado Pago no reconoce este Access Token. Cópialo de nuevo, completo, desde Credenciales de producción.', 400]
        : ['Mercado Pago rechazó el token: ' + e.message, 400];
    res.status(code).json({ error: msg });
  }
});

// El panel muestra primero a quién le llegará; el envío exige esa misma dirección.
router.get('/test-email', (req, res) => {
  const r = mail.testRecipient(core.getSettings());
  res.status(r.error ? 400 : 200).json(r);
});
router.post('/test-email', testLimiter, async (req, res) => {
  const s = core.getSettings();
  const r = await mail.sendTest(s, req.body && req.body.to);
  if (!r.ok) return res.status(400).json({ error: r.error });
  audit(req.admin.email, 'mail.test', { to: r.to }, req.ip);
  res.json({ ok: true, to: r.to });
});

// ---------- Mensajes y auditoría ----------
router.get('/messages', (req, res) => res.json(db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT 200').all()));
router.post('/messages/:id/read', (req, res) => {
  db.prepare('UPDATE messages SET read = 1 WHERE id = ?').run(Number(req.params.id));
  res.json({ ok: true });
});
router.get('/audit', (req, res) => res.json(db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT 200').all()));

module.exports = router;
