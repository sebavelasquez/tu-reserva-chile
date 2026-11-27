'use strict';
const { WebpayPlus, Options, Environment, IntegrationCommerceCodes, IntegrationApiKeys } = require('transbank-sdk');
const config = require('./config');

function tx() {
  if (config.webpay.environment === 'production') {
    return new WebpayPlus.Transaction(new Options(config.webpay.commerceCode, config.webpay.apiKey, Environment.Production));
  }
  // Credenciales públicas de integración publicadas por Transbank (sólo pruebas).
  return new WebpayPlus.Transaction(new Options(IntegrationCommerceCodes.WEBPAY_PLUS, IntegrationApiKeys.WEBPAY, Environment.Integration));
}

/** Dominios a los que el navegador puede enviar el formulario de pago (CSP form-action). */
const FORM_ACTION_HOSTS = ['https://webpay3g.transbank.cl', 'https://webpay3gint.transbank.cl'];

async function create(buyOrder, sessionId, amount, returnUrl) {
  return tx().create(buyOrder, sessionId, amount, returnUrl); // { token, url }
}

async function commit(token) {
  return tx().commit(token);
}

async function status(token) {
  return tx().status(token);
}

async function refund(token, amount) {
  return tx().refund(token, amount);
}

module.exports = { create, commit, status, refund, FORM_ACTION_HOSTS, environment: () => config.webpay.environment };
