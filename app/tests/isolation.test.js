'use strict';
// Aislamiento entre clientes: se levanta el servidor real y se le habla con distintos dominios.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trc-iso-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_EMAIL = '';
process.env.TENANT_MODE = 'multi';

const platform = require('../src/platform');
const { runWithTenant } = require('../src/tenancy');
const { seed } = require('../src/seed');
const { db, closeAll } = require('../src/db');
const { createAdmin } = require('../src/auth');
const { addDays, todayChile } = require('../src/dates');
const { createApp } = require('../server');

let server; let port;
const PW = 'Clave-de-Prueba-123';

/** Petición HTTP con Host arbitrario (fetch no permite cambiar el Host). */
function req(host, method, urlPath, { body, cookie, csrf } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port, method, path: urlPath,
      headers: {
        Host: host, Accept: 'application/json',
        ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
      },
    }, (res) => {
      let buf = '';
      res.on('data', (c) => { buf += c; });
      res.on('end', () => {
        let json = null;
        try { json = JSON.parse(buf); } catch { /* html/texto */ }
        resolve({ status: res.statusCode, headers: res.headers, json, text: buf });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

before(async () => {
  const app = createApp(); // crea "conguillio" (con datos) en la carpeta temporal
  const demo = platform.createTenant('demo', 'Hostal Demo');
  platform.addDomain('demo', 'hostaldemo.cl', true);
  runWithTenant(demo, () => {
    seed();
    db.prepare(`INSERT INTO cabins (slug, name, capacity, base_price, weekend_price) VALUES ('pieza-1', 'Pieza Demo', 2, 30000, 30000)`).run();
  });
  await runWithTenant(platform.getTenantBySlug('conguillio'), async () => { seed(); await createAdmin('admin@conguillio.test', PW); });
  await runWithTenant(demo, async () => { await createAdmin('admin@demo.test', PW); });
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  port = server.address().port;
});

after(() => { server && server.close(); closeAll(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* */ } });

test('cada dominio ve sólo sus alojamientos', async () => {
  const a = await req('cabanasconguillio.com', 'GET', '/api/cabins');
  const b = await req('hostaldemo.cl', 'GET', '/api/cabins');
  const c = await req('demo.tureservachile.cl', 'GET', '/api/cabins');
  assert.equal(a.status, 200);
  assert.ok(a.json.some((x) => x.slug === 'amaro'));
  assert.ok(!a.json.some((x) => x.slug === 'pieza-1'));
  assert.deepEqual(b.json.map((x) => x.slug), ['pieza-1']);
  assert.deepEqual(c.json.map((x) => x.slug), ['pieza-1'], 'subdominio de la plataforma');
});

test('dominio desconocido o malformado: 404 sin tocar datos', async () => {
  assert.equal((await req('otro-sitio.cl', 'GET', '/api/cabins')).status, 404);
  assert.equal((await req('noexiste.tureservachile.cl', 'GET', '/api/cabins')).status, 404);
  assert.equal((await req('..\\evil', 'GET', '/api/cabins')).status, 404);
  assert.equal((await req('a.b.tureservachile.cl', 'GET', '/api/cabins')).status, 404);
});

test('el dominio de la plataforma muestra su propia página, sin API de clientes', async () => {
  const home = await req('tureservachile.cl', 'GET', '/');
  assert.equal(home.status, 200);
  assert.match(home.text, /Tu Reserva Chile/);
  assert.equal((await req('tureservachile.cl', 'GET', '/api/cabins')).status, 404);
});

test('una reserva en un cliente no ocupa fechas del otro', async () => {
  const d = addDays(todayChile(), 40);
  const body = { cabin: 'amaro', checkIn: d, checkOut: addDays(d, 2), guests: 2, extras: [], name: 'Huesped Uno', email: 'h@uno.cl', phone: '+56 9 1111 1111', country: 'Chile', paymentMethod: 'transfer', acceptTerms: true };
  const r = await req('cabanasconguillio.com', 'POST', '/api/bookings', { body });
  assert.equal(r.status, 200, r.text);
  // la misma reserva (cabaña de Conguillío) no existe en el otro cliente
  const other = await req('hostaldemo.cl', 'POST', '/api/bookings', { body });
  assert.equal(other.status, 404);
  const occA = await req('cabanasconguillio.com', 'GET', `/api/cabins/amaro/occupied?from=${d}&to=${addDays(d, 3)}`);
  assert.equal(occA.json.occupied.length, 2);
  const occB = await req('hostaldemo.cl', 'GET', `/api/cabins/pieza-1/occupied?from=${d}&to=${addDays(d, 3)}`);
  assert.equal(occB.json.occupied.length, 0);
  // el enlace de resultado de A no funciona en B
  const ref = new URL(`http://x${r.json.redirect}`).searchParams.get('ref');
  assert.equal((await req('cabanasconguillio.com', 'GET', `/api/bookings/result/${ref}`)).status, 200);
  assert.equal((await req('hostaldemo.cl', 'GET', `/api/bookings/result/${ref}`)).status, 404);
});

test('las sesiones de admin no sirven en otro cliente', async () => {
  const login = await req('cabanasconguillio.com', 'POST', '/api/admin/login', { body: { email: 'admin@conguillio.test', password: PW } });
  assert.equal(login.status, 200);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  assert.equal((await req('cabanasconguillio.com', 'GET', '/api/admin/dashboard', { cookie })).status, 200);
  assert.equal((await req('hostaldemo.cl', 'GET', '/api/admin/dashboard', { cookie })).status, 401);
  // y las credenciales de un cliente no entran al panel del otro
  const cross = await req('hostaldemo.cl', 'POST', '/api/admin/login', { body: { email: 'admin@conguillio.test', password: PW } });
  assert.equal(cross.status, 401);
});

test('un cliente suspendido no responde', async () => {
  platform.setStatus('demo', 'suspended');
  assert.equal((await req('hostaldemo.cl', 'GET', '/api/cabins')).status, 503);
  platform.setStatus('demo', 'active');
  assert.equal((await req('hostaldemo.cl', 'GET', '/api/cabins')).status, 200);
});

test('las peticiones que modifican datos rechazan otro origen', async () => {
  const r = await new Promise((resolve) => {
    const data = JSON.stringify({ name: 'x', email: 'a@b.cl', message: 'hola hola' });
    const q = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/api/contact', headers: { Host: 'hostaldemo.cl', Origin: 'http://cabanasconguillio.com', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => { res.resume(); resolve(res.statusCode); });
    q.write(data); q.end();
  });
  assert.equal(r, 403);
});

// ---------- F2: contenido y fotos por cliente ----------
function rawReq(host, urlPath, buf, { cookie, csrf, type }) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: urlPath, headers: { Host: host, 'Content-Type': type, 'Content-Length': buf.length, Cookie: cookie, 'X-CSRF-Token': csrf } }, (res) => {
      let b = ''; res.on('data', (c) => { b += c; }); res.on('end', () => resolve({ status: res.statusCode, json: (() => { try { return JSON.parse(b); } catch { return null; } })() }));
    });
    r.on('error', reject); r.write(buf); r.end();
  });
}
async function loginDemo() {
  const l = await req('hostaldemo.cl', 'POST', '/api/admin/login', { body: { email: 'admin@demo.test', password: PW } });
  return { cookie: l.headers['set-cookie'][0].split(';')[0], csrf: l.json.csrf };
}
// PNG 1x1 válido
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

test('fotos: sólo imágenes reales, y no se ven desde otro cliente', async () => {
  const s = await loginDemo();
  const fake = await rawReq('hostaldemo.cl', '/api/admin/media', Buffer.from('<?php echo 1; ?>'), { ...s, type: 'image/png' });
  assert.equal(fake.status, 415);
  const ok = await rawReq('hostaldemo.cl', '/api/admin/media', PNG, { ...s, type: 'image/png' });
  assert.equal(ok.status, 200);
  assert.match(ok.json.url, /^\/uploads\/[a-f0-9]{24}\.png$/);
  assert.equal((await req('hostaldemo.cl', 'GET', ok.json.url)).status, 200);
  assert.equal((await req('cabanasconguillio.com', 'GET', ok.json.url)).status, 404);
  const noCsrf = await rawReq('hostaldemo.cl', '/api/admin/media', PNG, { cookie: s.cookie, csrf: 'x', type: 'image/png' });
  assert.equal(noCsrf.status, 403);
});

test('Mi sitio: valida colores, fotos y enlaces; escapa textos en la página', async () => {
  const s = await loginDemo();
  const put = (body) => req('hostaldemo.cl', 'PUT', '/api/admin/content', { body, cookie: s.cookie, csrf: s.csrf });
  assert.equal((await put({ theme: { primary: 'red;}*{display:none' } })).status, 400);
  assert.equal((await put({ hero: { image: '/uploads/../../platform.db' } })).status, 400);
  assert.equal((await put({ hero: { image: 'https://evil.example/x.png' } })).status, 400);
  assert.equal((await put({ social: { instagram: 'javascript:alert(1)' } })).status, 400);
  assert.equal((await put({ hero: { title: '<img src=x onerror=alert(1)>Hola' }, theme: { primary: '#123456' } })).status, 200);
  const home = await req('hostaldemo.cl', 'GET', '/');
  assert.ok(home.text.includes('&lt;img src=x onerror=alert(1)&gt;Hola'));
  assert.ok(!home.text.includes('<img src=x onerror'));
  const css = await req('hostaldemo.cl', 'GET', '/theme.css');
  assert.match(css.text, /--blue:#123456/);
  // el tema de un cliente no afecta al otro
  const cssA = await req('cabanasconguillio.com', 'GET', '/theme.css');
  assert.match(cssA.text, /--blue:#397dcf/);
});

test('Mi sitio: secciones desactivadas no se muestran', async () => {
  const s = await loginDemo();
  await req('hostaldemo.cl', 'PUT', '/api/admin/content', { body: { sections: { intro: false, stays: true, promo: true, explore: true, quote: true, location: true } }, cookie: s.cookie, csrf: s.csrf });
  const home = await req('hostaldemo.cl', 'GET', '/');
  assert.ok(!home.text.includes('id="bienvenida"'));
  assert.ok(home.text.includes('id="stays-title"'));
});
