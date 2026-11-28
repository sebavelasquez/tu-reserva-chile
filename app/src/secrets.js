'use strict';
// Secretos por cliente (credenciales de pago) cifrados con AES-256-GCM.
// - Clave maestra: SECRETS_KEY (32 bytes en base64 o hex). Obligatoria en producción.
//   En desarrollo, si falta, se genera una en DATA_DIR/.secrets.key (fuera del repositorio).
// - Cada valor se cifra con IV aleatorio y "datos asociados" = cliente + nombre, así un valor
//   copiado a otro cliente u otro campo no se puede descifrar.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./config');
const { db } = require('./db');
const { currentTenant } = require('./tenancy');

let KEY = null;
function masterKey() {
  if (KEY) return KEY;
  let raw = process.env.SECRETS_KEY || '';
  if (!raw) {
    if (config.isProd) throw new Error('Falta SECRETS_KEY (clave maestra para cifrar credenciales).');
    const file = path.join(config.dataDir, '.secrets.key');
    if (!fs.existsSync(file)) {
      fs.mkdirSync(config.dataDir, { recursive: true });
      fs.writeFileSync(file, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
      console.warn('[secretos] SECRETS_KEY no definida: se generó una clave de desarrollo en', file);
    }
    raw = fs.readFileSync(file, 'utf8').trim();
  }
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) throw new Error('SECRETS_KEY debe ser de 32 bytes (base64 o hex de 64 caracteres).');
  KEY = buf;
  return KEY;
}

const aad = (name) => Buffer.from(`${currentTenant().slug}:${name}`);

function encrypt(name, plain, aadBuf = aad(name)) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', masterKey(), iv);
  c.setAAD(aadBuf);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}

function decrypt(name, blob, aadBuf = aad(name)) {
  const [v, iv, tag, ct] = String(blob).split(':');
  if (v !== 'v1') throw new Error('Formato de secreto desconocido');
  const d = crypto.createDecipheriv('aes-256-gcm', masterKey(), Buffer.from(iv, 'base64'));
  d.setAAD(aadBuf);
  d.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
}

function getSecret(name) {
  const row = db.prepare('SELECT value FROM secrets WHERE key = ?').get(name);
  if (!row) return '';
  try { return decrypt(name, row.value); } catch (e) {
    console.error(`[secretos] no se pudo descifrar ${name} de ${currentTenant().slug}:`, e.message);
    return '';
  }
}

function setSecret(name, value) {
  if (!value) { db.prepare('DELETE FROM secrets WHERE key = ?').run(name); return; }
  db.prepare("INSERT INTO secrets (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .run(name, encrypt(name, value));
}

/** Para mostrar en el panel sin revelar el secreto: "••••1234". */
const mask = (v) => (v ? `••••${String(v).slice(-4)}` : '');

// Secretos de la PLATAFORMA (no de un cliente), p. ej. el 2FA de los superadmins.
const sealPlatform = (name, plain) => encrypt(name, plain, Buffer.from(`platform:${name}`));
const openPlatform = (name, blob) => decrypt(name, blob, Buffer.from(`platform:${name}`));

module.exports = { getSecret, setSecret, mask, sealPlatform, openPlatform, _encrypt: encrypt, _decrypt: decrypt };
