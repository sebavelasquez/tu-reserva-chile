'use strict';
// Panel superadmin: 2FA obligatorio, gestión de clientes y aislamiento.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trc-super-'));
process.env.DATA_DIR = tmp;
process.env.ADMIN_EMAIL = '';
process.env.TENANT_MODE = 'multi';

const { createApp } = require('../server');
const { createSuperadmin } = require('../src/superadmin');
const totp = require('../src/totp');
const { closeAll } = require('../src/db');

let server; let port;
const PW = 'Super-Clave-Prueba-123';
const PLAT = 'tureservachile.cl';
let cookie = ''; let csrf = ''; let secret = '';

function req(host, method, p, { body, raw } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: {
      Host: host, Accept: 'application/json', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
      ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}),
    } }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const sc = res.headers['set-cookie'];
        if (sc) cookie = sc[0].split(';')[0];
        let json = null; try { json = JSON.parse(buf.toString()); } catch { /* */ }
        resolve({ status: res.statusCode, json, buf, text: raw ? '' : buf.toString() });
      });
    });
    r.on('error', reject); if (data) r.write(data); r.end();
  });
}

before(async () => {
  const app = createApp();
  await createSuperadmin('yo@tureservachile.test', PW);
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  port = server.address().port;
});
after(() => { server && server.close(); closeAll(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* */ } });

test('primer ingreso exige activar 2FA; luego el código es obligatorio y no se puede reutilizar', async () => {
  const bad = await req(PLAT, 'POST', '/api/super/login', { body: { email: 'yo@tureservachile.test', password: 'mala' } });
  assert.equal(bad.status, 401);
  const l1 = await req(PLAT, 'POST', '/api/super/login', { body: { email: 'yo@tureservachile.test', password: PW } });
  assert.equal(l1.json.enroll, true);
  csrf = l1.json.csrf;
  assert.equal((await req(PLAT, 'GET', '/api/super/tenants')).status, 401, 'sin 2FA no hay acceso');
  const st = await req(PLAT, 'POST', '/api/super/2fa/start', { body: {} });
  secret = st.json.secret;
  assert.match(st.json.otpauth, /^otpauth:\/\/totp\//);
  assert.match(st.json.qr, /^data:image\/png;base64,/);
  assert.equal((await req(PLAT, 'POST', '/api/super/2fa/confirm', { body: { code: '000000' } })).status, 400);
  const code = totp.codeAt(secret, Math.floor(Date.now() / 30000));
  const ok = await req(PLAT, 'POST', '/api/super/2fa/confirm', { body: { code } });
  assert.equal(ok.status, 200); csrf = ok.json.csrf;
  // nuevo login: sin código → pide código; con el mismo código ya usado → rechazado
  cookie = '';
  const noCode = await req(PLAT, 'POST', '/api/super/login', { body: { email: 'yo@tureservachile.test', password: PW } });
  assert.equal(noCode.status, 401); assert.equal(noCode.json.needCode, true);
  const replay = await req(PLAT, 'POST', '/api/super/login', { body: { email: 'yo@tureservachile.test', password: PW, code } });
  assert.equal(replay.status, 401, 'código reutilizado');
  const next = totp.codeAt(secret, Math.floor(Date.now() / 30000) + 1);
  const good = await req(PLAT, 'POST', '/api/super/login', { body: { email: 'yo@tureservachile.test', password: PW, code: next } });
  assert.equal(good.status, 200); csrf = good.json.csrf;
});

test('el panel superadmin no existe en dominios de clientes', async () => {
  assert.equal((await req('cabanasconguillio.com', 'GET', '/api/super/tenants')).status, 404);
  assert.equal((await req('cabanasconguillio.com', 'GET', '/superadmin')).status, 404);
});

test('crear cliente con dominio, crear su admin, suspender y reactivar', async () => {
  const c = await req(PLAT, 'POST', '/api/super/tenants', { body: { slug: 'loscoihues', name: 'Hostal Los Coihues', domain: 'www.loscoihues.cl' } });
  assert.equal(c.status, 200, c.text);
  assert.equal((await req('www.loscoihues.cl', 'GET', '/api/cabins')).status, 200);
  assert.equal((await req('loscoihues.tureservachile.cl', 'GET', '/api/cabins')).status, 200);
  assert.equal((await req(PLAT, 'POST', '/api/super/tenants', { body: { slug: 'plataforma', name: 'X' } })).status, 400, 'reservado');
  assert.equal((await req(PLAT, 'POST', '/api/super/tenants/loscoihues/domains', { body: { domain: 'cabanasconguillio.com' } })).status, 409, 'dominio de otro cliente');
  const a = await req(PLAT, 'POST', '/api/super/tenants/loscoihues/admin', { body: { email: 'dueno@loscoihues.cl' } });
  assert.equal(a.status, 200);
  const saved = { cookie, csrf }; cookie = ''; csrf = '';
  const login = await req('www.loscoihues.cl', 'POST', '/api/admin/login', { body: { email: 'dueno@loscoihues.cl', password: a.json.tempPassword } });
  assert.equal(login.status, 200, 'la contraseña temporal sirve en el panel del cliente');
  ({ cookie, csrf } = saved);
  await req(PLAT, 'POST', '/api/super/tenants/loscoihues/status', { body: { status: 'suspended' } });
  assert.equal((await req('www.loscoihues.cl', 'GET', '/api/cabins')).status, 503);
  await req(PLAT, 'POST', '/api/super/tenants/loscoihues/status', { body: { status: 'active' } });
  assert.equal((await req('www.loscoihues.cl', 'GET', '/api/cabins')).status, 200);
});

test('respaldo descargable y archivado con confirmación', async () => {
  const ex = await req(PLAT, 'GET', '/api/super/tenants/loscoihues/export', { raw: true });
  assert.equal(ex.status, 200);
  assert.equal(ex.buf.subarray(0, 15).toString(), 'SQLite format 3');
  assert.equal((await req(PLAT, 'POST', '/api/super/tenants/loscoihues/archive', { body: { confirm: 'otro' } })).status, 400);
  assert.equal((await req(PLAT, 'POST', '/api/super/tenants/loscoihues/archive', { body: { confirm: 'loscoihues' } })).status, 200);
  assert.equal((await req('www.loscoihues.cl', 'GET', '/api/cabins')).status, 404);
  assert.ok(fs.readdirSync(path.join(tmp, 'tenants', '_archivados')).some((f) => f.startsWith('loscoihues-')));
});

test('sin CSRF no se puede modificar', async () => {
  const saved = csrf; csrf = '';
  assert.equal((await req(PLAT, 'POST', '/api/super/tenants', { body: { slug: 'xx', name: 'XX' } })).status, 403);
  csrf = saved;
});
