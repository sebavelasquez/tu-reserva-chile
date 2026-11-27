'use strict';
// Pruebas de la lógica de reservas con una carpeta de datos temporal.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trc-booking-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_EMAIL = '';

const platform = require('../src/platform');
const { runWithTenant } = require('../src/tenancy');
const { seed } = require('../src/seed');
const { db, closeAll } = require('../src/db');
const core = require('../src/booking-core');
const { addDays, todayChile } = require('../src/dates');

platform.bootstrap(); // crea el cliente "conguillio" con sus datos iniciales
const tenant = platform.getTenantBySlug('conguillio');
const T = (fn) => () => runWithTenant(tenant, fn);

let amaro; let tinaja; let promo; let lena;
const start = addDays(todayChile(), 30);
runWithTenant(tenant, () => {
  seed();
  amaro = core.getCabinBySlug('amaro');
  tinaja = db.prepare("SELECT id FROM extras WHERE name = 'Tinaja privada'").get().id;
  promo = db.prepare('SELECT id FROM extras WHERE is_promo = 1').get().id;
  lena = db.prepare("SELECT id FROM extras WHERE name LIKE 'Saco%'").get().id;
});

test('cotiza noches y huéspedes adicionales en el servidor', T(() => {
  const q = core.quote(amaro, start, addDays(start, 2), 4, []);
  assert.equal(q.nights, 2);
  assert.equal(q.nightsTotal, amaro.base_price * 2);
  assert.equal(q.extraGuestsTotal, 2 * amaro.extra_guest_price * 2);
  assert.equal(q.total, q.lodgingTotal);
}));

test('promo tinaja $1 sólo con 3+ noches', T(() => {
  assert.throws(() => core.quote(amaro, start, addDays(start, 2), 2, [{ id: promo, qty: 1 }]), /no aplica/);
  const q = core.quote(amaro, start, addDays(start, 3), 2, [{ id: promo, qty: 1 }, { id: tinaja, qty: 2 }]);
  assert.equal(q.extrasTotal, 1 + 35000 * 2);
}));

test('tinaja por noche elegida no puede superar las noches', T(() => {
  assert.throws(() => core.quote(amaro, start, addDays(start, 2), 2, [{ id: tinaja, qty: 3 }]), /máximo 2/);
}));

test('rechaza extras inactivos, duplicados y cantidades excesivas', T(() => {
  assert.throws(() => core.quote(amaro, start, addDays(start, 2), 2, [{ id: lena, qty: 1 }]), /ya no está disponible/);
  assert.throws(() => core.quote(amaro, start, addDays(start, 2), 2, [{ id: tinaja, qty: 1 }, { id: tinaja, qty: 1 }]), /duplicado/);
  assert.throws(() => core.quote(amaro, start, addDays(start, 5), 2, [{ id: promo, qty: 2 }]), /Cantidad máxima/);
}));

test('valida fechas y capacidad', T(() => {
  assert.throws(() => core.quote(amaro, addDays(todayChile(), -1), addDays(todayChile(), 1), 2), /pasado/);
  assert.throws(() => core.quote(amaro, start, start, 2), /posterior/);
  assert.throws(() => core.quote(amaro, start, addDays(start, 2), 9), /admite hasta/);
  assert.throws(() => core.quote(amaro, '2026-02-30', '2026-03-02', 2), /inválidas/);
}));

test('disponibilidad: reservas pagadas, pendientes vigentes/vencidas y bloqueos', T(() => {
  const ins = db.prepare(`INSERT INTO bookings (code, public_token, cabin_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone, lodging_total, extras_total, total, status, expires_at)
    VALUES (?, ?, ?, ?, ?, 2, 2, 'T', 't@t.cl', '+56911111111', 1, 0, 1, ?, ?)`);
  const a = addDays(start, 10);
  ins.run('T1', 'tok1aaaaaaaaaaaaaaaaaaaa', amaro.id, a, addDays(a, 2), 'paid', null);
  assert.equal(core.isAvailable(amaro.id, a, addDays(a, 1)), false);
  assert.equal(core.isAvailable(amaro.id, addDays(a, 2), addDays(a, 4)), true, 'el día de salida queda libre para llegar');
  assert.equal(core.isAvailable(amaro.id, addDays(a, -2), a), true);

  const b = addDays(start, 20);
  ins.run('T2', 'tok2aaaaaaaaaaaaaaaaaaaa', amaro.id, b, addDays(b, 2), 'pending', new Date(Date.now() + 60000).toISOString());
  assert.equal(core.isAvailable(amaro.id, b, addDays(b, 1)), false, 'pendiente vigente retiene fechas');
  const c = addDays(start, 30);
  ins.run('T3', 'tok3aaaaaaaaaaaaaaaaaaaa', amaro.id, c, addDays(c, 2), 'pending', new Date(Date.now() - 60000).toISOString());
  assert.equal(core.isAvailable(amaro.id, c, addDays(c, 1)), true, 'pendiente vencida libera fechas');

  const d = addDays(start, 40);
  db.prepare('INSERT INTO blocks (cabin_id, start_date, end_date) VALUES (?, ?, ?)').run(amaro.id, d, addDays(d, 3));
  assert.equal(core.isAvailable(amaro.id, addDays(d, 2), addDays(d, 5)), false);
  assert.deepEqual(core.occupiedNights(amaro.id, d, addDays(d, 5)), [d, addDays(d, 1), addDays(d, 2)]);
}));

test('temporadas reemplazan el precio y exigen mínimo de noches', T(() => {
  const s = addDays(start, 60);
  db.prepare('INSERT INTO rates (cabin_id, name, start_date, end_date, price, min_nights) VALUES (NULL, ?, ?, ?, ?, ?)').run('Alta', s, addDays(s, 9), 120000, 3);
  assert.throws(() => core.quote(amaro, s, addDays(s, 2), 2), /mínima es de 3/);
  const q = core.quote(amaro, s, addDays(s, 3), 2);
  assert.equal(q.nightsTotal, 360000);
}));

test('sin cliente en contexto, el acceso a datos falla (no hay base "por defecto")', () => {
  assert.throws(() => db.prepare('SELECT 1').get(), /sin cliente/i);
});

test.after(() => { closeAll(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* */ } });
