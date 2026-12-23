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
  const s = db.prepare(`SELECT s.*, a.email, a.role, a.protected FROM sessions s JOIN admins a ON a.id = s.admin_id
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
  req.admin = { id: s.admin_id, email: s.email, role: s.role, protected: Boolean(s.protected), csrf: s.csrf };
  next();
}

/** Middleware (después de requireAdmin): sólo el Dueño. El rol se lee en cada petición: un cambio rige al instante. */
function requireOwner(req, res, next) {
  if (req.admin.role !== 'owner') return res.status(403).json({ error: 'Sólo un usuario Dueño puede hacer esto.' });
  next();
}

/** Usuarios: el Dueño administra; la cuenta de soporte protegida sólo mira y crea contraseñas nuevas. */
function requireUsersAccess(req, res, next) {
  const helper = req.admin.protected && (req.method === 'GET' || /^\/\d+\/reset\/?$/.test(req.path));
  if (req.admin.role !== 'owner' && !helper) return res.status(403).json({ error: 'Sólo un usuario Dueño puede hacer esto.' });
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
  if (admin.protected) return 'El email de la cuenta de soporte protegida se cambia en el servidor (SUPPORT_EMAIL).';
  const email = String(nextEmail || '').toLowerCase().trim();
  if (email.length > 150 || !EMAIL_RE.test(email)) return 'Escribe un email válido.';
  if (email === admin.email) return 'Ese ya es tu email de acceso.';
  if (db.prepare('SELECT 1 FROM admins WHERE email = ? AND id <> ?').get(email, adminId)) return 'Ese email ya lo usa otro usuario del panel.';
  db.prepare('UPDATE admins SET email = ? WHERE id = ?').run(email, adminId);
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(adminId); // vuelve a ingresar con el nuevo email
  return null;
}

// ---------- Usuarios del panel ----------
const ROLES = ['owner', 'support'];
const tempPassword = () => `${crypto.randomBytes(9).toString('base64url')}-Tr9`;
const checkPassword = async (adminId, pw) => {
  const a = db.prepare('SELECT password_hash FROM admins WHERE id = ?').get(adminId);
  return Boolean(a) && bcrypt.compare(String(pw), a.password_hash);
};
const listUsers = () => db.prepare('SELECT id, email, role, protected, created_at FROM admins ORDER BY id').all();
const getUser = (id) => db.prepare('SELECT id, email, role, protected FROM admins WHERE id = ?').get(id);

/** Crea un usuario con contraseña temporal (se devuelve UNA vez, no queda guardada en claro). */
async function createUser(rawEmail, role) {
  const email = String(rawEmail).toLowerCase().trim();
  if (email.length > 150 || !EMAIL_RE.test(email)) return { error: 'Escribe un email válido.' };
  const temp = tempPassword();
  const hash = await bcrypt.hash(temp, 12);
  const r = db.prepare('INSERT INTO admins (email, password_hash, role) VALUES (?, ?, ?) ON CONFLICT(email) DO NOTHING').run(email, hash, role);
  if (!r.changes) return { error: 'Ese email ya lo usa otro usuario del panel.' };
  return { email, tempPassword: temp };
}

/** Nueva contraseña temporal y cierre de las sesiones de ese usuario. */
async function resetUserPassword(id) {
  const temp = tempPassword();
  const hash = await bcrypt.hash(temp, 12);
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(hash, id);
  db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(id);
  return temp;
}

const setUserRole = (id, role) => db.prepare('UPDATE admins SET role = ? WHERE id = ?').run(role, id);
const deleteUser = (id) => db.prepare('DELETE FROM admins WHERE id = ?').run(id); // sus sesiones se borran en cascada

/**
 * Cuenta de soporte protegida: visible en Usuarios, pero nadie la modifica desde el panel. Corre en cada arranque.
 * - SUPPORT_EMAIL la crea o la marca como protegida; sin SUPPORT_EMAIL se quita la protección (fin del servicio).
 * - SUPPORT_PASSWORD se aplica sólo cuando su valor cambia: cambiarla y reiniciar recupera el acceso,
 *   y un reinicio normal no pisa la contraseña que se haya puesto después en Ajustes.
 */
async function ensureSupportAccount(rawEmail, password) {
  const email = String(rawEmail || '').toLowerCase().trim();
  if (email && (email.length > 150 || !EMAIL_RE.test(email))) throw new Error('SUPPORT_EMAIL no es un email válido');
  const released = db.prepare('UPDATE admins SET protected = 0, env_hash = NULL WHERE protected = 1 AND email <> ?').run(email).changes;
  if (released) audit('system', 'support.released', null);
  if (!email) return null;
  let acc = db.prepare('SELECT * FROM admins WHERE email = ?').get(email);
  const pending = Boolean(password) && !(acc && acc.env_hash && await bcrypt.compare(password, acc.env_hash));
  if (pending || !acc) {
    const err = validatePasswordStrength(password);
    if (err) throw new Error(`SUPPORT_PASSWORD: ${err}`);
    const hash = await bcrypt.hash(password, 12);
    db.prepare(`INSERT INTO admins (email, password_hash, role, env_hash) VALUES (?, ?, 'support', ?)
                ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, env_hash = excluded.env_hash`).run(email, hash, hash);
    acc = db.prepare('SELECT * FROM admins WHERE email = ?').get(email);
    db.prepare('DELETE FROM sessions WHERE admin_id = ?').run(acc.id); // cierra sesiones con la clave anterior
    audit('system', 'support.password', { email });
  }
  // Es de tipo Soporte, salvo que sea la única cuenta con acceso total (no dejar el sitio sin Dueño).
  const otherOwner = db.prepare("SELECT 1 FROM admins WHERE role = 'owner' AND id <> ?").get(acc.id);
  db.prepare('UPDATE admins SET protected = 1, role = ? WHERE id = ?').run(otherOwner ? 'support' : acc.role, acc.id);
  return email;
}

module.exports = { ensureSupportAccount, requireUsersAccess, requireOwner, ROLES, checkPassword, listUsers, getUser, createUser, resetUserPassword, setUserRole, deleteUser, verifyLogin, createSession, destroySession, loadSession, requireAdmin, createAdmin, changePassword, changeEmail, validatePasswordStrength };
