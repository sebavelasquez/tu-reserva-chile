'use strict';
// Sincronización iCal (Airbnb/Booking): lectura, seguridad de enlaces, importación y exportación.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trc-ical-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_EMAIL = '';
process.env.TENANT_MODE = 'multi';

const { createApp } = require('../server');
const platform = require('../src/platform');
const { runWithTenant } = require('../src/tenancy');
const { seed } = require('../src/seed');
const { createAdmin } = require('../src/auth');
const { closeAll, db } = require('../src/db');
const ical = require('../src/ical');
const { addDays, todayChile } = require('../src/dates');

const D1 = addDays(todayChile(), 50);
const AIRBNB = [
  'BEGIN:VCALENDAR', 'PRODID:-//Airbnb Inc//Hosting Calendar 1.0//EN', 'VERSION:2.0',
  'BEGIN:VEVENT', `DTEND;VALUE=DATE:${addDays(D1, 3).replace(/-/g, '')}`, `DTSTART;VALUE=DATE:${D1.replace(/-/g, '')}`,
  'UID:1418fb94e984-8fc3e4bd6fa6c1d1@airbnb.com', 'SUMMARY:Reserved', 'END:VEVENT',
  'BEGIN:VEVENT', `DTSTART;VALUE=DATE:${addDays(D1, 10).replace(/-/g, '')}`, 'UID:sin-fin@airbnb.com', 'SUMMARY:Airbnb (Not avail', ' able)', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');

let app; let srv; let port; let feed; let feedPort; let cookie; let csrf;
function req(method, p, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { Host: 'cabanasconguillio.com', Accept: 'application/json', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => { let json = null; try { json = JSON.parse(b); } catch { /* */ } resolve({ status: res.statusCode, json, text: b, headers: res.headers }); });
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}

before(async () => {
  app = createApp();
  const t = platform.getTenantBySlug('conguillio');
  await runWithTenant(t, async () => { seed(); await createAdmin('admin@ical.test', 'Clave-Ical-Prueba-1'); });
  await new Promise((r) => { srv = app.listen(0, '127.0.0.1', r); }); port = srv.address().port;
  feed = http.createServer((q, s) => { s.setHeader('Content-Type', 'text/calendar'); s.end(AIRBNB); });
  await new Promise((r) => feed.listen(0, '127.0.0.1', r)); feedPort = feed.address().port;
  const l = await req('POST', '/api/admin/login', { email: 'admin@ical.test', password: 'Clave-Ical-Prueba-1' });
  cookie = l.headers['set-cookie'][0].split(';')[0]; csrf = l.json.csrf;
});
after(() => { srv && srv.close(); feed && feed.close(); closeAll(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* */ } });

test('lee calendarios de Airbnb (líneas plegadas, sin DTEND = 1 noche)', () => {
  const ev = ical.parseIcs(AIRBNB);
  assert.equal(ev.length, 2);
  assert.deepEqual([ev[0].start, ev[0].end], [D1, addDays(D1, 3)]);
  assert.equal(ev[1].end, addDays(ev[1].start, 1));
  assert.equal(ev[1].summary, 'Airbnb (Not available)');
});

test('bloquea enlaces peligrosos (SSRF): http, localhost, IPs internas, credenciales', async () => {
  delete process.env.ICAL_ALLOW_PRIVATE;
  for (const u of ['http://example.com/a.ics', 'https://127.0.0.1/a.ics', 'https://localhost/a.ics', 'https://169.254.169.254/latest', 'https://10.0.0.5/x', 'file:///etc/passwd', 'https://user:pw@example.com/a.ics', 'https://[::1]/a.ics']) {
    await assert.rejects(() => ical.assertSafeUrl(u), undefined, u);
  }
  assert.equal(ical.isPrivateIp('192.168.1.1'), true);
  assert.equal(ical.isPrivateIp('::ffff:127.0.0.1'), true);
  assert.equal(ical.isPrivateIp('8.8.8.8'), false);
  const r = await req('POST', '/api/admin/ical/sources', { cabinId: 1, name: 'Airbnb', url: 'https://127.0.0.1/x.ics' });
  assert.equal(r.status, 400);
});

test('importa Airbnb, bloquea esas fechas y no las ofrece en la web', async () => {
  process.env.ICAL_ALLOW_PRIVATE = 'true'; // sólo para usar el servidor local de prueba
  const amaro = runWithTenant(platform.getTenantBySlug('conguillio'), () => db.prepare("SELECT id FROM cabins WHERE slug = 'amaro'").get().id);
  const add = await req('POST', '/api/admin/ical/sources', { cabinId: amaro, name: 'Airbnb', url: `http://127.0.0.1:${feedPort}/cal.ics` });
  delete process.env.ICAL_ALLOW_PRIVATE;
  assert.equal(add.status, 200, add.text);
  assert.equal(add.json.result.count, 2);
  const occ = await req('GET', `/api/cabins/amaro/occupied?from=${D1}&to=${addDays(D1, 5)}`);
  assert.deepEqual(occ.json.occupied, [D1, addDays(D1, 1), addDays(D1, 2)]);
  const av = await req('GET', `/api/availability?checkIn=${addDays(D1, 1)}&checkOut=${addDays(D1, 2)}&guests=2`);
  assert.equal(av.json.results.find((x) => x.cabin.slug === 'amaro').available, false);
  const cal = await req('GET', `/api/admin/calendar?from=${D1}&days=10`);
  assert.ok(cal.json.external.some((e) => e.source === 'Airbnb'));
});

test('exporta .ics con enlace secreto, sin datos personales; regenerar anula el anterior', async () => {
  const d = addDays(todayChile(), 80);
  const b = await req('POST', '/api/bookings', { cabin: 'amaro', checkIn: d, checkOut: addDays(d, 2), guests: 2, extras: [], name: 'Juana Secreta', email: 'juana@secreta.cl', phone: '+56 9 1234 5678', country: 'Chile', paymentMethod: 'transfer', acceptTerms: true });
  assert.equal(b.status, 200, b.text);
  const list = await req('GET', '/api/admin/ical');
  const url = list.json.cabins.find((c) => c.name === 'Cabaña Amaro').exportUrl;
  const p = new URL(url).pathname;
  const ics = await req('GET', p);
  assert.equal(ics.status, 200);
  assert.match(ics.headers['content-type'], /text\/calendar/);
  assert.ok(ics.text.includes(`DTSTART;VALUE=DATE:${d.replace(/-/g, '')}`), 'incluye la reserva');
  assert.ok(ics.text.includes(`DTSTART;VALUE=DATE:${D1.replace(/-/g, '')}`), 'reexporta lo importado (para pasar de Airbnb a Booking)');
  assert.ok(!/Juana|secreta|5678/i.test(ics.text), 'sin datos del huésped');
  assert.equal((await req('GET', p.replace(/-[A-Za-z0-9_-]{24}\.ics$/, '-AAAAAAAAAAAAAAAAAAAAAAAA.ics'))).status, 404);
  const id = runWithTenant(platform.getTenantBySlug('conguillio'), () => db.prepare("SELECT id FROM cabins WHERE slug = 'amaro'").get().id);
  await req('POST', `/api/admin/ical/rotate/${id}`, {});
  assert.equal((await req('GET', p)).status, 404, 'el enlace viejo deja de funcionar');
});
