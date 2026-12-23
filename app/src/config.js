'use strict';
const path = require('node:path');
const os = require('node:os');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

const env = process.env;
const isProd = env.NODE_ENV === 'production';

/** Limpia BASE_URL (comillas, espacios, barra final). Devuelve '' si no es una URL http(s) válida. */
function cleanBaseUrl(raw) {
  const v = String(raw || '').trim().replace(/^["']|["']$/g, '').trim().replace(/\/+$/, '');
  if (!v) return '';
  try {
    const u = new URL(v);
    if (!['http:', 'https:'].includes(u.protocol) || /REEMPLAZAR/i.test(v)) throw new Error('inválida');
    if (isProd && u.protocol !== 'https:') throw new Error('debe ser https');
    return u.origin;
  } catch (e) {
    console.warn(`[config] BASE_URL ignorada (${e.message}): se usará el dominio de cada visita.`);
    return '';
  }
}

const config = {
  isProd,
  port: Number(env.PORT || 3000),
  // URL pública fija (opcional). Si falta o no es válida, se usa el dominio de cada visita.
  baseUrl: cleanBaseUrl(env.BASE_URL),
  // Datos persistentes (bases de cada cliente + plataforma). En producción: fuera de la carpeta que se redespliega.
  // Producción sin DATA_DIR: ~/tureserva-data (fuera de la carpeta que Hostinger reemplaza en cada despliegue).
  // Acepta "~/carpeta" (carpeta personal), útil en Hostinger donde la ruta absoluta lleva el nº de usuario.
  dataDir: path.resolve((env.DATA_DIR || '').replace(/^~(?=$|[\\/])/, os.homedir()) || (isProd ? path.join(os.homedir(), 'tureserva-data') : path.join(__dirname, '..', 'data'))),
  // 'multi': el cliente se detecta por dominio. 'single': siempre DEFAULT_TENANT (instalación propia de un cliente).
  tenantMode: env.TENANT_MODE === 'single' ? 'single' : 'multi',
  defaultTenant: env.DEFAULT_TENANT || 'conguillio',
  platformName: env.PLATFORM_NAME || 'Tu Reserva Chile',
  platformDomain: (env.PLATFORM_DOMAIN || 'tureservachile.cl').toLowerCase(),
  // Nº de proxies delante de la app (Hostinger: CDN + LiteSpeed). Número = saltos; texto = lista de IPs.
  trustProxy: /^\d+$/.test(env.TRUST_PROXY || '') ? Number(env.TRUST_PROXY) : (env.TRUST_PROXY || (isProd ? 1 : false)),
  timezone: 'America/Santiago',

  // Las credenciales de pago son de CADA cliente (panel → Pagos, cifradas con SECRETS_KEY).
  // Sitio de demostración en producción: permitir pagos de prueba (se muestra un aviso).
  allowTestPayments: env.ALLOW_TEST_PAYMENTS === 'true',

  mail: {
    host: (env.SMTP_HOST || '').trim(),
    port: Number(env.SMTP_PORT || 587),
    // 465 siempre es cifrado directo y 587 siempre STARTTLS: con el valor equivocado la conexión queda esperando sin error.
    secure: Number(env.SMTP_PORT) === 465 || (env.SMTP_SECURE === 'true' && Number(env.SMTP_PORT || 587) !== 587),
    user: (env.SMTP_USER || '').trim(),
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || 'Tu Reserva Chile <contacto@tureservachile.cl>',
    // Si se define, TODOS los avisos al dueño van aquí (útil en desarrollo). Si no, al email de Ajustes de cada cliente.
    ownerOverride: env.OWNER_EMAIL || '',
  },

  bootstrapAdmin: {
    email: env.ADMIN_EMAIL || '',
    password: env.ADMIN_PASSWORD || '',
  },
  // Cuenta de soporte protegida (ver ensureSupportAccount en auth.js). Sin email, no hay cuenta protegida.
  supportAccount: {
    email: env.SUPPORT_EMAIL || '',
    password: env.SUPPORT_PASSWORD || '',
  },
};

if (isProd) {
  if (!env.SECRETS_KEY) throw new Error('En producción falta SECRETS_KEY (32 bytes en base64) para cifrar credenciales de pago.');
}

module.exports = config;
