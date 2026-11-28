'use strict';
// Qué partes de "Mi sitio" sirven para un cliente con diseño a medida.
// - tenants/<slug>/panel.json { "site": ["map", "social", "reviews"] } lo dice explícitamente.
// - Si no existe, se detecta leyendo qué variables usan sus vistas (y las del tema base que siguen en uso).
// Para el tema genérico (sin diseño a medida) se muestra todo (null).
const fs = require('node:fs');
const path = require('node:path');

const BASE_VIEWS = path.join(__dirname, '..', 'themes', 'base', 'views');
const SITE_KEYS = ['tagline', 'logo', 'colors', 'fonts', 'hero', 'intro', 'about', 'stays', 'explore', 'quote', 'location', 'map', 'social', 'reviews', 'seo'];
const SECTION_KEYS = ['intro', 'stays', 'promo', 'explore', 'quote', 'location', 'reviews'];
// Variable de plantilla → parte de Mi sitio que la alimenta.
const VAR_RULES = [
  [/^(tagline)$/, 'tagline'], [/^(brandMark|footerLogo)$/, 'logo'], [/^fonts(Link|Href)$/, 'fonts'],
  [/^(heroEyebrow|heroTitle|heroSubtitle|heroMedia|contactHeroImage)$/, 'hero'], [/^intro/, 'intro'], [/^(about|hostName)/, 'about'],
  [/^stays/, 'stays'], [/^explore/, 'explore'], [/^quote/, 'quote'], [/^location/, 'location'], [/^map/, 'map'],
  [/^socials$/, 'social'], [/^reviews/, 'reviews'],
];
// Vista del tema base → ruta pública (para saber si el cliente la redirige y ya no se usa).
const BASE_ROUTES = { 'index.html': '/', 'cabanas.html': '/cabanas', 'cabana.html': '/cabanas/*', 'sobre.html': '/sobre-nosotros', 'que-hacer.html': '/que-hacer', 'contacto.html': '/contacto', 'condiciones.html': '/condiciones' };

const readJson = (file) => { try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null; } catch { return null; } };
const htmlFiles = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.html')) : []);

/** Archivos de plantilla que realmente se usan para este cliente. */
function usedTemplates(siteDir) {
  const own = path.join(siteDir, 'views');
  const redirects = readJson(path.join(siteDir, 'redirects.json')) || {};
  const files = [];
  for (const sub of ['', 'partials']) {
    const ownSet = new Set(htmlFiles(path.join(own, sub)));
    ownSet.forEach((f) => files.push(path.join(own, sub, f)));
    for (const f of htmlFiles(path.join(BASE_VIEWS, sub))) {
      if (ownSet.has(f)) continue;
      const route = sub ? null : BASE_ROUTES[f];
      if (route && Object.prototype.hasOwnProperty.call(redirects, route)) continue;
      files.push(path.join(BASE_VIEWS, sub, f));
    }
  }
  return files.map((f) => fs.readFileSync(f, 'utf8'));
}

/** null = se puede editar todo. Si no: { keys: [...], sections: [...] }. */
function editableSite(tenant) {
  if (!fs.existsSync(path.join(tenant.siteDir, 'views'))) return null;
  const html = usedTemplates(tenant.siteDir).join('\n');
  const sections = SECTION_KEYS.filter((k) => html.includes(`<!--section:${k}-->`));
  const declared = readJson(path.join(tenant.siteDir, 'panel.json'));
  if (declared && Array.isArray(declared.site)) return { keys: declared.site.filter((k) => SITE_KEYS.includes(k)), sections };
  const keys = new Set();
  for (const m of html.matchAll(/\{\{\{?\s*([A-Za-z]+)/g)) {
    for (const [re, key] of VAR_RULES) if (re.test(m[1])) keys.add(key);
  }
  if (html.includes('/theme.css')) keys.add('colors');
  const pages = readJson(path.join(tenant.siteDir, 'pages.json')) || {};
  if (!pages['/']) keys.add('seo');
  return { keys: SITE_KEYS.filter((k) => keys.has(k)), sections };
}

module.exports = { editableSite, SITE_KEYS };
