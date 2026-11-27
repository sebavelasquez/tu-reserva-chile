'use strict';
// Gestión de clientes de la plataforma (hasta que exista el panel superadmin, F4).
//   npm run tenant -- list
//   npm run tenant -- create <slug> "<Nombre del alojamiento>"
//   npm run tenant -- add-domain <slug> <dominio> [--primary]
//   npm run tenant -- remove-domain <dominio>
//   npm run tenant -- suspend <slug> | activate <slug>
const platform = require('../src/platform');
const { runWithTenant } = require('../src/tenancy');
const { seed } = require('../src/seed');
const config = require('../src/config');

const [cmd, a, b, flag] = process.argv.slice(2);
try {
  platform.bootstrap();
  switch (cmd) {
    case 'list':
      for (const t of platform.listTenants()) {
        const doms = platform.domainsOf(t.slug).map((d) => d.domain + (d.primary ? ' (principal)' : '')).join(', ');
        console.log(`${t.slug.padEnd(20)} ${t.status.padEnd(10)} ${t.name}\n${' '.repeat(32)}dominios: ${doms || '—'} · ${t.slug}.${config.platformDomain}`);
      }
      break;
    case 'create': {
      if (!a || !b) throw new Error('Uso: create <slug> "<Nombre>"');
      const t = platform.createTenant(a, b);
      runWithTenant(t, seed);
      console.log(`Cliente creado: ${t.name} (${t.slug}).\n  Pruebas locales: http://${t.slug}.localhost:${config.port}\n  Subdominio:      https://${t.slug}.${config.platformDomain}\n  Siguiente paso:  npm run create-admin -- ${t.slug} <email> <contraseña>`);
      break;
    }
    case 'add-domain':
      platform.addDomain(a, b, flag === '--primary');
      console.log(`Dominio ${b} asignado a ${a}.`);
      break;
    case 'remove-domain':
      platform.removeDomain(a);
      console.log(`Dominio ${a} eliminado.`);
      break;
    case 'suspend':
    case 'activate':
      platform.setStatus(a, cmd === 'suspend' ? 'suspended' : 'active');
      console.log(`${a}: ${cmd === 'suspend' ? 'suspendido' : 'activo'}.`);
      break;
    default:
      console.log('Comandos: list | create <slug> "<Nombre>" | add-domain <slug> <dominio> [--primary] | remove-domain <dominio> | suspend <slug> | activate <slug>');
  }
} catch (e) {
  console.error('Error:', e.message);
  process.exit(1);
}
