'use strict';
// Base de datos POR CLIENTE: un archivo SQLite por tenant (DATA_DIR/tenants/<slug>.db).
// `db` es un proxy que siempre apunta a la base del cliente de la petición actual.
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');
const { currentTenant } = require('./tenancy');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cabins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'cabana',          -- cabana | domo | ...
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL,
  size_m2 INTEGER,
  beds TEXT NOT NULL DEFAULT '',
  bedrooms INTEGER NOT NULL DEFAULT 1,
  amenities TEXT NOT NULL DEFAULT '[]',
  images TEXT NOT NULL DEFAULT '[]',
  base_price INTEGER NOT NULL,                  -- CLP por noche (dom-jue)
  weekend_price INTEGER NOT NULL,               -- CLP por noche (vie-sáb)
  included_guests INTEGER NOT NULL DEFAULT 2,
  extra_guest_price INTEGER NOT NULL DEFAULT 0,
  min_nights INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS extras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,
  compare_price INTEGER,
  pricing TEXT NOT NULL DEFAULT 'per_stay',      -- per_stay | per_night | nightly_qty
  max_qty INTEGER NOT NULL DEFAULT 1,
  min_nights INTEGER NOT NULL DEFAULT 1,
  valid_from TEXT,
  valid_to TEXT,
  is_promo INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS rates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cabin_id INTEGER REFERENCES cabins(id) ON DELETE CASCADE,
  name TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  price INTEGER NOT NULL,
  min_nights INTEGER
);
CREATE TABLE IF NOT EXISTS blocks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cabin_id INTEGER NOT NULL REFERENCES cabins(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  public_token TEXT NOT NULL UNIQUE,
  cabin_id INTEGER NOT NULL REFERENCES cabins(id),
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  nights INTEGER NOT NULL,
  guests INTEGER NOT NULL,
  guest_name TEXT NOT NULL,
  guest_email TEXT NOT NULL,
  guest_phone TEXT NOT NULL,
  guest_rut TEXT,
  guest_country TEXT,
  notes TEXT,
  lodging_total INTEGER NOT NULL,
  extras_total INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL,                          -- pending | paid | cancelled | expired | failed | refunded | manual
  source TEXT NOT NULL DEFAULT 'web',
  payment_method TEXT NOT NULL DEFAULT 'webpay', -- webpay | mercadopago | transfer | manual
  expires_at TEXT,
  webpay_token TEXT,
  webpay_status TEXT,
  webpay_auth_code TEXT,
  webpay_card TEXT,
  webpay_payment_type TEXT,
  webpay_installments INTEGER,
  webpay_raw TEXT,
  mp_payment_id TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_cabin_dates ON bookings(cabin_id, check_in, check_out);
CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
CREATE TABLE IF NOT EXISTS booking_extras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  extra_id INTEGER REFERENCES extras(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  total INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS content (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ical_sources (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cabin_id INTEGER NOT NULL REFERENCES cabins(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  last_sync TEXT, last_status TEXT, last_count INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS ical_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_id INTEGER NOT NULL REFERENCES ical_sources(id) ON DELETE CASCADE,
  cabin_id INTEGER NOT NULL REFERENCES cabins(id) ON DELETE CASCADE,
  uid TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT NOT NULL, summary TEXT
);
CREATE INDEX IF NOT EXISTS idx_ical_events_cabin ON ical_events(cabin_id, start_date, end_date);
CREATE TABLE IF NOT EXISTS secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  message TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;

function addColumn(d, table, column, def) {
  const cols = d.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
}

function openDatabase(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new DatabaseSync(file);
  d.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  return d;
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const tenantDbFile = (slug) => {
  if (!SLUG_RE.test(slug)) throw new Error(`Identificador de cliente inválido: ${slug}`);
  return path.join(config.dataDir, 'tenants', `${slug}.db`);
};

const cache = new Map();
/** Abre (o reutiliza) la base de un cliente y aplica el esquema/migraciones. */
function tenantDb(slug) {
  if (cache.has(slug)) return cache.get(slug);
  const d = openDatabase(tenantDbFile(slug));
  d.exec(SCHEMA);
  // Migraciones para bases creadas con versiones anteriores
  addColumn(d, 'bookings', 'guest_country', 'TEXT');
  addColumn(d, 'bookings', 'payment_method', "TEXT NOT NULL DEFAULT 'webpay'");
  addColumn(d, 'bookings', 'mp_payment_id', 'TEXT');
  addColumn(d, 'cabins', 'ical_token', 'TEXT');
  addColumn(d, 'admins', 'role', "TEXT NOT NULL DEFAULT 'owner'"); // owner (todo) | support (sin pagos, reembolsos ni usuarios)
  addColumn(d, 'admins', 'protected', 'INTEGER NOT NULL DEFAULT 0'); // 1 = cuenta de soporte de la plataforma: nadie la modifica desde el panel
  addColumn(d, 'admins', 'env_hash', 'TEXT'); // última SUPPORT_PASSWORD aplicada (hash)
  cache.set(slug, d);
  return d;
}

function closeTenant(slug) {
  const d = cache.get(slug);
  if (d) { try { d.close(); } catch { /* */ } cache.delete(slug); }
}

function closeAll() {
  for (const d of cache.values()) { try { d.close(); } catch { /* */ } }
  cache.clear();
}

/** Proxy: la base del cliente de la petición actual. */
const db = {
  prepare: (sql) => tenantDb(currentTenant().slug).prepare(sql),
  exec: (sql) => tenantDb(currentTenant().slug).exec(sql),
};

/** Ejecuta fn dentro de una transacción (BEGIN IMMEDIATE). fn debe ser síncrona. */
function tx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function audit(actor, action, detail, ip) {
  db.prepare('INSERT INTO audit_log (actor, action, detail, ip) VALUES (?, ?, ?, ?)')
    .run(String(actor), action, detail ? JSON.stringify(detail).slice(0, 4000) : null, ip || null);
}

module.exports = { db, tx, audit, tenantDb, tenantDbFile, openDatabase, closeAll, closeTenant, SLUG_RE };
