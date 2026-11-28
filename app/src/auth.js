'use strict';
const crypto = require('node:crypto');
const bcrypt = require('bcryptjs');
const { db, audit } = require('./db');
const config = require('./config');

const COOKIE = config.isProd ? '__Host-cc_admin' : 'cc_admin';
const SESSION_HOURS = 8;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Hash ficticio para igualar tiempos cuando el email no existe (evita enumeración).
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString('hex'), 12);

async function verifyLogin(email, password) {
  const admin = db.prepare('SELECT * FROM admins WHERE email = ?').get(String(email).toLowerCase().trim());
  const ok = await bcrypt.compare(String(password), admin ? admin.password_hash : DUMMY_HASH);
  return ok && admin ? admin : null;
}

function createSession(res, adminId, ip) {
  const token = crypto.randomBytes(32).toString('base64url');
  const csrf = crypto.randomBytes(24).toString('base64url');
  const expires = new Date(Date.now() + SESSION_HOURS * 3600 * 1000);
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
  db.prepare('INSERT INTO sessions (id_hash, admin_id, csrf, expires_at, ip) VALUES (?, ?, ?, ?, ?)')
    .run(sha256(token), adminId, csrf, expires.toISOString(), ip || null);
  res.cookie(COOKIE, token, {
    httpOnly: true, secure: config.isProd, sameSite: 'strict', path: '/', expires,
  });
  return csrf;
}

function destroySession(req, res) {
  const token = req.cookies?.[COOKIE];
  if (token) db.prepare('DELETE FROM sessions WHERE id_hash = ?').run(sha256(token));
  res.clearCookie(COOKIE, { path: '/', httpOnly: true, secure: config.isProd, sameSite: 'strict' });
}

function loadSession(req) {
  const token = req.cookies?.[COOKIE];
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const s = db.prepare(`SELECT s.*, a.email FROM sessions s JOIN admins a ON a.id = s.admin_id
                        WHERE s.id_hash = ? AND s.expires_at > ?`).get(sha256(token), new Date().toISOString());
  return s || null;
}

/** Middleware: exige sesión de admin; en métodos que modifican exige además token CSRF. */
function requireAdmin(req, res, next) {
  const s = loadSession(req);
  if (!s) return res.status(401).json({ error: 'No autorizado' });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const sent = req.get('x-csrf-token') || '';
    const a = Buffer.from(sent);
    const b = Buffer.from(s.csrf);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ error: 'Token CSRF inválido. Recarga la página.' });
    }
  }
  req.admin = { id: s.admin_id, email: s.email, csrf: s.csrf };
  next();
}

function validatePasswordStrength(pw) {
  if (typeof pw !== 'string' || pw.length < 12) return 'La contraseña debe tener al menos 12 caracteres.';
  if (pw.length > 200) return 'Contraseña demasiado larga.';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(pw)).length;
  if (classes < 3) return 'Usa al menos 3 de: minúsculas, mayúsculas, números y símbolos.';
  return null;
}

async function createAdmin(email, password) {
  const err = validatePasswordStrength(password);
  if (err) throw new Error(err);
  const hash = await bcrypt.hash(password, 12);
  db.prepare('INSERT INTO admins (email, password_hash) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash')
    .run(email.toLowerCase().trim(), hash);
  audit('system', 'admin.upsert', { email });
}

async function changePassword(adminId, current, next) {
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(adminId);
  if (!admin || !(await bcrypt.compare(String(current), admin.password_hash))) return 'La contraseña actual no es correcta.';
  const err = validatePasswordStrength(next);
  if (err) return err;
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(await bcrypt.hash(next, 12), adminId);
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(adminId); // cierra otras sesiones
  return null;
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i;

/** Cambia el email de acceso (pide la contraseña actual). Devuelve un mensaje de error o null. */
async function changeEmail(adminId, current, nextEmail) {
  const admin = db.prepare('SELECT * FROM admins WHERE id = ?').get(adminId);
  if (!admin || !(await bcrypt.compare(String(current), admin.password_hash))) return 'La contraseña actual no es correcta.';
  const email = String(nextEmail || '').toLowerCase().trim();
  if (email.length > 150 || !EMAIL_RE.test(email)) return 'Escribe un email válido.';
  if (email === admin.email) return 'Ese ya es tu email de acceso.';
  if (db.prepare('SELECT 1 FROM admins WHERE email = ? AND id <> ?').get(email, adminId)) return 'Ese email ya lo usa otro usuario del panel.';
  db.prepare('UPDATE admins SET email = ? WHERE id = ?').run(email, adminId);
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(adminId); // vuelve a ingresar con el nuevo email
  return null;
}

module.exports = { verifyLogin, createSession, destroySession, loadSession, requireAdmin, createAdmin, changePassword, changeEmail, validatePasswordStrength };
