'use strict';
// Cuenta de soporte protegida. Va en su propio archivo para no agotar el límite de peticiones por minuto de isolation.test.js.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trc-soporte-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_EMAIL = '';
process.env.TENANT_MODE = 'multi';

const platform = require('../src/platform');
const { runWithTenant } = require('../src/tenancy');
const { seed } = require('../src/seed');
const { db, closeAll } = require('../src/db');
const { createAdmin } = require('../src/auth');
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

async function loginDemo() {
  const l = await req('hostaldemo.cl', 'POST', '/api/admin/login', { body: { email: 'admin@demo.test', password: PW } });
  return { cookie: l.headers['set-cookie'][0].split(';')[0], csrf: l.json.csrf };
}

test('usuarios: la cuenta de soporte protegida no se puede tocar y recupera el acceso', async () => {
  const { ensureSupportAccount } = require('../src/auth');
  const H = 'hostaldemo.cl';
  const tenant = platform.getTenantBySlug('demo');
  const boot = (email, pw) => runWithTenant(tenant, () => ensureSupportAccount(email, pw));
  const login = async (email, password) => {
    const l = await req(H, 'POST', '/api/admin/login', { body: { email, password } });
    return { status: l.status, json: l.json, s: l.status === 200 ? { cookie: l.headers['set-cookie'][0].split(';')[0], csrf: l.json.csrf } : null };
  };
  const post = (s, p, body) => req(H, 'POST', '/api/admin' + p, { ...s, body });
  const S = 'soporte@plataforma.test'; const P1 = 'Clave-Soporte-Uno-1'; const P2 = 'Clave-Soporte-Dos-2'; const OWN = 'Clave-Propia-Tres-3';
  const owner = await loginDemo();

  await assert.rejects(boot(S, 'corta'), /SUPPORT_PASSWORD/);
  await boot(S, P1);
  let sup = await login(S, P1);
  assert.equal(sup.json.role, 'support');
  assert.equal(sup.json.protected, true);

  // El dueño la ve, pero no puede eliminarla, cambiarle el tipo ni la contraseña
  const list = (await req(H, 'GET', '/api/admin/users', owner)).json;
  const row = list.find((u) => u.email === S);
  assert.equal(row.protected, 1);
  assert.ok(list.every((u) => !('env_hash' in u) && !('password_hash' in u)));
  for (const a of ['role', 'reset', 'delete']) assert.equal((await post(owner, `/users/${row.id}/${a}`, { role: 'support', current: PW })).status, 403, a);

  // Ayuda con contraseñas, pero no con pagos, reembolsos, altas, tipos ni bajas
  const made = (await post(owner, '/users', { email: 'dueno2@demo.test', role: 'owner', current: PW })).json;
  const target = (await req(H, 'GET', '/api/admin/users', sup.s)).json.find((u) => u.email === 'dueno2@demo.test').id;
  assert.equal((await req(H, 'GET', '/api/admin/payments', sup.s)).status, 403);
  for (const p of ['/bookings/1/refund', '/users', `/users/${target}/role`, `/users/${target}/delete`]) {
    assert.equal((await post(sup.s, p, { email: 'x@demo.test', role: 'owner', amount: 1, current: P1 })).status, 403, p);
  }
  assert.equal((await post(sup.s, `/users/${target}/reset`, { current: 'mala' })).status, 400);
  const reset = await post(sup.s, `/users/${target}/reset`, { current: P1 });
  assert.equal(reset.status, 200);
  assert.equal((await login('dueno2@demo.test', made.tempPassword)).status, 401);
  assert.equal((await login('dueno2@demo.test', reset.json.tempPassword)).status, 200);
  assert.equal((await post(sup.s, '/email', { current: P1, email: 'otro@plataforma.test' })).status, 400);

  // Un reinicio normal respeta la contraseña propia; una variable distinta recupera el acceso
  assert.equal((await post(sup.s, '/password', { current: P1, next: OWN })).status, 200);
  await boot(S, P1);
  sup = await login(S, OWN);
  assert.equal(sup.status, 200);
  await boot(S, P2);
  assert.equal((await req(H, 'GET', '/api/admin/users', sup.s)).status, 401);
  assert.equal((await login(S, OWN)).status, 401);
  assert.equal((await login(S, P2)).status, 200);

  // Fin del servicio: sin SUPPORT_EMAIL se quita la protección y el dueño puede eliminarla
  await boot('', '');
  assert.equal((await post(owner, `/users/${row.id}/delete`, { current: PW })).status, 200);
  await post(owner, `/users/${target}/delete`, { current: PW });

  // Si es la única cuenta con acceso total, se protege sin dejar el sitio sin Dueño
  await runWithTenant(tenant, async () => {
    const others = db.prepare("SELECT id FROM admins WHERE role = 'owner'").all();
    const me = db.prepare("SELECT id, email, password_hash FROM admins WHERE email = 'admin@demo.test'").get();
    others.filter((o) => o.id !== me.id).forEach((o) => db.prepare("UPDATE admins SET role = 'support' WHERE id = ?").run(o.id));
    await ensureSupportAccount(me.email, P1);
    assert.deepEqual({ ...db.prepare('SELECT role, protected FROM admins WHERE id = ?').get(me.id) }, { role: 'owner', protected: 1 });
    await ensureSupportAccount('', '');
    db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(me.password_hash, me.id);
    others.forEach((o) => db.prepare("UPDATE admins SET role = 'owner' WHERE id = ?").run(o.id));
  });
});
