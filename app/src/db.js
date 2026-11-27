'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const config = require('./config');

fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS cabins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'cabana',          -- cabana | domo
  tagline TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL,
  size_m2 INTEGER,
  beds TEXT NOT NULL DEFAULT '',
  bedrooms INTEGER NOT NULL DEFAULT 1,
  amenities TEXT NOT NULL DEFAULT '[]',         -- JSON array of strings
  images TEXT NOT NULL DEFAULT '[]',            -- JSON array of paths
  base_price INTEGER NOT NULL,                  -- CLP por noche (dom-jue)
  weekend_price INTEGER NOT NULL,               -- CLP por noche (vie-sáb)
  included_guests INTEGER NOT NULL DEFAULT 2,
  extra_guest_price INTEGER NOT NULL DEFAULT 0, -- CLP por huésped adicional por noche
  min_nights INTEGER NOT NULL DEFAULT 1,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS extras (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL,                        -- CLP
  compare_price INTEGER,                         -- precio normal tachado (promos)
  pricing TEXT NOT NULL DEFAULT 'per_stay',      -- per_stay | per_night | nightly_qty (el huésped elige cuántas noches)
  max_qty INTEGER NOT NULL DEFAULT 1,
  min_nights INTEGER NOT NULL DEFAULT 1,         -- condición de la promo
  valid_from TEXT,                               -- YYYY-MM-DD (check-in desde)
  valid_to TEXT,                                 -- YYYY-MM-DD (check-in hasta)
  is_promo INTEGER NOT NULL DEFAULT 0,
  image TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS rates (                -- temporadas / precios especiales
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cabin_id INTEGER REFERENCES cabins(id) ON DELETE CASCADE, -- NULL = todas
  name TEXT NOT NULL DEFAULT '',
  start_date TEXT NOT NULL,                      -- inclusive
  end_date TEXT NOT NULL,                        -- inclusive
  price INTEGER NOT NULL,                        -- por noche
  min_nights INTEGER
);

CREATE TABLE IF NOT EXISTS blocks (               -- bloqueos manuales de disponibilidad
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  cabin_id INTEGER NOT NULL REFERENCES cabins(id) ON DELETE CASCADE,
  start_date TEXT NOT NULL,                      -- primera noche bloqueada
  end_date TEXT NOT NULL,                        -- día de salida (exclusivo)
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,                     -- buy_order Webpay
  public_token TEXT NOT NULL UNIQUE,             -- para la página de resultado
  cabin_id INTEGER NOT NULL REFERENCES cabins(id),
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  nights INTEGER NOT NULL,
  guests INTEGER NOT NULL,
  guest_name TEXT NOT NULL,
  guest_email TEXT NOT NULL,
  guest_phone TEXT NOT NULL,
  guest_rut TEXT,
  notes TEXT,
  lodging_total INTEGER NOT NULL,
  extras_total INTEGER NOT NULL,
  total INTEGER NOT NULL,
  status TEXT NOT NULL,                          -- pending | paid | cancelled | expired | failed | refunded | manual
  source TEXT NOT NULL DEFAULT 'web',            -- web | admin
  expires_at TEXT,                               -- ISO (sólo pending)
  webpay_token TEXT,
  webpay_status TEXT,
  webpay_auth_code TEXT,
  webpay_card TEXT,
  webpay_payment_type TEXT,
  webpay_installments INTEGER,
  webpay_raw TEXT,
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
  id_hash TEXT PRIMARY KEY,                      -- sha256 del token de sesión
  admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ip TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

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
`);

// ---------- Migraciones simples (columnas nuevas) ----------
function addColumn(table, column, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
}
addColumn('bookings', 'guest_country', 'TEXT');
addColumn('bookings', 'payment_method', "TEXT NOT NULL DEFAULT 'webpay'"); // webpay | mercadopago | transfer | manual
addColumn('bookings', 'mp_payment_id', 'TEXT');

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

module.exports = { db, tx, audit };
