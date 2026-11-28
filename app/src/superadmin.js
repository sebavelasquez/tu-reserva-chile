'use strict';
// Panel de superadmin de la plataforma (Tu Reserva Chile): sólo en el dominio de la plataforma.
// Login con contraseña + código de verificación (2FA TOTP, obligatorio). Sesión en cookie propia.
const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const bcrypt = require('bcryptjs');
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const config = require('./config');
const platform = require('./platform');
const { runWithTenant } = require('./tenancy');
const { tenantDb, db } = require('./db');
const { seed } = require('./seed');
const QRCode = require('qrcode');
const totp = require('./totp');
const { sealPlatform, openPlatform } = require('./secrets');
const { validatePasswordStrength } = require('./auth');

const { pdb } = platform;
pdb.exec(`
CREATE TABLE IF NOT EXISTS superadmins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  totp_secret TEXT,            -- cifrado (sealPlatform); NULL = falta activar 2FA
  totp_last INTEGER NOT NULL DEFAULT -1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS super_sessions (
  id_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES superadmins(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  stage TEXT NOT NULL,         -- 'enroll' (falta 2FA) | 'full'
  pending_secret TEXT,         -- secreto 2FA en activación (cifrado)
  expires_at TEXT NOT NULL,
  ip TEXT
);
CREATE TABLE IF NOT EXISTS platform_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT, ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

const COOKIE = config.isProd ? '__Host-trc_super' : 'trc_super';
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DUMMY = bcrypt.hashSync(crypto.randomBytes(12).toString('hex'), 12);
const paudit = (actor, action, detail, ip) => pdb.prepare('INSERT INTO platform_audit (actor, action, detail, ip) VALUES (?,?,?,?)')
  .run(String(actor), action, detail ? JSON.stringify(detail).slice(0, 2000) : null, ip || null);

async function createSuperadmin(email, password) {
  const err = validatePasswordStrength(password);
  if (err) throw new Error(err);
  const hash = await bcrypt.hash(password, 12);
  pdb.prepare('INSERT INTO superadmins (email, password_hash) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, totp_secret = NULL, totp_last = -1')
    .run(email.toLowerCase().trim(), hash);
  paudit('cli', 'superadmin.upsert', { email });
}

function newSession(res, adminId, stage, ip) {
  const token = crypto.randomBytes(32).toString('base64url');
  const csrf = crypto.randomBytes(24).toString('base64url');
  const hours = stage === 'full' ? 8 : 0.25;
  const expires = new Date(Date.now() + hours * 3600e3);
  pdb.prepare('DELETE FROM super_sessions WHERE expires_at < ?').run(new Date().toISOString());
  pdb.prepare('INSERT INTO super_sessions (id_hash, admin_id, csrf, stage, expires_at, ip) VALUES (?,?,?,?,?,?)')
    .run(sha256(token), adminId, csrf, stage, expires.toISOString(), ip || null);
  res.cookie(COOKIE, token, { httpOnly: true, secure: config.isProd, sameSite: 'strict', path: '/', expires });
  return csrf;
}

function loadSession(req) {
  const token = req.cookies?.[COOKIE];
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  return pdb.prepare(`SELECT s.*, a.email, a.totp_secret, a.totp_last FROM super_sessions s JOIN superadmins a ON a.id = s.admin_id
    WHERE s.id_hash = ? AND s.expires_at > ?`).get(sha256(token), new Date().toISOString()) || null;
}

function checkCsrf(req, s) {
  const a = Buffer.from(req.get('x-csrf-token') || '');
  const b = Buffer.from(s.csrf);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Exige sesión (stage: 'full' por defecto) y CSRF en métodos que modifican. */
const requireSuper = (stage = 'full') => (req, res, next) => {
  const s = loadSession(req);
  if (!s || s.stage !== stage) return res.status(401).json({ error: 'No autorizado' });
  if (!['GET', 'HEAD'].includes(req.method) && !checkCsrf(req, s)) return res.status(403).json({ error: 'Token CSRF inválido. Recarga la página.' });
  req.super = s;
  next();
};

function tenantStats(t) {
  try {
    return runWithTenant(t, () => {
      seed();
      const one = (sql, ...a) => db.prepare(sql).get(...a);
      return {
        cabins: one('SELECT COUNT(*) AS n FROM cabins WHERE active = 1').n,
        admins: one('SELECT COUNT(*) AS n FROM admins').n,
        bookings30: one("SELECT COUNT(*) AS n FROM bookings WHERE status IN ('paid','manual') AND created_at >= datetime('now','-30 days')").n,
        revenue30: one("SELECT COALESCE(SUM(total),0) AS n FROM bookings WHERE status = 'paid' AND paid_at >= ?", new Date(Date.now() - 30 * 864e5).toISOString()).n,
        lastBooking: (one('SELECT MAX(created_at) AS d FROM bookings') || {}).d || null,
      };
    });
  } catch (e) { return { error: e.message }; }
}

const router = express.Router();
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
router.use((req, res, next) => {
  if (['GET', 'HEAD'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin && origin !== `${config.isProd ? 'https' : req.protocol}://${req.get('host')}`) return res.status(403).json({ error: 'Origen no permitido' });
  next();
});

const loginLimiter = rateLimit({ windowMs: 15 * 60e3, limit: 6, skipSuccessfulRequests: true, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Demasiados intentos. Espera 15 minutos.' } });

router.post('/login', loginLimiter, async (req, res) => {
  const p = z.object({ email: z.string().max(150), password: z.string().max(200), code: z.string().max(10).optional() }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Datos inválidos' });
  const a = pdb.prepare('SELECT * FROM superadmins WHERE email = ?').get(p.data.email.toLowerCase().trim());
  const ok = await bcrypt.compare(p.data.password, a ? a.password_hash : DUMMY);
  if (!ok || !a) { paudit('anon', 'super.login.failed', { email: p.data.email.slice(0, 100) }, req.ip); return res.status(401).json({ error: 'Credenciales incorrectas' }); }
  if (!a.totp_secret) {
    // Primera vez: debe activar la verificación en dos pasos antes de entrar.
    const csrf = newSession(res, a.id, 'enroll', req.ip);
    return res.json({ enroll: true, csrf });
  }
  const counter = totp.verify(openPlatform('totp', a.totp_secret), p.data.code, a.totp_last);
  if (counter === null) { paudit(a.email, 'super.login.bad_code', null, req.ip); return res.status(401).json({ error: p.data.code ? 'Código incorrecto o vencido. Si se repite, revisa que la hora del teléfono y del computador estén en automático.' : 'Ingresa el código de tu app de verificación', needCode: true }); }
  pdb.prepare('UPDATE superadmins SET totp_last = ? WHERE id = ?').run(counter, a.id);
  const csrf = newSession(res, a.id, 'full', req.ip);
  paudit(a.email, 'super.login.ok', null, req.ip);
  res.json({ email: a.email, csrf });
});

router.post('/2fa/start', requireSuper('enroll'), async (req, res) => {
  const secret = totp.newSecret();
  pdb.prepare('UPDATE super_sessions SET pending_secret = ? WHERE id_hash = ?').run(sealPlatform('totp', secret), req.super.id_hash);
  const otpauth = totp.otpauthUrl(secret, req.super.email, config.platformName);
  // QR generado en el servidor (PNG en data:) para escanearlo con la app de autenticación
  const qr = await QRCode.toDataURL(otpauth, { errorCorrectionLevel: 'M', margin: 1, width: 240 });
  res.json({ secret, otpauth, qr });
});

router.post('/2fa/confirm', requireSuper('enroll'), (req, res) => {
  const s = pdb.prepare('SELECT pending_secret FROM super_sessions WHERE id_hash = ?').get(req.super.id_hash);
  if (!s?.pending_secret) return res.status(400).json({ error: 'Primero genera el código QR/clave.' });
  const secret = openPlatform('totp', s.pending_secret);
  const counter = totp.verify(secret, String(req.body?.code || ''));
  if (counter === null) return res.status(400).json({ error: 'Código incorrecto. Revisa que la hora del teléfono y la del computador/servidor estén en automático (una diferencia de más de 30 segundos invalida el código).' });
  pdb.prepare('UPDATE superadmins SET totp_secret = ?, totp_last = ? WHERE id = ?').run(sealPlatform('totp', secret), counter, req.super.admin_id);
  pdb.prepare('DELETE FROM super_sessions WHERE admin_id = ?').run(req.super.admin_id);
  const csrf = newSession(res, req.super.admin_id, 'full', req.ip);
  paudit(req.super.email, 'super.2fa.enabled', null, req.ip);
  res.json({ email: req.super.email, csrf });
});

router.get('/me', requireSuper(), (req, res) => res.json({ email: req.super.email, csrf: req.super.csrf }));
router.post('/logout', (req, res) => {
  const token = req.cookies?.[COOKIE];
  if (token) pdb.prepare('DELETE FROM super_sessions WHERE id_hash = ?').run(sha256(String(token)));
  res.clearCookie(COOKIE, { path: '/', httpOnly: true, secure: config.isProd, sameSite: 'strict' });
  res.json({ ok: true });
});

// ---------- Clientes ----------
router.get('/tenants', requireSuper(), (req, res) => {
  res.json({
    platformDomain: config.platformDomain, tenantMode: config.tenantMode,
    // Base de los enlaces de prueba: en producción <cliente>.dominio-plataforma; en tu PC <cliente>.localhost:puerto
    testBase: config.isProd ? config.platformDomain : `localhost:${config.port}`,
    tenants: platform.listTenants().map((t) => ({ slug: t.slug, name: t.name, status: t.status, domains: platform.domainsOf(t.slug), custom: fs.existsSync(path.join(t.siteDir, 'views')), stats: tenantStats(t) })),
  });
});

router.post('/tenants', requireSuper(), (req, res) => {
  const p = z.object({ slug: z.string().trim().toLowerCase(), name: z.string().trim().min(2).max(120), domain: z.string().trim().toLowerCase().max(253).optional().or(z.literal('')) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Datos inválidos' });
  try {
    const t = platform.createTenant(p.data.slug, p.data.name);
    runWithTenant(t, seed);
    if (p.data.domain) platform.addDomain(t.slug, p.data.domain, true);
    paudit(req.super.email, 'tenant.create', p.data, req.ip);
    res.json({ ok: true, slug: t.slug });
  } catch (e) { res.status(400).json({ error: /UNIQUE/.test(e.message) ? 'Ese identificador o dominio ya existe.' : e.message }); }
});

router.post('/tenants/:slug/domains', requireSuper(), (req, res) => {
  const p = z.object({ domain: z.string().trim().toLowerCase().max(253), primary: z.boolean().default(false) }).safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: 'Dominio inválido' });
  const owner = platform.resolveHost(p.data.domain);
  if (owner && owner.type === 'tenant' && owner.tenant.slug !== req.params.slug) return res.status(409).json({ error: `Ese dominio ya pertenece a ${owner.tenant.name}.` });
  try { platform.addDomain(String(req.params.slug), p.data.domain, p.data.primary); } catch (e) { return res.status(400).json({ error: e.message }); }
  paudit(req.super.email, 'domain.add', { slug: req.params.slug, ...p.data }, req.ip);
  res.json({ ok: true });
});

router.delete('/domains/:domain', requireSuper(), (req, res) => {
  platform.removeDomain(String(req.params.domain));
  paudit(req.super.email, 'domain.remove', { domain: req.params.domain }, req.ip);
  res.json({ ok: true });
});

router.post('/tenants/:slug/status', requireSuper(), (req, res) => {
  const status = req.body?.status === 'suspended' ? 'suspended' : 'active';
  try { platform.setStatus(String(req.params.slug), status); } catch (e) { return res.status(400).json({ error: e.message }); }
  paudit(req.super.email, `tenant.${status}`, { slug: req.params.slug }, req.ip);
  res.json({ ok: true });
});

/** Crea (o reinicia la contraseña de) el admin del cliente. La contraseña temporal se muestra UNA vez. */
router.post('/tenants/:slug/admin', requireSuper(), async (req, res) => {
  const t = platform.getTenantBySlug(String(req.params.slug));
  if (!t) return res.status(404).json({ error: 'No existe' });
  const email = z.string().trim().toLowerCase().email().max(150).safeParse(req.body?.email);
  if (!email.success) return res.status(400).json({ error: 'Email inválido' });
  const temp = `${crypto.randomBytes(9).toString('base64url')}-Tr9`;
  await runWithTenant(t, async () => {
    seed();
    const hash = await bcrypt.hash(temp, 12);
    db.prepare('INSERT INTO admins (email, password_hash) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash').run(email.data, hash);
    db.prepare('DELETE FROM sessions WHERE admin_id = (SELECT id FROM admins WHERE email = ?)').run(email.data);
  });
  paudit(req.super.email, 'tenant.admin', { slug: t.slug, email: email.data }, req.ip);
  res.json({ ok: true, email: email.data, tempPassword: temp });
});

/** Descarga una copia de la base del cliente (respaldo / migración). */
router.get('/tenants/:slug/export', requireSuper(), (req, res) => {
  const t = platform.getTenantBySlug(String(req.params.slug));
  if (!t) return res.status(404).json({ error: 'No existe' });
  const tmp = path.join(os.tmpdir(), `trc-${t.slug}-${crypto.randomBytes(6).toString('hex')}.db`);
  tenantDb(t.slug).exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
  paudit(req.super.email, 'tenant.export', { slug: t.slug }, req.ip);
  res.download(tmp, `${t.slug}-${new Date().toISOString().slice(0, 10)}.db`, () => fs.rm(tmp, { force: true }, () => {}));
});

/** Archiva un cliente (no borra: mueve su base a _archivados). Exige confirmar escribiendo su identificador. */
router.post('/tenants/:slug/archive', requireSuper(), (req, res) => {
  const slug = String(req.params.slug);
  if (req.body?.confirm !== slug) return res.status(400).json({ error: 'Para archivar escribe exactamente el identificador del cliente.' });
  try { platform.archiveTenant(slug); } catch (e) { return res.status(400).json({ error: e.message }); }
  paudit(req.super.email, 'tenant.archive', { slug }, req.ip);
  res.json({ ok: true });
});

router.get('/audit', requireSuper(), (req, res) => res.json(pdb.prepare('SELECT * FROM platform_audit ORDER BY id DESC LIMIT 100').all()));

module.exports = { router, createSuperadmin };
