'use strict';
// Crea (o reinicia) un superadmin de la plataforma. Al primer ingreso deberá activar 2FA.
//   npm run superadmin -- <email> "<Contraseña-Segura-123>"
const { createSuperadmin } = require('../src/superadmin');

const [email, password] = process.argv.slice(2);
if (!email || !password) { console.error('Uso: npm run superadmin -- <email> <contraseña>'); process.exit(1); }
createSuperadmin(email, password)
  .then(() => console.log(`Superadmin listo: ${email}. Entra al panel de la plataforma (/superadmin) y activa la verificación en dos pasos.`))
  .catch((e) => { console.error('Error:', e.message); process.exit(1); });
