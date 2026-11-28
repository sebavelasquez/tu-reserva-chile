'use strict';
// Códigos de verificación en dos pasos (TOTP, RFC 6238) compatibles con Google Authenticator,
// Microsoft Authenticator, 1Password, etc. Sin dependencias externas.
const crypto = require('node:crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf) {
  let bits = 0; let value = 0; let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

function base32Decode(str) {
  const clean = String(str).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0; let value = 0; const out = [];
  for (const ch of clean) {
    value = (value << 5) | ALPHABET.indexOf(ch); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

const newSecret = () => base32Encode(crypto.randomBytes(20));

function codeAt(secretB32, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', base32Decode(secretB32)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1e6).padStart(6, '0');
}

/**
 * Verifica un código (tolerancia ±1 intervalo de 30 s). Devuelve el contador usado o null.
 * `lastCounter` evita reutilizar el mismo código (ataques de repetición).
 */
function verify(secretB32, code, lastCounter = -1, now = Date.now()) {
  if (!/^\d{6}$/.test(String(code || ''))) return null;
  const c = Math.floor(now / 30000);
  for (const d of [0, -1, 1]) {
    const k = c + d;
    if (k <= lastCounter) continue;
    const a = Buffer.from(codeAt(secretB32, k));
    const b = Buffer.from(String(code));
    if (crypto.timingSafeEqual(a, b)) return k;
  }
  return null;
}

const otpauthUrl = (secretB32, account, issuer) =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&period=30&digits=6`;

module.exports = { newSecret, verify, codeAt, otpauthUrl, base32Encode, base32Decode };
