'use strict';
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const env = process.env;
const isProd = env.NODE_ENV === 'production';

const config = {
  isProd,
  port: Number(env.PORT || 3000),
  baseUrl: (env.BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  dbPath: env.DB_PATH || path.join(__dirname, '..', 'data', 'conguillio.db'),
  trustProxy: env.TRUST_PROXY || (isProd ? 1 : false),
  timezone: 'America/Santiago',

  webpay: {
    // 'integration' usa las credenciales públicas de prueba de Transbank.
    // 'production' requiere WEBPAY_COMMERCE_CODE y WEBPAY_API_KEY del dueño.
    environment: env.WEBPAY_ENV === 'production' ? 'production' : 'integration',
    commerceCode: env.WEBPAY_COMMERCE_CODE || '',
    apiKey: env.WEBPAY_API_KEY || '',
  },

  mercadopago: {
    // Access Token de Mercado Pago (TEST-... para pruebas, APP_USR-... en producción)
    accessToken: env.MP_ACCESS_TOKEN || '',
  },

  mail: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Cabañas Conguillío <reservas@cabanasconguillio.com>',
    ownerTo: env.OWNER_EMAIL || 'cabanasconguillio@gmail.com',
  },

  bootstrapAdmin: {
    email: env.ADMIN_EMAIL || '',
    password: env.ADMIN_PASSWORD || '',
  },
};

if (isProd) {
  if (!config.baseUrl.startsWith('https://')) {
    throw new Error('En producción BASE_URL debe usar https://');
  }
  if (config.webpay.environment === 'production' && (!config.webpay.commerceCode || !config.webpay.apiKey)) {
    throw new Error('WEBPAY_ENV=production requiere WEBPAY_COMMERCE_CODE y WEBPAY_API_KEY');
  }
}

module.exports = config;
