'use strict';
// Uso: npm run create-admin -- <cliente> <email> "<Contraseña-Segura-123>"
// Crea el administrador del panel de ESE cliente (o cambia su contraseña si ya existe).
const platform = require('../src/platform');
const { runWithTenant } = require('../src/tenancy');
const { seed } = require('../src/seed');
const { createAdmin } = require('../src/auth');

const [slug, email, password] = process.argv.slice(2);
if (!slug || !email || !password) {
  console.error('Uso: npm run create-admin -- <cliente> <email> <contraseña>');
  process.exit(1);
}
const tenant = platform.getTenantBySlug(slug);
if (!tenant) { console.error(`No existe el cliente "${slug}". Créalo con: npm run tenant -- create ${slug} "Nombre"`); process.exit(1); }
runWithTenant(tenant, async () => {
  seed();
  await createAdmin(email, password);
  console.log(`Administrador listo para ${tenant.name}: ${email}`);
}).catch((e) => { console.error('Error:', e.message); process.exit(1); });
