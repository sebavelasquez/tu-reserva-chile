'use strict';
// Correos: se arman con el código real y un transporte falso (no se envía nada).
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'trc-mail-'));
Object.assign(process.env, { DATA_DIR: tmp, ADMIN_EMAIL: '', SUPPORT_EMAIL: '', OWNER_EMAIL: '', TENANT_MODE: 'multi', SMTP_HOST: 'smtp.test', SMTP_PORT: '465', SMTP_SECURE: 'false', SMTP_USER: 'u', SMTP_PASS: 'p' });
const sent = [];
let options; let failWith = null;
require('nodemailer').createTransport = (o) => { options = o; return { sendMail: async (m) => { if (failWith) throw Object.assign(new Error('x'), { code: failWith }); sent.push(m); } }; };

const platform = require('../src/platform');
const { runWithTenant } = require('../src/tenancy');
const { seed } = require('../src/seed');
const { db, closeAll } = require('../src/db');
const core = require('../src/booking-core');
const mail = require('../src/mail');
const { getContent } = require('../src/content');

after(() => { closeAll(); fs.rmSync(tmp, { recursive: true, force: true }); });

const booking = {
  code: 'CC-TEST', guest_name: 'Ana & Luis', guest_email: 'ana@example.com', guest_phone: '+56 9 1234 5678', guest_country: 'Chile', guests: 2,
  check_in: '2027-03-09', check_out: '2027-03-10', nights: 1, lodging_total: 90000, total: 125000, payment_method: 'transfer', expires_at: '2027-03-01T15:00:00Z',
};
const extras = [{ name: 'Tinaja privada', qty: 1, total: 35000 }];

test('correos: fechas legibles, medio de pago, detalle, botón de WhatsApp y logo', async () => {
  platform.bootstrap();
  await runWithTenant(platform.getTenantBySlug('conguillio'), async () => {
    seed();
    const s = core.getSettings();
    await mail.sendTransferInstructions(booking, 'Cabaña Amaro', s, extras);
    await mail.sendBookingConfirmation(booking, 'Cabaña Amaro', extras, s, 'https://x.test');
    const [guest, , , ownerPaid] = sent;
    for (const m of sent) {
      assert.match(m.html, /martes 9 de marzo de 2027/);
      assert.doesNotMatch(m.html, /2027-03-/);
      assert.match(m.html, /\(1 noche\)/);
      assert.match(m.html, /src="cid:logo"/);
      assert.equal(m.attachments[0].cid, 'logo');
      assert.ok(fs.existsSync(m.attachments[0].path));
    }
    assert.match(guest.html, /Total a transferir[\s\S]*\$125\.000/);
    assert.ok(guest.html.includes(`https://wa.me/${s.whatsapp}?text=${encodeURIComponent('Hola, soy Ana & Luis. Te envío el comprobante de la reserva CC-TEST.')}`));
    assert.match(ownerPaid.html, /Pago: Transferencia bancaria/);
  });
});

test('correos: el puerto 465 siempre va cifrado y los fallos dicen qué revisar', async () => {
  assert.equal(options.secure, true);
  assert.ok(options.greetingTimeout <= 10000);
  await runWithTenant(platform.getTenantBySlug('conguillio'), async () => {
    for (const [code, re] of [['EAUTH', /SMTP_PASS/], ['ETIMEDOUT', /SMTP_PORT/], ['EENVELOPE', /MAIL_FROM/]]) {
      failWith = code;
      const r = await mail.sendTest(core.getSettings(), core.getSettings().email);
      assert.equal(r.ok, false);
      assert.match(r.error, re);
    }
    failWith = null;
  });
});

test('correo de prueba: sólo sale hacia la dirección confirmada en el panel', async () => {
  await runWithTenant(platform.getTenantBySlug('conguillio'), async () => {
    const s = core.getSettings();
    sent.length = 0;
    assert.deepEqual(mail.testRecipient(s), { to: s.email, redirected: false });
    assert.ok(mail.testRecipient({ ...s, email: '' }).error);
    for (const other of [undefined, '', 'otra@example.com']) assert.equal((await mail.sendTest(s, other)).ok, false);
    assert.equal(sent.length, 0);
    assert.equal((await mail.sendTest(s, s.email)).ok, true);
    assert.equal(sent[0].to, s.email);
  });
});

test('correos: sin logo utilizable queda sólo el nombre; nunca se adjunta algo de fuera', async () => {
  await runWithTenant(platform.getTenantBySlug('conguillio'), async () => {
    const c = getContent();
    for (const logo of ['', '/media/mercado-pago.svg', '/media/../../seed.js', '/media/../../../../x.png', 'https://otro.test/logo.png']) {
      sent.length = 0;
      db.prepare("INSERT INTO content (key, value) VALUES ('site', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify({ ...c, brand: { ...c.brand, logo } }));
      await mail.sendTest(core.getSettings(), core.getSettings().email);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].attachments, undefined, logo);
      assert.doesNotMatch(sent[0].html, /cid:logo/);
      assert.match(sent[0].html, /Cabañas Conguillío/);
    }
  });
});
