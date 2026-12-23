'use strict';
// "Guía del huésped": página propia de un diseño a medida que se comparte después de reservar.
// Es opcional. Se activa en tenants/<slug>/pages.json agregando "guide" a una página con "view":
//   "/guia-del-huesped": { "title": "…", "view": "guia.html", "guide": ["Aviso importante 1", "Aviso 2"] }
// Los textos de "guide" son los avisos que van en el correo de confirmación. Sin "guide" (como en los
// demás clientes) no aparece ningún enlace en el correo, la confirmación ni el panel.
const fs = require('node:fs');
const path = require('node:path');
const { currentTenant } = require('./tenancy');

/** { path, tips } del cliente actual, o null si no tiene guía. */
function guestGuide() {
  const dir = currentTenant().siteDir;
  try {
    const pages = JSON.parse(fs.readFileSync(path.join(dir, 'pages.json'), 'utf8'));
    const found = Object.entries(pages).find(([route, m]) => /^\/[a-z0-9-]{1,80}$/.test(route) && m && Array.isArray(m.guide)
      && /^[a-z0-9-]{1,60}\.html$/.test(m.view || '') && fs.existsSync(path.join(dir, 'views', m.view)));
    return found ? { path: found[0], tips: found[1].guide.map(String).slice(0, 8) } : null;
  } catch { return null; } // sin pages.json
}

module.exports = { guestGuide };
