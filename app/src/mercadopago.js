'use strict';
// Mercado Pago Checkout Pro vía API REST (sin SDK). Nunca se confía en los parámetros de
// retorno: siempre se consulta el pago a la API de Mercado Pago antes de confirmar.
const crypto = require('node:crypto');
const { mpConfig } = require('./payment-config');
const { currentTenant } = require('./tenancy');

const API = 'https://api.mercadopago.com';
const enabled = () => mpConfig().ready;
const isTest = () => mpConfig().test;

async function mp(path, { method = 'GET', body, idempotencyKey, token } = {}) {
  const tk = token || mpConfig().token;
  if (!tk) throw new Error('Mercado Pago no está configurado para este sitio.');
  const res = await fetch(API + path, {
    method,
    headers: {
      Authorization: `Bearer ${tk}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.message || data.error)) || `Mercado Pago respondió ${res.status}`);
  return data;
}

/**
 * Nombre que ve el huésped en la cartola de su tarjeta: máx. 13 caracteres (límite de Mercado Pago), sin tildes.
 * Si no cabe, primero se quitan los espacios y luego el tipo de alojamiento: "Cabañas Conguillío" → CONGUILLIO.
 */
function statementName(name) {
  const clean = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean.length <= 13) return clean;
  const joined = clean.replace(/ /g, '');
  if (joined.length <= 13) return joined;
  const short = clean.replace(/^(CABANAS?|DOMOS?|HOSTAL|HOTEL|LODGE|REFUGIO|HOSTERIA|COMPLEJO|CAMPING|CASA) (Y (CABANAS?|DOMOS?) )?/, '');
  return (short.length <= 13 ? short : short.replace(/ /g, '')).slice(0, 13);
}

/** Crea la preferencia de pago y devuelve la URL a la que se redirige al huésped. */
/** base: URL del sitio del cliente (https://dominio), para las URLs de retorno. */
async function createPreference(b, cabinName, base) {
  const pref = await mp('/checkout/preferences', {
    method: 'POST',
    idempotencyKey: `pref-${b.code}`,
    body: {
      items: [{ id: b.code, title: `Reserva ${cabinName} · ${b.nights} noche(s)`, quantity: 1, unit_price: b.total, currency_id: 'CLP' }],
      payer: { name: b.guest_name, email: b.guest_email },
      external_reference: b.code,
      back_urls: { success: `${base}/api/mp/return`, failure: `${base}/api/mp/return`, pending: `${base}/api/mp/return` },
      auto_return: 'approved',
      binary_mode: true, // sólo aprobado o rechazado (sin pagos "pendientes" en efectivo)
      statement_descriptor: statementName(currentTenant().name),
      expires: true,
      expiration_date_to: b.expires_at,
      ...(base.startsWith('https://') ? { notification_url: `${base}/api/mp/webhook` } : {}),
    },
  });
  return isTest() && pref.sandbox_init_point ? pref.sandbox_init_point : pref.init_point;
}

const getPayment = (id) => mp(`/v1/payments/${encodeURIComponent(id)}`);
const refund = (id, amount) => mp(`/v1/payments/${encodeURIComponent(id)}/refunds`, {
  method: 'POST', body: { amount }, idempotencyKey: crypto.randomUUID(),
});

/** Verifica un token (para el botón "Probar" del panel). */
const whoami = (token) => mp('/users/me', { token });

module.exports = { statementName, enabled, createPreference, getPayment, refund, whoami };
