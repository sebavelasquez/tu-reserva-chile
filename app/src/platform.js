'use strict';
// Registro de la plataforma "Tu Reserva Chile": clientes (tenants) y sus dominios.
const path = require('node:path');
const fs = require('node:fs');
const config = require('./config');
const { openDatabase, tenantDbFile, SLUG_RE } = require('./db');

const pdb = openDatabase(path.join(config.dataDir, 'platform.db'));
pdb.exec(`
CREATE TABLE IF NOT EXISTS tenants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',   -- active | suspended
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS domains (
  domain TEXT PRIMARY KEY,                 -- en minúsculas, sin puerto
  tenant_id INTEGER NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  is_primary INTEGER NOT NULL DEFAULT 0
);
`);

const DOMAIN_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const APP_ROOT = path.join(__dirname, '..');

function toTenant(row) {
  if (!row) return null;
  return Object.freeze({
    id: row.id, slug: row.slug, name: row.name, status: row.status,
    siteDir: path.join(APP_ROOT, 'tenants', row.slug), // diseño a medida (en el repositorio)
  });
}

const byId = new Map(); // caché simple; se invalida al modificar
function invalidate() { byId.clear(); }

function getTenantBySlug(slug) {
  return toTenant(pdb.prepare('SELECT * FROM tenants WHERE slug = ?').get(String(slug)));
}

function listTenants() {
  return pdb.prepare('SELECT * FROM tenants ORDER BY id').all().map(toTenant);
}

function domainsOf(slug) {
  return pdb.prepare('SELECT d.domain, d.is_primary FROM domains d JOIN tenants t ON t.id = d.tenant_id WHERE t.slug = ? ORDER BY d.is_primary DESC, d.domain')
    .all(slug).map((r) => ({ domain: r.domain, primary: !!r.is_primary }));
}

/** Normaliza el header Host: minúsculas, sin puerto ni punto final. null si es inválido. */
function normalizeHost(host) {
  const h = String(host || '').toLowerCase().trim().replace(/:\d{1,5}$/, '').replace(/\.$/, '');
  return DOMAIN_RE.test(h) ? h : null;
}

/**
 * ¿A quién pertenece este dominio?
 *  - { type: 'tenant', tenant }   dominio registrado, <slug>.PLATFORM_DOMAIN o <slug>.localhost (dev)
 *  - { type: 'platform' }         el dominio de la plataforma (tureservachile.cl / www.)
 *  - null                         desconocido
 */
function resolveHost(rawHost) {
  if (config.tenantMode === 'single') {
    const t = getTenantBySlug(config.defaultTenant);
    return t ? { type: 'tenant', tenant: t } : null;
  }
  const host = normalizeHost(rawHost);
  if (!host) return null;
  const row = pdb.prepare('SELECT t.* FROM domains d JOIN tenants t ON t.id = d.tenant_id WHERE d.domain = ?').get(host);
  if (row) return { type: 'tenant', tenant: toTenant(row) };
  const pd = config.platformDomain;
  if (host === pd || host === `www.${pd}` || (!config.isProd && host === 'plataforma.localhost')) return { type: 'platform' };
  const suffixes = [pd, ...(config.isProd ? [] : ['localhost'])];
  for (const suf of suffixes) {
    if (host.endsWith(`.${suf}`)) {
      const slug = host.slice(0, -(suf.length + 1));
      if (SLUG_RE.test(slug)) {
        const t = getTenantBySlug(slug);
        if (t) return { type: 'tenant', tenant: t };
      }
    }
  }
  return null;
}

function createTenant(slug, name) {
  if (!SLUG_RE.test(slug)) throw new Error('Identificador inválido: usa minúsculas, números y guiones (máx. 40).');
  if (['www', 'admin', 'api', 'app', 'panel', 'mail', 'static', 'plataforma', 'superadmin'].includes(slug)) throw new Error('Identificador reservado.');
  pdb.prepare('INSERT INTO tenants (slug, name) VALUES (?, ?)').run(slug, String(name).slice(0, 120));
  invalidate();
  return getTenantBySlug(slug);
}

function addDomain(slug, domain, primary = false) {
  const t = getTenantBySlug(slug);
  if (!t) throw new Error(`No existe el cliente ${slug}`);
  const d = normalizeHost(domain);
  if (!d) throw new Error(`Dominio inválido: ${domain}`);
  if (primary) pdb.prepare('UPDATE domains SET is_primary = 0 WHERE tenant_id = ?').run(t.id);
  pdb.prepare('INSERT INTO domains (domain, tenant_id, is_primary) VALUES (?, ?, ?) ON CONFLICT(domain) DO UPDATE SET tenant_id = excluded.tenant_id, is_primary = excluded.is_primary')
    .run(d, t.id, primary ? 1 : 0);
}

function removeDomain(domain) {
  pdb.prepare('DELETE FROM domains WHERE domain = ?').run(normalizeHost(domain));
}

function setStatus(slug, status) {
  if (!['active', 'suspended'].includes(status)) throw new Error('Estado inválido');
  pdb.prepare('UPDATE tenants SET status = ? WHERE slug = ?').run(status, slug);
}

/** Primer arranque: registra Cabañas Conguillío y migra la base antigua (data/conguillio.db). */
function bootstrap() {
  // Modo single (un Web App de Hostinger por cliente): registra al cliente por defecto si tiene carpeta
  // de diseño (tenants/<slug>/) y aún no existe. El nombre sale de su seed.js ("name").
  if (config.tenantMode === 'single' && config.defaultTenant !== 'conguillio' && !getTenantBySlug(config.defaultTenant)) {
    const dir = path.join(APP_ROOT, 'tenants', config.defaultTenant);
    if (SLUG_RE.test(config.defaultTenant) && fs.existsSync(dir)) {
      let name = config.defaultTenant;
      try { name = require(path.join(dir, 'seed.js')).name || name; } catch { /* sin seed */ }
      createTenant(config.defaultTenant, name);
      console.log(`[plataforma] cliente ${config.defaultTenant} registrado (modo single)`);
    }
    return;
  }
  if (pdb.prepare('SELECT COUNT(*) AS n FROM tenants').get().n > 0) return;
  createTenant('conguillio', 'Cabañas Conguillío');
  for (const d of ['cabanasconguillio.com', 'www.cabanasconguillio.com']) addDomain('conguillio', d, d === 'www.cabanasconguillio.com');
  if (!config.isProd) { addDomain('conguillio', 'localhost'); addDomain('conguillio', '127.0.0.1'); }
  const legacy = path.join(config.dataDir, 'conguillio.db');
  const target = tenantDbFile('conguillio');
  if (fs.existsSync(legacy) && !fs.existsSync(target)) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(legacy + ext)) fs.renameSync(legacy + ext, target + ext);
    console.log('[plataforma] base antigua migrada a', target);
  }
}

/** Archiva un cliente: lo quita de la plataforma y mueve su base a DATA_DIR/tenants/_archivados. */
function archiveTenant(slug) {
  const t = getTenantBySlug(slug);
  if (!t) throw new Error('No existe el cliente');
  require('./db').closeTenant(slug);
  const file = tenantDbFile(slug);
  const dest = path.join(config.dataDir, 'tenants', '_archivados');
  fs.mkdirSync(dest, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(file + ext)) fs.renameSync(file + ext, path.join(dest, `${slug}-${stamp}.db${ext}`));
  pdb.prepare('DELETE FROM tenants WHERE id = ?').run(t.id); // los dominios se borran en cascada
  return path.basename(dest);
}

module.exports = { pdb, archiveTenant, resolveHost, normalizeHost, getTenantBySlug, listTenants, domainsOf, createTenant, addDomain, removeDomain, setStatus, bootstrap };
