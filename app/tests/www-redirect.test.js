'use strict';
// www y sin www: con BASE_URL puesta, todo lleva a una sola dirección (modo single).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trc-www-'));
Object.assign(process.env, {
  NODE_ENV: 'test', DATA_DIR: tmp, TENANT_MODE: 'single', DEFAULT_TENANT: 'conguillio', BASE_URL: 'https://cabanasconguillio.com',
  SECRETS_KEY: Buffer.alloc(32, 7).toString('base64'), ADMIN_EMAIL: '', ADMIN_PASSWORD: '', SUPPORT_EMAIL: '', SMTP_HOST: '',
});
const { createApp } = require('../server');
const { closeAll } = require('../src/db');

let server;
before(async () => { const app = createApp(); await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); }); });
after(() => { server && server.close(); closeAll(); fs.rmSync(tmp, { recursive: true, force: true }); });

const req = (host, urlPath, method = 'GET', headers = {}) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port: server.address().port, method, path: urlPath, headers: { Host: host, ...headers } }, (res) => {
    res.resume(); res.on('end', () => resolve({ status: res.statusCode, location: res.headers.location }));
  });
  r.on('error', reject); r.end();
});

test('www lleva a la dirección principal y conserva la página y sus datos', async () => {
  assert.deepEqual(await req('www.cabanasconguillio.com', '/reservar?checkIn=2027-03-09&guests=2'),
    { status: 301, location: 'https://cabanasconguillio.com/reservar?checkIn=2027-03-09&guests=2' });
  assert.equal((await req('WWW.cabanasconguillio.com:443', '/')).location, 'https://cabanasconguillio.com/');
  assert.deepEqual(await req('www.cabanasconguillio.com', '/api/contact', 'POST'), { status: 308, location: 'https://cabanasconguillio.com/api/contact' });
});

test('la dirección principal y el dominio temporal no se redirigen', async () => {
  for (const host of ['cabanasconguillio.com', 'demo.hostingersite.com', 'www.otro.cl']) assert.equal((await req(host, '/contacto')).status, 200, host);
});

test('la redirección nunca sale del sitio', async () => {
  for (const p of ['//evil.test/x', 'http://evil.test/x', '/\\\\evil.test']) {
    const r = await req('www.cabanasconguillio.com', p);
    assert.equal(new URL(r.location).hostname, 'cabanasconguillio.com', p);
  }
});
