'use strict';
const path = require('node:path');
const os = require('node:os');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const env = process.env;
const isProd = env.NODE_ENV === 'production';

const config = {
  isProd,
  port: Number(env.PORT || 3000),
  baseUrl: (env.BASE_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  // Datos persistentes (bases de cada cliente + plataforma). En producción: fuera de la carpeta que se redespliega.
  // Producción sin DATA_DIR: ~/tureserva-data (fuera de la carpeta que Hostinger reemplaza en cada despliegue).
  dataDir: path.resolve(env.DATA_DIR || (isProd ? path.join(os.homedir(), 'tureserva-data') : path.join(__dirname, '..', 'data'))),
  // 'multi': el cliente se detecta por dominio. 'single': siempre DEFAULT_TENANT (instalación propia de un cliente).
  tenantMode: env.TENANT_MODE === 'single' ? 'single' : 'multi',
  defaultTenant: env.DEFAULT_TENANT || 'conguillio',
  platformName: env.PLATFORM_NAME || 'Tu Reserva Chile',
  platformDomain: (env.PLATFORM_DOMAIN || 'tureservachile.cl').toLowerCase(),
  trustProxy: env.TRUST_PROXY || (isProd ? 1 : false),
  timezone: 'America/Santiago',

  // Las credenciales de pago son de CADA cliente (panel → Pagos, cifradas con SECRETS_KEY).
  // Sitio de demostración en producción: permitir pagos de prueba (se muestra un aviso).
  allowTestPayments: env.ALLOW_TEST_PAYMENTS === 'true',

  mail: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    secure: env.SMTP_SECURE === 'true',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Tu Reserva Chile <reservas@tureservachile.cl>',
    // Si se define, TODOS los avisos al dueño van aquí (útil en desarrollo). Si no, al email de Ajustes de cada cliente.
    ownerOverride: env.OWNER_EMAIL || '',
  },

  bootstrapAdmin: {
    email: env.ADMIN_EMAIL || '',
    password: env.ADMIN_PASSWORD || '',
  },
};

if (isProd) {
  if (config.tenantMode === 'single' && !config.baseUrl.startsWith('https://')) {
    throw new Error('En producción (modo single) BASE_URL debe usar https://');
  }
  if (!env.SECRETS_KEY) throw new Error('En producción falta SECRETS_KEY (32 bytes en base64) para cifrar credenciales de pago.');
}

module.exports = config;
