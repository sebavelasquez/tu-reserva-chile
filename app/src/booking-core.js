'use strict';
// Lógica central de disponibilidad y precios. TODO precio se calcula en el servidor:
// el navegador nunca envía montos, sólo ids y cantidades.
const { db } = require('./db');
const { isValidDate, addDays, diffDays, weekday, nightsBetween, todayChile } = require('./dates');

class BookingError extends Error {
  constructor(message, status = 400, code = 'invalid') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

function parseCabin(row) {
  if (!row) return null;
  return { ...row, amenities: JSON.parse(row.amenities || '[]'), images: JSON.parse(row.images || '[]'), active: !!row.active };
}

function getCabinById(id) {
  return parseCabin(db.prepare('SELECT * FROM cabins WHERE id = ?').get(id));
}

function getCabinBySlug(slug) {
  return parseCabin(db.prepare('SELECT * FROM cabins WHERE slug = ?').get(slug));
}

function listCabins({ includeInactive = false } = {}) {
  const rows = db.prepare(`SELECT * FROM cabins ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort, id`).all();
  return rows.map(parseCabin);
}

/** Expira reservas pendientes vencidas (libera las fechas). */
function expirePending() {
  db.prepare(`UPDATE bookings SET status = 'expired', updated_at = datetime('now')
              WHERE status = 'pending' AND expires_at < ?`).run(new Date().toISOString());
}

/** Estados que ocupan fechas */
const OCCUPYING = "('paid','manual','pending')";

/**
 * ¿La cabaña está libre para [checkIn, checkOut)? Considera reservas pagadas/manuales,
 * pendientes no vencidas y bloqueos.
 */
function isAvailable(cabinId, checkIn, checkOut, { ignoreBookingId = null } = {}) {
  const now = new Date().toISOString();
  const b = db.prepare(`SELECT 1 FROM bookings
     WHERE cabin_id = ? AND status IN ${OCCUPYING}
       AND (status != 'pending' OR expires_at > ?)
       AND check_in < ? AND check_out > ?
       AND (? IS NULL OR id != ?)
     LIMIT 1`).get(cabinId, now, checkOut, checkIn, ignoreBookingId, ignoreBookingId);
  if (b) return false;
  // Bloqueos manuales y fechas ocupadas en otras plataformas (Airbnb, Booking… vía iCal)
  const k = db.prepare(`SELECT 1 FROM blocks WHERE cabin_id = ? AND start_date < ? AND end_date > ?
     UNION ALL SELECT 1 FROM ical_events WHERE cabin_id = ? AND start_date < ? AND end_date > ? LIMIT 1`)
    .get(cabinId, checkOut, checkIn, cabinId, checkOut, checkIn);
  return !k;
}

/** Noches ocupadas de una cabaña en un rango (para pintar el calendario). */
function occupiedNights(cabinId, from, to) {
  const now = new Date().toISOString();
  const set = new Set();
  const bookings = db.prepare(`SELECT check_in, check_out FROM bookings
     WHERE cabin_id = ? AND status IN ${OCCUPYING} AND (status != 'pending' OR expires_at > ?)
       AND check_in < ? AND check_out > ?`).all(cabinId, now, to, from);
  const blocks = db.prepare(`SELECT start_date AS check_in, end_date AS check_out FROM blocks WHERE cabin_id = ? AND start_date < ? AND end_date > ?
     UNION ALL SELECT start_date, end_date FROM ical_events WHERE cabin_id = ? AND start_date < ? AND end_date > ?`)
    .all(cabinId, to, from, cabinId, to, from);
  for (const r of [...bookings, ...blocks]) {
    for (const n of nightsBetween(r.check_in < from ? from : r.check_in, r.check_out > to ? to : r.check_out)) set.add(n);
  }
  return [...set].sort();
}

function rateFor(cabin, night) {
  const rate = db.prepare(`SELECT price, min_nights FROM rates
      WHERE (cabin_id = ? OR cabin_id IS NULL) AND start_date <= ? AND end_date >= ?
      ORDER BY cabin_id IS NULL, id DESC LIMIT 1`).get(cabin.id, night, night);
  if (rate) return { price: rate.price, minNights: rate.min_nights };
  const wd = weekday(night);
  const isWeekend = wd === 5 || wd === 6; // noches de viernes y sábado
  return { price: isWeekend ? cabin.weekend_price : cabin.base_price, minNights: null };
}

/** Valida fechas/huéspedes y devuelve noches. Lanza BookingError. */
function validateStay(cabin, checkIn, checkOut, guests, settings = getSettings()) {
  if (!isValidDate(checkIn) || !isValidDate(checkOut)) throw new BookingError('Fechas inválidas.');
  const today = todayChile();
  const minStart = addDays(today, Number(settings.min_advance_days || 0));
  if (checkIn < minStart) throw new BookingError('La fecha de llegada no puede ser en el pasado.');
  if (checkIn > addDays(today, 540)) throw new BookingError('Sólo aceptamos reservas hasta 18 meses en adelante.');
  const nights = diffDays(checkIn, checkOut);
  if (nights < 1) throw new BookingError('La salida debe ser posterior a la llegada.');
  const maxNights = Number(settings.max_nights || 30);
  if (nights > maxNights) throw new BookingError(`El máximo de noches por reserva es ${maxNights}.`);
  if (!Number.isInteger(guests) || guests < 1) throw new BookingError('Número de huéspedes inválido.');
  if (cabin && guests > cabin.capacity) throw new BookingError(`${cabin.name} admite hasta ${cabin.capacity} huéspedes.`);
  return nights;
}

function listExtras({ includeInactive = false } = {}) {
  return db.prepare(`SELECT * FROM extras ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort, id`).all()
    .map((e) => ({ ...e, active: !!e.active, is_promo: !!e.is_promo }));
}

function extraEligible(extra, checkIn, nights) {
  if (!extra.active) return false;
  if (nights < (extra.min_nights || 1)) return false;
  if (extra.valid_from && checkIn < extra.valid_from) return false;
  if (extra.valid_to && checkIn > extra.valid_to) return false;
  return true;
}

/**
 * Cotiza una estadía. selectedExtras: [{id, qty}].
 * Devuelve desglose completo calculado en el servidor.
 */
function quote(cabin, checkIn, checkOut, guests, selectedExtras = [], settings = getSettings()) {
  const nights = validateStay(cabin, checkIn, checkOut, guests, settings);
  const nightly = nightsBetween(checkIn, checkOut).map((n) => ({ date: n, ...rateFor(cabin, n) }));
  const requiredMin = Math.max(cabin.min_nights || 1, ...nightly.map((n) => n.minNights || 1));
  if (nights < requiredMin) throw new BookingError(`Para estas fechas la estadía mínima es de ${requiredMin} noches.`, 400, 'min_nights');

  const extraGuests = Math.max(0, guests - cabin.included_guests);
  const nightsTotal = nightly.reduce((s, n) => s + n.price, 0);
  const extraGuestsTotal = extraGuests * cabin.extra_guest_price * nights;
  const lodgingTotal = nightsTotal + extraGuestsTotal;

  const allExtras = new Map(listExtras().map((e) => [e.id, e]));
  const lines = [];
  const seen = new Set();
  for (const sel of selectedExtras) {
    const id = Number(sel.id);
    const qty = Number(sel.qty);
    if (!Number.isInteger(qty) || qty <= 0) continue;
    if (seen.has(id)) throw new BookingError('Extra duplicado.');
    seen.add(id);
    const e = allExtras.get(id);
    if (!e) throw new BookingError('Uno de los extras seleccionados ya no está disponible.', 409, 'extra_unavailable');
    if (!extraEligible(e, checkIn, nights)) throw new BookingError(`"${e.name}" no aplica para esta reserva.`, 409, 'extra_unavailable');
    if (qty > e.max_qty) throw new BookingError(`Cantidad máxima para "${e.name}": ${e.max_qty}.`);
    if (e.pricing === 'nightly_qty' && qty > nights) throw new BookingError(`"${e.name}": máximo ${nights} (una por noche).`);
    const unit = e.pricing === 'per_night' ? e.price * nights : e.price;
    lines.push({ id: e.id, name: e.name, qty, unit_price: unit, total: unit * qty, pricing: e.pricing });
  }
  const extrasTotal = lines.reduce((s, l) => s + l.total, 0);
  const total = lodgingTotal + extrasTotal;
  if (!Number.isSafeInteger(total) || total <= 0) throw new BookingError('Monto inválido.');

  return {
    cabin: { id: cabin.id, slug: cabin.slug, name: cabin.name },
    checkIn, checkOut, nights, guests,
    nightly: nightly.map(({ date, price }) => ({ date, price })),
    nightsTotal, extraGuests, extraGuestPrice: cabin.extra_guest_price, extraGuestsTotal,
    lodgingTotal, extras: lines, extrasTotal, total,
  };
}

module.exports = {
  BookingError, getSettings, getCabinById, getCabinBySlug, listCabins, listExtras, extraEligible,
  expirePending, isAvailable, occupiedNights, quote, validateStay,
};
