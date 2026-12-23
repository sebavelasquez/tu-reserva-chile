'use strict';
const express = require('express');
const { db, tx, audit } = require('../db');
const core = require('../booking-core');
const webpay = require('../webpay');
const mercadopago = require('../mercadopago');
const mail = require('../mail');

const router = express.Router();
const inFlight = new Set();

const TOKEN_RE = /^[A-Za-z0-9]{20,100}$/;
const CODE_RE = /^[A-Z0-9]{6,26}$/;
const resultUrl = (b, extra = '') => `/reserva/resultado?ref=${encodeURIComponent(b.public_token)}${extra}`;

function finalize(bookingId, fields) {
  const cols = Object.keys(fields).map((k) => `${k} = ?`).join(', ');
  db.prepare(`UPDATE bookings SET ${cols}, updated_at = datetime('now') WHERE id = ?`).run(...Object.values(fields), bookingId);
}

function sendConfirmation(bookingId, siteUrl) {
  const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(bookingId);
  const cabin = core.getCabinById(b.cabin_id);
  const extras = db.prepare('SELECT name, qty, total FROM booking_extras WHERE booking_id = ?').all(b.id);
  mail.sendBookingConfirmation(b, cabin.name, extras, core.getSettings(), siteUrl);
}

/**
 * Marca como pagada una reserva cuyo pago YA fue verificado con la pasarela.
 * Si mientras tanto otra reserva tomó las fechas, reembolsa automáticamente.
 * Devuelve 'paid' | 'refunded' | 'needs_refund'.
 */
async function confirmPaid(b, fields, refundFn, ip, siteUrl) {
  const ok = tx(() => {
    const fresh = db.prepare('SELECT status FROM bookings WHERE id = ?').get(b.id);
    if (fresh.status === 'paid') return true; // idempotente
    if (!core.isAvailable(b.cabin_id, b.check_in, b.check_out, { ignoreBookingId: b.id })) return false;
    finalize(b.id, { status: 'paid', expires_at: null, paid_at: new Date().toISOString(), ...fields });
    return true;
  });
  if (ok) {
    if (b.status !== 'paid') {
      audit('payment', 'payment.approved', { code: b.code, amount: b.total, method: b.payment_method }, ip);
      sendConfirmation(b.id, siteUrl);
    }
    return 'paid';
  }
  let refunded = false;
  try { await refundFn(); refunded = true; } catch (e) { console.error('[pago] reembolso automático falló:', e.message); }
  finalize(b.id, { status: refunded ? 'refunded' : 'failed', webpay_status: refunded ? 'AUTO_REFUND' : 'NEEDS_MANUAL_REFUND' });
  audit('payment', 'payment.conflict', { code: b.code, refunded, method: b.payment_method }, ip);
  return refunded ? 'refunded' : 'needs_refund';
}

// =================== WEBPAY PLUS ===================
/**
 * Casos según la documentación de Transbank:
 *  - token_ws                        → flujo normal: confirmar (commit)
 *  - TBK_TOKEN (+ TBK_ORDEN_COMPRA)  → el usuario anuló el pago
 *  - sólo TBK_ORDEN_COMPRA           → timeout en el formulario
 *  - token_ws + TBK_TOKEN            → error en el formulario de pago
 */
async function webpayReturn(req, res) {
  const p = { ...req.query, ...(req.body || {}) };
  const tokenWs = typeof p.token_ws === 'string' ? p.token_ws : null;
  const tbkToken = typeof p.TBK_TOKEN === 'string' ? p.TBK_TOKEN : null;
  const tbkOrder = typeof p.TBK_ORDEN_COMPRA === 'string' ? p.TBK_ORDEN_COMPRA : null;

  if (!tokenWs || tbkToken) {
    const token = tbkToken || tokenWs;
    let b = token && TOKEN_RE.test(token) ? db.prepare('SELECT * FROM bookings WHERE webpay_token = ?').get(token) : null;
    if (!b && tbkOrder && CODE_RE.test(tbkOrder)) b = db.prepare("SELECT * FROM bookings WHERE code = ? AND payment_method = 'webpay'").get(tbkOrder);
    if (!b) return res.redirect(303, '/reserva/resultado?error=notfound');
    if (b.status === 'pending') finalize(b.id, { status: 'cancelled', webpay_status: tbkToken ? 'ABORTED' : 'TIMEOUT' });
    audit('webpay', 'payment.aborted', { code: b.code, tbkToken: !!tbkToken }, req.ip);
    return res.redirect(303, resultUrl(b));
  }

  if (!TOKEN_RE.test(tokenWs)) return res.redirect(303, '/reserva/resultado?error=notfound');
  const b = db.prepare('SELECT * FROM bookings WHERE webpay_token = ?').get(tokenWs);
  if (!b) return res.redirect(303, '/reserva/resultado?error=notfound');
  if (b.status === 'paid' || b.status === 'refunded' || inFlight.has(tokenWs)) return res.redirect(303, resultUrl(b));
  inFlight.add(tokenWs);
  try {
    let resp;
    try {
      resp = await webpay.commit(tokenWs);
    } catch (e) {
      console.error('[webpay] commit falló:', e.message);
      finalize(b.id, { status: 'failed', webpay_status: 'COMMIT_ERROR' });
      return res.redirect(303, resultUrl(b));
    }
    const raw = JSON.stringify(resp).slice(0, 4000);
    const approved = resp && resp.response_code === 0 && resp.status === 'AUTHORIZED'
      && Number(resp.amount) === b.total && resp.buy_order === b.code;
    if (!approved) {
      finalize(b.id, { status: 'failed', webpay_status: String(resp?.status || 'REJECTED'), webpay_raw: raw });
      audit('webpay', 'payment.rejected', { code: b.code, response_code: resp?.response_code }, req.ip);
      return res.redirect(303, resultUrl(b));
    }
    const result = await confirmPaid(b, {
      webpay_status: resp.status, webpay_auth_code: String(resp.authorization_code || ''),
      webpay_card: String(resp.card_detail?.card_number || '').slice(-4), webpay_payment_type: String(resp.payment_type_code || ''),
      webpay_installments: Number(resp.installments_number || 0), webpay_raw: raw,
    }, () => webpay.refund(tokenWs, b.total), req.ip, req.siteUrl);
    return res.redirect(303, resultUrl(b, result === 'paid' ? '' : '&conflict=1'));
  } finally {
    inFlight.delete(tokenWs);
  }
}
router.get('/webpay/return', webpayReturn);
router.post('/webpay/return', express.urlencoded({ extended: false, limit: '10kb' }), webpayReturn);

// =================== MERCADO PAGO ===================
/** Verifica un pago consultándolo a la API de Mercado Pago y confirma la reserva. */
async function processMpPayment(paymentId, ip, siteUrl) {
  if (!/^\d{5,25}$/.test(String(paymentId))) return null;
  const pay = await mercadopago.getPayment(paymentId);
  const code = String(pay.external_reference || '');
  if (!CODE_RE.test(code)) return null;
  const b = db.prepare("SELECT * FROM bookings WHERE code = ? AND payment_method = 'mercadopago'").get(code);
  if (!b) return null;
  const raw = JSON.stringify({ id: pay.id, status: pay.status, status_detail: pay.status_detail, amount: pay.transaction_amount, currency: pay.currency_id, method: pay.payment_method_id }).slice(0, 4000);
  const approved = pay.status === 'approved' && Number(pay.transaction_amount) === b.total && pay.currency_id === 'CLP';
  if (approved) {
    const result = await confirmPaid(b, {
      mp_payment_id: String(pay.id), webpay_status: 'MP_APPROVED', webpay_auth_code: String(pay.authorization_code || pay.id),
      webpay_card: String(pay.card?.last_four_digits || ''), webpay_payment_type: String(pay.payment_type_id || ''),
      webpay_installments: Number(pay.installments || 0), webpay_raw: raw,
    }, () => mercadopago.refund(pay.id, b.total), ip, siteUrl);
    return { b, result };
  }
  if (['rejected', 'cancelled'].includes(pay.status) && b.status === 'pending') {
    finalize(b.id, { status: 'failed', mp_payment_id: String(pay.id), webpay_status: `MP_${String(pay.status).toUpperCase()}`, webpay_raw: raw });
    audit('mercadopago', 'payment.rejected', { code: b.code, status: pay.status }, ip);
  }
  return { b, result: pay.status };
}

router.get('/mp/return', async (req, res) => {
  const ref = String(req.query.external_reference || '');
  const paymentId = String(req.query.payment_id || req.query.collection_id || '');
  try {
    if (paymentId && paymentId !== 'null') {
      const r = await processMpPayment(paymentId, req.ip, req.siteUrl);
      if (r) return res.redirect(303, resultUrl(r.b, ['refunded', 'needs_refund'].includes(r.result) ? '&conflict=1' : ''));
    }
  } catch (e) {
    console.error('[mp] error verificando pago:', e.message);
  }
  // Sin pago (el usuario volvió sin pagar): liberar fechas.
  const b = CODE_RE.test(ref) ? db.prepare("SELECT * FROM bookings WHERE code = ? AND payment_method = 'mercadopago'").get(ref) : null;
  if (!b) return res.redirect(303, '/reserva/resultado?error=notfound');
  if (b.status === 'pending') finalize(b.id, { status: 'cancelled', webpay_status: 'MP_NO_PAYMENT' });
  return res.redirect(303, resultUrl(b));
});

// Notificaciones (webhook) de Mercado Pago: se re-consulta el pago, así que no se confía en el cuerpo.
router.post('/mp/webhook', express.json({ limit: '20kb' }), async (req, res) => {
  res.sendStatus(200);
  const type = req.body?.type || req.query.type || req.query.topic;
  const id = req.body?.data?.id || req.query['data.id'] || req.query.id;
  if (type !== 'payment' || !id) return;
  try { await processMpPayment(id, req.ip, req.siteUrl); } catch (e) { console.error('[mp] webhook:', e.message); }
});

module.exports = router;
module.exports.sendConfirmation = sendConfirmation;
