'use strict';
// Datos iniciales de un cliente. Debe ejecutarse dentro de runWithTenant().
// Si existe tenants/<slug>/seed.js, se usan sus cabañas, extras y ajustes propios.
const path = require('node:path');
const fs = require('node:fs');
const { db, tx } = require('./db');
const { currentTenant } = require('./tenancy');
const { saveContent } = require('./content');

const DEFAULT_SETTINGS = {
  hold_minutes: '25',
  max_nights: '30',
  min_advance_days: '0',
  check_in_time: '15:00',
  check_out_time: '12:00',
  whatsapp: '',
  phone: '',
  email: '',
  address: '',
  pay_webpay: '0',
  webpay_env: 'integration',
  pay_mercadopago: '0',
  pay_transfer: '1',
  transfer_hours: '24',
  transfer_info: 'Banco: [completar]\nTipo de cuenta: [completar]\nN° de cuenta: [completar]\nTitular: [completar]\nRUT: [completar]\nEmail: [completar]',
  booking_note: 'Niños menores de 4 años que duermen con sus padres no pagan (no se ingresan en la reserva).',
};

function tenantSeed(tenant) {
  const file = path.join(tenant.siteDir, 'seed.js');
  return fs.existsSync(file) ? require(file) : { cabins: [], extras: [], settings: {} };
}

function seed() {
  const tenant = currentTenant();
  const data = tenantSeed(tenant);
  if (db.prepare('SELECT COUNT(*) AS n FROM cabins').get().n === 0 && data.cabins.length) {
    tx(() => {
      const ins = db.prepare(`INSERT INTO cabins (slug,name,kind,tagline,description,capacity,size_m2,beds,bedrooms,amenities,images,base_price,weekend_price,included_guests,extra_guest_price,min_nights,sort)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
      data.cabins.forEach((c, i) => ins.run(c.slug, c.name, c.kind, c.tagline, c.description, c.capacity, c.size_m2, c.beds, c.bedrooms,
        JSON.stringify(c.amenities), JSON.stringify(c.images), c.base_price, c.weekend_price, c.included_guests ?? 2, c.extra_guest_price ?? 10000, c.min_nights ?? 1, i));
      const ie = db.prepare(`INSERT INTO extras (name,description,price,compare_price,pricing,max_qty,min_nights,is_promo,active,sort,image)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
      (data.extras || []).forEach((e) => ie.run(e.name, e.description, e.price, e.compare_price, e.pricing, e.max_qty, e.min_nights, e.is_promo, e.active, e.sort, e.image));
    });
  }
  if (data.content && !db.prepare("SELECT 1 FROM content WHERE key = 'site'").get()) {
    const r = saveContent(data.content);
    if (r.error) console.error(`[seed] contenido inválido de ${tenant.slug}:`, r.error);
  }
  const setIns = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  for (const [k, v] of Object.entries({ ...DEFAULT_SETTINGS, ...(data.settings || {}) })) setIns.run(k, String(v));
}

module.exports = { seed, DEFAULT_SETTINGS };
