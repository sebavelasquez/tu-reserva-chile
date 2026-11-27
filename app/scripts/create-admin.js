'use strict';
// Uso: npm run create-admin -- email@dominio.cl "Contraseña-Segura-123"
// Crea el administrador o actualiza su contraseña si ya existe.
const { createAdmin } = require('../src/auth');

const [email, password] = process.argv.slice(2);
if (!email || !password) {
  console.error('Uso: npm run create-admin -- <email> <contraseña>');
  process.exit(1);
}
createAdmin(email, password)
  .then(() => console.log(`Administrador listo: ${email}`))
  .catch((e) => { console.error('Error:', e.message); process.exit(1); });
