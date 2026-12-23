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

test('sin disponibilidad: sugiere las próximas fechas libres con las mismas noches', async () => {
  const d = addDays(todayChile(), 60);
  const body = { cabin: 'pieza-1', checkIn: d, checkOut: addDays(d, 3), guests: 2, extras: [], name: 'Huesped Dos', email: 'h@dos.cl', phone: '+56 9 2222 2222', country: 'Chile', paymentMethod: 'transfer', acceptTerms: true };
  assert.equal((await req('hostaldemo.cl', 'POST', '/api/bookings', { body })).status, 200);
  // Pido 2 noches que chocan con la reserva (d+1 → d+3): la primera libre empieza el día de salida (d+3)
  const r = await req('hostaldemo.cl', 'GET', `/api/availability?checkIn=${addDays(d, 1)}&checkOut=${addDays(d, 3)}&guests=2`);
  assert.equal(r.json.results[0].available, false);
  assert.deepEqual(r.json.suggestion, { checkIn: addDays(d, 3), checkOut: addDays(d, 5), nights: 2, cabins: 1 });
  // Con disponibilidad no hay sugerencia
  const ok = await req('hostaldemo.cl', 'GET', `/api/availability?checkIn=${addDays(d, 10)}&checkOut=${addDays(d, 12)}&guests=2`);
  assert.equal(ok.json.suggestion, null);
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

test('Mi sitio: opiniones reales con nota, categorías y reseñas (escapadas)', async () => {
  const s = await loginDemo();
  const put = (reviews) => req('hostaldemo.cl', 'PUT', '/api/admin/content', { body: { reviews }, cookie: s.cookie, csrf: s.csrf });
  // sin nota ni reseñas, la sección no aparece
  assert.ok(!(await req('hostaldemo.cl', 'GET', '/')).text.includes('id="opiniones"'));
  assert.equal((await put({ rating: 7 })).status, 400);
  assert.equal((await put({ url: 'https://evil.example/airbnb' })).status, 400);
  assert.equal((await put({ items: [{ name: 'X', origin: '', date: '', stars: 9, text: 'hola' }] })).status, 400);
  const ok = await put({
    rating: 4.98, count: 44, source: 'Airbnb', url: 'https://www.airbnb.cl/rooms/123',
    categories: [{ label: 'Limpieza', score: 5 }], highlights: [{ label: 'Hospitalidad', count: 41 }],
    items: [{ name: 'Ana', origin: 'Santiago', date: 'octubre 2026', stars: 5, text: '<script>alert(1)</script>Linda cabaña' }],
  });
  assert.equal(ok.status, 200);
  const home = (await req('hostaldemo.cl', 'GET', '/')).text;
  assert.ok(home.includes('id="opiniones"'));
  assert.ok(home.includes('data-count="4.98" data-decimals="2">4,98<'));
  assert.ok(home.includes('Hospitalidad') && home.includes('data-bar="1.000"'));
  assert.ok(home.includes('&lt;script&gt;alert(1)&lt;/script&gt;Linda cabaña'));
  assert.ok(!home.includes('<script>alert(1)'));
  assert.ok(home.includes('https://www.airbnb.cl/rooms/123'));
  // las opiniones de un cliente no aparecen en otro
  assert.ok(!(await req('cabanasconguillio.com', 'GET', '/')).text.includes('Linda cabaña'));
});

// ---------- F3: credenciales de pago por cliente ----------
test('credenciales: se guardan cifradas, nunca se devuelven y no sirven en otro cliente', async () => {
  const s = await loginDemo();
  const KEY = 'A1B2C3D4E5F6A7B8C9D0A1B2C3D4E5F6A7B8C9D0A1B2C3D4E5F6A7B8C9D0ABCD';
  const put = await req('hostaldemo.cl', 'PUT', '/api/admin/payments', { cookie: s.cookie, csrf: s.csrf, body: {
    pay_webpay: true, pay_mercadopago: false, pay_transfer: true, webpay_env: 'production',
    webpay_commerce_code: '597012345678', webpay_api_key: KEY, mp_access_token: '', transfer_hours: 24, transfer_info: 'Banco X',
  } });
  assert.equal(put.status, 200, put.text);
  const get = await req('hostaldemo.cl', 'GET', '/api/admin/payments', { cookie: s.cookie });
  assert.ok(!get.text.includes(KEY), 'la API Key no se devuelve');
  assert.match(get.json.webpay.apiKey, /^••••ABCD$/);
  // en la base queda cifrada
  const demo = platform.getTenantBySlug('demo');
  runWithTenant(demo, () => {
    const row = db.prepare("SELECT value FROM secrets WHERE key = 'webpay_api_key'").get();
    assert.ok(row && !row.value.includes(KEY) && row.value.startsWith('v1:'));
    const { _decrypt } = require('../src/secrets');
    assert.equal(_decrypt('webpay_api_key', row.value), KEY);
    // el mismo valor cifrado no se puede usar en otro cliente (datos asociados)
    runWithTenant(platform.getTenantBySlug('conguillio'), () => assert.throws(() => _decrypt('webpay_api_key', row.value)));
  });
  // la auditoría no guarda credenciales
  runWithTenant(demo, () => {
    const log = db.prepare("SELECT detail FROM audit_log WHERE action = 'payments.update'").all().map((r) => r.detail).join(' ');
    assert.ok(!log.includes(KEY) && !log.includes('597012345678'));
  });
  // Conguillío no ve las credenciales del demo
  const lc = await req('cabanasconguillio.com', 'POST', '/api/admin/login', { body: { email: 'admin@conguillio.test', password: PW } });
  const gc = await req('cabanasconguillio.com', 'GET', '/api/admin/payments', { cookie: lc.headers['set-cookie'][0].split(';')[0] });
  assert.equal(gc.json.webpay.commerceCode, '');
});

test('credenciales: validación y producción exige credenciales completas', async () => {
  const s = await loginDemo();
  const base = { pay_webpay: true, pay_mercadopago: true, pay_transfer: true, webpay_env: 'integration', webpay_commerce_code: '', webpay_api_key: '', mp_access_token: '', transfer_hours: 24, transfer_info: '' };
  const put = (b) => req('hostaldemo.cl', 'PUT', '/api/admin/payments', { cookie: s.cookie, csrf: s.csrf, body: { ...base, ...b } });
  assert.equal((await put({ webpay_commerce_code: '123' })).status, 400);
  assert.equal((await put({ mp_access_token: 'cualquier-cosa' })).status, 400);
  assert.equal((await put({ clear: ['webpay'], webpay_env: 'production' })).status, 400);
  const ok = await put({ clear: ['webpay'] });
  assert.equal(ok.status, 200);
  assert.ok(ok.json.warnings.some((w) => /Mercado Pago/.test(w)), 'avisa que MP está activo sin token');
  // los métodos ofrecidos al público reflejan la configuración del cliente
  const cfg = await req('hostaldemo.cl', 'GET', '/api/config');
  assert.deepEqual(cfg.json.paymentMethods.map((m) => m.id), ['webpay', 'transfer']); // webpay en modo prueba (desarrollo)
});

test('en producción no se aceptan pagos de prueba salvo ALLOW_TEST_PAYMENTS', () => {
  const config = require('../src/config');
  const { webpayConfig } = require('../src/payment-config');
  const prev = { isProd: config.isProd, allow: config.allowTestPayments };
  try {
    config.isProd = true; config.allowTestPayments = false;
    runWithTenant(platform.getTenantBySlug('conguillio'), () => assert.equal(webpayConfig().ready, false));
    config.allowTestPayments = true;
    runWithTenant(platform.getTenantBySlug('conguillio'), () => assert.equal(webpayConfig().ready, true));
  } finally { config.isProd = prev.isProd; config.allowTestPayments = prev.allow; }
});

test('cambiar email de acceso: pide contraseña, no repite emails y cierra la sesión', async () => {
  const demo = platform.getTenantBySlug('demo');
  await runWithTenant(demo, async () => { await createAdmin('otro@demo.test', PW); });
  const l = await req('hostaldemo.cl', 'POST', '/api/admin/login', { body: { email: 'otro@demo.test', password: PW } });
  const s = { cookie: l.headers['set-cookie'][0].split(';')[0], csrf: l.json.csrf };
  const bad = await req('hostaldemo.cl', 'POST', '/api/admin/email', { ...s, body: { current: 'mala', email: 'nuevo@demo.test' } });
  assert.equal(bad.status, 400);
  const taken = await req('hostaldemo.cl', 'POST', '/api/admin/email', { ...s, body: { current: PW, email: 'ADMIN@demo.test' } });
  assert.match(taken.json.error, /otro usuario/);
  const invalid = await req('hostaldemo.cl', 'POST', '/api/admin/email', { ...s, body: { current: PW, email: 'no-es-email' } });
  assert.equal(invalid.status, 400);
  const ok = await req('hostaldemo.cl', 'POST', '/api/admin/email', { ...s, body: { current: PW, email: ' Nuevo@Demo.test ' } });
  assert.equal(ok.status, 200);
  assert.equal((await req('hostaldemo.cl', 'GET', '/api/admin/dashboard', { cookie: s.cookie })).status, 401);
  assert.equal((await req('hostaldemo.cl', 'POST', '/api/admin/login', { body: { email: 'otro@demo.test', password: PW } })).status, 401);
  assert.equal((await req('hostaldemo.cl', 'POST', '/api/admin/login', { body: { email: 'nuevo@demo.test', password: PW } })).status, 200);
});

test('Mi sitio: el tema genérico edita todo; un diseño a medida sólo lo que usa', async () => {
  const s = await loginDemo();
  const demo = await req('hostaldemo.cl', 'GET', '/api/admin/content', { cookie: s.cookie });
  assert.equal(demo.json.editable, null);
  const l = await req('cabanasconguillio.com', 'POST', '/api/admin/login', { body: { email: 'admin@conguillio.test', password: PW } });
  const cong = await req('cabanasconguillio.com', 'GET', '/api/admin/content', { cookie: l.headers['set-cookie'][0].split(';')[0] });
  assert.equal(cong.json.tenant.custom, true);
  assert.ok(Array.isArray(cong.json.editable.keys));
  assert.ok(!cong.json.editable.keys.includes('intro'), 'la bienvenida genérica no aplica a un diseño a medida');
});

test('extras: aceptan una foto subida desde el panel', async () => {
  const s = await loginDemo();
  const up = await rawReq('hostaldemo.cl', '/api/admin/media', PNG, { ...s, type: 'image/png' });
  const body = { name: 'Tinaja promo', description: 'Prueba', price: 1, compare_price: 35000, pricing: 'per_stay', max_qty: 1, min_nights: 3, valid_from: null, valid_to: null, is_promo: true, active: true, sort: 0, image: up.json.url };
  const ok = await req('hostaldemo.cl', 'POST', '/api/admin/extras', { ...s, body });
  assert.equal(ok.status, 200);
  const bad = await req('hostaldemo.cl', 'POST', '/api/admin/extras', { ...s, body: { ...body, image: 'https://otro.sitio/x.png' } });
  assert.equal(bad.status, 400);
  const pub = await req('hostaldemo.cl', 'GET', '/api/extras');
  assert.ok(pub.json.some((e) => e.image === up.json.url && e.is_promo));
});

test('ajustes: se guardan con el email vacío y los errores salen en palabras simples', async () => {
  const s = await loginDemo();
  const cur = (await req('hostaldemo.cl', 'GET', '/api/admin/settings', { cookie: s.cookie })).json;
  const base = Object.fromEntries(['hold_minutes', 'max_nights', 'min_advance_days', 'check_in_time', 'check_out_time', 'whatsapp', 'phone', 'email', 'address', 'booking_note'].map((k) => [k, cur[k] ?? '']));
  const ok = await req('hostaldemo.cl', 'PUT', '/api/admin/settings', { ...s, body: { ...base, email: '', check_in_time: '16:00' } });
  assert.equal(ok.status, 200);
  const bad = await req('hostaldemo.cl', 'PUT', '/api/admin/settings', { ...s, body: { ...base, email: 'no-es-email', hold_minutes: 5 } });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /Email para avisos: no es un email válido/);
  assert.match(bad.json.error, /Minutos para terminar el pago: el mínimo es 10/);
  assert.doesNotMatch(bad.json.error, /Invalid|Too small/);
});

test('CSS y JS se revalidan siempre (sin Ctrl+F5 tras una actualización)', async () => {
  const r = await req('hostaldemo.cl', 'GET', '/css/site.css');
  assert.equal(r.headers['cache-control'], 'no-cache');
});

test('SEO: la portada trae ficha LodgingBusiness y la foto para compartir con URL completa', async () => {
  const r = await req('hostaldemo.cl', 'GET', '/');
  const m = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(r.text);
  assert.ok(m, 'falta el JSON-LD en la portada');
  const data = JSON.parse(m[1]);
  assert.equal(data['@type'], 'LodgingBusiness');
  assert.equal(data.name, 'Hostal Demo');
  assert.ok(!('aggregateRating' in data));
  const og = /<meta property="og:image" content="([^"]*)"/.exec(r.text);
  assert.ok(!og || og[1] === '' || /^https?:\/\//.test(og[1]), 'og:image debe ser URL completa');
  const other = await req('hostaldemo.cl', 'GET', '/contacto');
  assert.doesNotMatch(other.text, /application\/ld\+json/);
});

test('buscador general: tacha sólo las noches sin ningún alojamiento libre', async () => {
  const d = addDays(todayChile(), 40);
  const demo = platform.getTenantBySlug('demo');
  await runWithTenant(demo, async () => {
    const id = db.prepare("SELECT id FROM cabins WHERE slug = 'pieza-1'").get().id;
    db.prepare('INSERT INTO blocks (cabin_id, start_date, end_date, reason) VALUES (?, ?, ?, ?)').run(id, d, addDays(d, 2), 'prueba');
  });
  const r = await req('hostaldemo.cl', 'GET', `/api/occupied?from=${addDays(d, -1)}&to=${addDays(d, 5)}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.occupied, [d, addDays(d, 1)]); // único alojamiento: sus noches bloqueadas
  // Conguillío tiene varias cabañas: bloquear una sola no tacha la fecha en el buscador general
  const cong = platform.getTenantBySlug('conguillio');
  await runWithTenant(cong, async () => {
    const id = db.prepare('SELECT id FROM cabins WHERE active = 1 ORDER BY id LIMIT 1').get().id;
    db.prepare('INSERT INTO blocks (cabin_id, start_date, end_date, reason) VALUES (?, ?, ?, ?)').run(id, d, addDays(d, 2), 'prueba');
  });
  const c = await req('cabanasconguillio.com', 'GET', `/api/occupied?from=${addDays(d, -1)}&to=${addDays(d, 5)}`);
  assert.deepEqual(c.json.occupied, []);
});

test('usuarios: Soporte edita el sitio pero no ve pagos, reembolsos ni usuarios', async () => {
  const H = 'hostaldemo.cl';
  const owner = await loginDemo();
  const login = async (email, password) => {
    const l = await req(H, 'POST', '/api/admin/login', { body: { email, password } });
    return { status: l.status, role: l.json.role, s: l.status === 200 ? { cookie: l.headers['set-cookie'][0].split(';')[0], csrf: l.json.csrf } : null };
  };
  const post = (s, p, body) => req(H, 'POST', '/api/admin' + p, { ...s, body });

  // Crear: exige la contraseña del dueño, un tipo válido y un email libre
  assert.equal((await post(owner, '/users', { email: 'soporte@demo.test', role: 'support', current: 'mala' })).status, 400);
  assert.equal((await post(owner, '/users', { email: 'soporte@demo.test', role: 'root', current: PW })).status, 400);
  assert.match((await post(owner, '/users', { email: 'ADMIN@demo.test', role: 'support', current: PW })).json.error, /otro usuario/);
  const made = await post(owner, '/users', { email: ' Soporte@demo.test', role: 'support', current: PW });
  assert.equal(made.status, 200);
  const sup = await login('soporte@demo.test', made.json.tempPassword);
  assert.equal(sup.role, 'support');

  // Soporte: puede trabajar en el sitio…
  for (const p of ['/dashboard', '/bookings', '/content', '/settings', '/cabins']) assert.equal((await req(H, 'GET', '/api/admin' + p, sup.s)).status, 200, p);
  // …pero no tocar el dinero ni los usuarios (tampoco subirse de tipo)
  const list = (await req(H, 'GET', '/api/admin/users', owner)).json;
  assert.ok(list.every((u) => !('password_hash' in u)));
  const supId = list.find((u) => u.email === 'soporte@demo.test').id;
  const ownerId = list.find((u) => u.me).id;
  for (const p of ['/payments', '/PAYMENTS/', '/users']) assert.equal((await req(H, 'GET', '/api/admin' + p, sup.s)).status, 403, p);
  assert.equal((await req(H, 'PUT', '/api/admin/payments', { ...sup.s, body: {} })).status, 403);
  for (const p of ['/payments/test-mp', '/bookings/1/refund', '/users', `/users/${supId}/role`, `/users/${ownerId}/reset`, `/users/${ownerId}/delete`]) {
    assert.equal((await post(sup.s, p, { role: 'owner', amount: 1, current: made.json.tempPassword })).status, 403, p);
  }

  // El dueño no puede modificarse a sí mismo: nunca queda un panel sin dueño
  for (const a of ['role', 'reset', 'delete']) assert.equal((await post(owner, `/users/${ownerId}/${a}`, { role: 'support', current: PW })).status, 400, a);

  // Cambio de tipo rige al instante, en la sesión abierta
  assert.equal((await post(owner, `/users/${supId}/role`, { role: 'owner', current: PW })).status, 200);
  assert.equal((await req(H, 'GET', '/api/admin/payments', sup.s)).status, 200);
  await post(owner, `/users/${supId}/role`, { role: 'support', current: PW });
  assert.equal((await req(H, 'GET', '/api/admin/payments', sup.s)).status, 403);

  // Contraseña nueva: cierra la sesión y anula la anterior
  const reset = await post(owner, `/users/${supId}/reset`, { current: PW });
  assert.equal((await req(H, 'GET', '/api/admin/dashboard', sup.s)).status, 401);
  assert.equal((await login('soporte@demo.test', made.json.tempPassword)).status, 401);
  const again = await login('soporte@demo.test', reset.json.tempPassword);
  assert.equal(again.status, 200);

  // Eliminar corta el acceso; la auditoría no guarda contraseñas
  assert.equal((await post(owner, `/users/${supId}/delete`, { current: PW })).status, 200);
  assert.equal((await req(H, 'GET', '/api/admin/dashboard', again.s)).status, 401);
  const log = JSON.stringify((await req(H, 'GET', '/api/admin/audit', owner)).json);
  assert.match(log, /user\.create/);
  assert.ok(!log.includes(made.json.tempPassword) && !log.includes(reset.json.tempPassword));
});

test('usuarios: en una base anterior, los administradores existentes quedan como Dueño', () => {
  const { openDatabase, tenantDb, tenantDbFile, closeTenant } = require('../src/db');
  const old = openDatabase(tenantDbFile('base-antigua'));
  old.exec("CREATE TABLE admins (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))); INSERT INTO admins (email, password_hash) VALUES ('viejo@demo.test', 'x')");
  old.close();
  assert.equal(tenantDb('base-antigua').prepare('SELECT role FROM admins').get().role, 'owner');
  closeTenant('base-antigua');
});

test('Mercado Pago: "Probar conexión" sirve con el token recién escrito, sin guardarlo', async () => {
  const H = 'cabanasconguillio.com';
  const l = await req(H, 'POST', '/api/admin/login', { body: { email: 'admin@conguillio.test', password: PW } });
  const s = { cookie: l.headers['set-cookie'][0].split(';')[0], csrf: l.json.csrf };
  const probar = (token) => req(H, 'POST', '/api/admin/payments/test-mp', { ...s, body: { token } });
  const realFetch = global.fetch;
  const seen = [];
  let reply = () => new Response(JSON.stringify({ nickname: 'JOEL', site_id: 'MLC' }));
  global.fetch = async (url, o) => { seen.push(o.headers.Authorization); return reply(); };
  try {
    assert.match((await probar('')).json.error, /Pega primero/);
    assert.match((await probar('cualquier-cosa')).json.error, /^Access Token de Mercado Pago inválido/);
    assert.equal(seen.length, 0, 'no se llama a Mercado Pago sin un token con buen formato');
    const tk = 'APP_USR-1234567890123456-abcdef';
    const ok = await probar(tk);
    assert.deepEqual([ok.status, ok.json.account, ok.json.chile], [200, 'JOEL', true]);
    assert.deepEqual(seen, [`Bearer ${tk}`]);
    assert.equal((await req(H, 'GET', '/api/admin/payments', { cookie: s.cookie })).json.mercadopago.token, '', 'probar no guarda');
    reply = () => new Response(JSON.stringify({ message: 'At least one policy returned UNAUTHORIZED.' }), { status: 403 });
    assert.match((await probar(tk)).json.error, /no reconoce este Access Token/);
    reply = () => { throw new TypeError('fetch failed'); };
    assert.equal((await probar(tk)).status, 502);
  } finally { global.fetch = realFetch; }
});

test('Mercado Pago: la cartola lleva el nombre de cada alojamiento (máx. 13 caracteres)', async () => {
  const mercadopago = require('../src/mercadopago');
  const { setSecret } = require('../src/secrets');
  const cases = { 'Cabañas Conguillío': 'CONGUILLIO', 'Canto de Robles': 'CANTODEROBLES', 'Hostal Demo': 'HOSTAL DEMO', Cabañas: 'CABANAS', 'Un nombre larguísimo de alojamiento': 'UNNOMBRELARGU' };
  for (const [name, want] of Object.entries(cases)) assert.equal(mercadopago.statementName(name), want);

  const realFetch = global.fetch;
  const sent = [];
  global.fetch = async (url, o) => { sent.push(JSON.parse(o.body).statement_descriptor); return new Response(JSON.stringify({ init_point: 'https://mp.test/pagar' })); };
  try {
    for (const slug of ['conguillio', 'demo']) {
      await runWithTenant(platform.getTenantBySlug(slug), async () => {
        setSecret('mp_access_token', 'APP_USR-1234567890123456-abcdef');
        await mercadopago.createPreference({ code: 'X1', nights: 1, total: 1000, guest_name: 'Ana', guest_email: 'ana@demo.test', expires_at: new Date().toISOString() }, 'Pieza', 'https://demo.test');
        setSecret('mp_access_token', '');
      });
    }
  } finally { global.fetch = realFetch; }
  assert.deepEqual(sent, ['CONGUILLIO', 'HOSTAL DEMO']);
});

test('guía del huésped: sólo en el sitio que la tiene, y sólo con la reserva pagada', async () => {
  const mail = require('../src/mail');
  const add = (slug, token) => runWithTenant(platform.getTenantBySlug(slug), () => {
    const cabin = db.prepare('SELECT id FROM cabins LIMIT 1').get().id;
    return Number(db.prepare(`INSERT INTO bookings (code, public_token, cabin_id, check_in, check_out, nights, guests, guest_name, guest_email, guest_phone, lodging_total, extras_total, total, status, payment_method, source)
      VALUES (?, ?, ?, '2031-03-01', '2031-03-03', 2, 2, 'Ana Soto', 'ana@demo.test', '+56 9 1111 2222', 1000, 0, 1000, 'paid', 'transfer', 'web')`).run('GUIA' + slug.slice(0, 4).toUpperCase(), token, cabin).lastInsertRowid);
  });
  const HC = platform.domainsOf('conguillio').map((d) => d.domain || d)[0];
  const [tc, td] = ['guiaconguillio_0123456789', 'guiademo_012345678901234'];
  const idC = add('conguillio', tc); const idD = add('demo', td);

  const page = await req(HC, 'GET', '/guia-del-huesped');
  assert.equal(page.status, 200);
  assert.equal(page.headers['x-robots-tag'], 'noindex');
  assert.doesNotMatch(page.text, /\{\{/);
  assert.doesNotMatch((await req(HC, 'GET', '/sitemap.xml')).text, /guia-del-huesped/);
  assert.equal((await req('hostaldemo.cl', 'GET', '/guia-del-huesped')).status, 404);

  assert.equal((await req(HC, 'GET', '/api/bookings/result/' + tc)).json.guideUrl, '/guia-del-huesped');
  assert.equal((await req('hostaldemo.cl', 'GET', '/api/bookings/result/' + td)).json.guideUrl, null);
  const l = await req(HC, 'POST', '/api/admin/login', { body: { email: 'admin@conguillio.test', password: PW } });
  const cookie = l.headers['set-cookie'][0].split(';')[0];
  assert.match((await req(HC, 'GET', '/api/admin/bookings/' + idC, { cookie })).json.guideUrl, /^http.*\/guia-del-huesped$/);
  assert.equal('guideUrl' in (await req('hostaldemo.cl', 'GET', '/api/admin/bookings/' + idD, { cookie: (await loginDemo()).cookie })).json, false);
  runWithTenant(platform.getTenantBySlug('conguillio'), () => db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(idC));
  assert.equal((await req(HC, 'GET', '/api/bookings/result/' + tc)).json.guideUrl, null);

  runWithTenant(platform.getTenantBySlug('conguillio'), () => {
    assert.match(mail.guideBlock('https://x.test'), /href="https:\/\/x\.test\/guia-del-huesped"[\s\S]*/);
    assert.match(mail.guideBlock('https://x.test'), /toallas/);
  });
  runWithTenant(platform.getTenantBySlug('demo'), () => assert.equal(mail.guideBlock('https://x.test'), ''));
  runWithTenant(platform.getTenantBySlug('conguillio'), () => db.prepare('DELETE FROM bookings WHERE id = ?').run(idC));
  runWithTenant(platform.getTenantBySlug('demo'), () => db.prepare('DELETE FROM bookings WHERE id = ?').run(idD));
});
