'use strict';
// Configuración de pagos DEL CLIENTE ACTUAL. El dinero siempre va a la cuenta del cliente:
// nunca se usan credenciales de la plataforma. Los modos de prueba (credenciales públicas de
// Transbank / tokens TEST- de Mercado Pago) sólo se permiten fuera de producción o si
// ALLOW_TEST_PAYMENTS=true (sitio de demostración), y en ese caso el sitio muestra un aviso.
const config = require('./config');
const { getSecret } = require('./secrets');
const { getSettings } = require('./booking-core');

const allowTest = () => !config.isProd || config.allowTestPayments;

function webpayConfig() {
  const s = getSettings();
  const env = s.webpay_env === 'production' ? 'production' : 'integration';
  if (env === 'production') {
    const commerceCode = getSecret('webpay_commerce_code');
    const apiKey = getSecret('webpay_api_key');
    return { env, commerceCode, apiKey, ready: !!(commerceCode && apiKey), test: false };
  }
  return { env, commerceCode: '', apiKey: '', ready: allowTest(), test: true };
}

function mpConfig() {
  const token = getSecret('mp_access_token');
  const test = token.startsWith('TEST-');
  return { token, test, ready: !!token && (!test || allowTest()) };
}

/** ¿Hay algún método activo en modo prueba? (para mostrar el aviso en el sitio) */
function testModeActive(settings = getSettings()) {
  const wp = settings.pay_webpay === '1' && webpayConfig();
  const mp = settings.pay_mercadopago === '1' && mpConfig();
  return !!((wp && wp.ready && wp.test) || (mp && mp.ready && mp.test));
}

module.exports = { webpayConfig, mpConfig, testModeActive, allowTest };
