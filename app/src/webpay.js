'use strict';
// Webpay Plus con las credenciales del cliente actual (ver payment-config.js).
const { WebpayPlus, Options, Environment, IntegrationCommerceCodes, IntegrationApiKeys } = require('transbank-sdk');
const { webpayConfig } = require('./payment-config');

function tx() {
  const c = webpayConfig();
  if (!c.ready) throw new Error('Webpay no está configurado para este sitio.');
  if (c.env === 'production') {
    return new WebpayPlus.Transaction(new Options(c.commerceCode, c.apiKey, Environment.Production));
  }
  // Credenciales públicas de integración publicadas por Transbank (sólo pruebas).
  return new WebpayPlus.Transaction(new Options(IntegrationCommerceCodes.WEBPAY_PLUS, IntegrationApiKeys.WEBPAY, Environment.Integration));
}

/** Dominios a los que el navegador puede enviar el formulario de pago (CSP form-action). */
const FORM_ACTION_HOSTS = ['https://webpay3g.transbank.cl', 'https://webpay3gint.transbank.cl'];

const create = (buyOrder, sessionId, amount, returnUrl) => tx().create(buyOrder, sessionId, amount, returnUrl); // { token, url }
const commit = (token) => tx().commit(token);
const status = (token) => tx().status(token);
const refund = (token, amount) => tx().refund(token, amount);
const environment = () => webpayConfig().env;
const enabled = () => webpayConfig().ready;

module.exports = { create, commit, status, refund, FORM_ACTION_HOSTS, environment, enabled };
