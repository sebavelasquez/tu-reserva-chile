'use strict';
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const config = require('./src/config');
const platform = require('./src/platform');
const { runWithTenant } = require('./src/tenancy');
const { seed } = require('./src/seed');
const { FORM_ACTION_HOSTS } = require('./src/webpay');
const core = require('./src/booking-core');
const { createAdmin } = require('./src/auth');
const { db } = require('./src/db');

const BASE_THEME = path.join(__dirname, 'themes', 'base');
const PLATFORM_THEME = path.join(__dirname, 'themes', 'platform');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Preparación de cada cliente (esquema + datos iniciales), una vez por proceso ----------
const ready = new Set();
function ensureReady(tenant) {
  if (ready.has(tenant.slug)) return;
  runWithTenant(tenant, seed);
  ready.add(tenant.slug);
}

// ---------- Vistas: tenants/<slug>/views reemplaza a themes/base/views (diseño a medida) ----------
const viewCache = new Map();
function readView(tenant, name) {
  const key = `${tenant ? tenant.slug : '-'}:${name}`;
  if (config.isProd && viewCache.has(key)) return viewCache.get(key);
  const custom = tenant && path.join(tenant.siteDir, 'views', name);
  const file = custom && fs.existsSync(custom) ? custom : path.join(BASE_THEME, 'views', name);
  const html = fs.readFileSync(file, 'utf8');
  viewCache.set(key, html);
  return html;
}

function render(req, res, view, vars = {}) {
  let html = readView(req.tenant, view).replace(/{{>\s*(\w+)\s*}}/g, (_, p) => readView(req.tenant, `partials/${p}.html`));
  const all = { canonical: req.siteUrl, siteName: req.tenant ? req.tenant.name : config.platformName, ...vars };
  html = html.replace(/{{(\w+)}}/g, (_, k) => esc(all[k] ?? ''));
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(html);
}

// Páginas del tema base. (F2: títulos y textos pasarán a ser editables por cliente.)
const PAGES = {
  '/': ['index.html', 'Cabañas y Domos con Tinaja junto al Parque Nacional Conguillío', 'Cabañas y domos con tinaja privada en Melipeuco, a 7 km del Parque Nacional Conguillío. Reserva online.', 'inicio'],
  '/sobre-mi': ['sobre-mi.html', 'Sobre mí · Joel', 'Soy Joel, profesor y anfitrión de Cabañas Conguillío, en el corazón de la Reserva de la Biósfera Araucarias.', 'sobre-mi'],
  '/cabanas': ['cabanas.html', 'Cabañas y Domos', 'Conoce nuestras cabañas y domos rodeados de bosque nativo, con tinaja privada opcional.', 'cabanas'],
  '/que-hacer': ['que-hacer.html', 'Qué hacer en Conguillío y Melipeuco', 'Parque Nacional Conguillío, Salto Truful-Truful, volcán Llaima, China Muerta, Sollipulli y más.', 'que-hacer'],
  '/contacto': ['contacto.html', 'Contacto', 'Escríbenos por WhatsApp, email o el formulario.', 'contacto'],
  '/reservar': ['reservar.html', 'Reservar', 'Elige fechas, alojamiento y extras, y paga de forma segura.', 'reservar'],
  '/reserva/resultado': ['resultado.html', 'Estado de tu reserva', '', 'reservar'],
  '/condiciones': ['condiciones.html', 'Condiciones de reserva', 'Condiciones de reserva, pago y cancelación.', ''],
};

function createApp() {
  platform.bootstrap();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // ---------- Cabeceras de seguridad ----------
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:'],
        mediaSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameSrc: ['https://www.google.com'],
        formAction: ["'self'", ...FORM_ACTION_HOSTS],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        ...(config.isProd ? { upgradeInsecureRequests: [] } : {}),
      },
    },
    strictTransportSecurity: config.isProd ? { maxAge: 31536000, includeSubDomains: false } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    crossOriginEmbedderPolicy: false,
  }));
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    next();
  });
  app.use(cookieParser());

  // ---------- ¿Qué cliente es? (por dominio) ----------
  app.use((req, res, next) => {
    const r = platform.resolveHost(req.get('host'));
    req.siteUrl = config.tenantMode === 'single' ? config.baseUrl : `${req.protocol}://${req.get('host')}`;
    if (!r) return res.status(404).type('text').send('Sitio no encontrado.');
    if (r.type === 'platform') { req.isPlatform = true; return next(); }
    if (r.tenant.status !== 'active') return res.status(503).type('text').send('Este sitio no está disponible temporalmente.');
    req.tenant = r.tenant;
    ensureReady(r.tenant);
    next();
  });

  // ---------- Sitio de la plataforma (tureservachile.cl) ----------
  app.use((req, res, next) => {
    if (!req.isPlatform) return next();
    if (req.path === '/' || req.path === '/index.html') {
      res.set('Cache-Control', 'no-cache');
      return res.type('html').send(fs.readFileSync(path.join(PLATFORM_THEME, 'index.html'), 'utf8'));
    }
    return express.static(path.join(PLATFORM_THEME, 'public'), { index: false, dotfiles: 'deny' })(req, res, () => res.status(404).type('text').send('No encontrado'));
  });

  // ---------- Cuerpos de las peticiones (antes de fijar el contexto) ----------
  app.use('/api/webpay/return', express.urlencoded({ extended: false, limit: '10kb' }));
  app.use('/api', express.json({ limit: '50kb' }));

  // Desde aquí, todo corre "dentro" del cliente: `db` apunta a su base.
  app.use((req, res, next) => runWithTenant(req.tenant, next));

  // ---------- API ----------
  const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
  app.use('/api', apiLimiter);
  app.use('/api', require('./src/routes/payments')); // retornos Webpay / Mercado Pago
  // Defensa CSRF adicional: las peticiones que modifican datos deben venir del mismo sitio.
  app.use('/api', (req, res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if (origin && origin !== req.siteUrl) return res.status(403).json({ error: 'Origen no permitido' });
    const hasBody = Number(req.get('content-length') || 0) > 0 || !!req.get('transfer-encoding');
    if (hasBody && !req.is('application/json')) return res.status(415).json({ error: 'Se requiere JSON' });
    next();
  });
  app.use('/api/admin', require('./src/routes/admin'));
  app.use('/api', require('./src/routes/public'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));

  // ---------- Páginas ----------
  for (const [route, [view, title, description, nav]] of Object.entries(PAGES)) {
    app.get(route, (req, res) => render(req, res, view, { title, description, nav, canonical: req.siteUrl + route }));
  }
  app.get('/cabanas/:slug', (req, res, next) => {
    const c = core.getCabinBySlug(String(req.params.slug));
    if (!c || !c.active) return next();
    render(req, res, 'cabana.html', {
      title: c.name, description: `${c.name}: ${c.tagline}. Hasta ${c.capacity} personas. Reserva online.`,
      nav: 'cabanas', slug: c.slug, ogImage: c.images[0] || '', canonical: `${req.siteUrl}/cabanas/${c.slug}`,
    });
  });
  app.get('/admin', (req, res) => {
    res.set('X-Robots-Tag', 'noindex, nofollow');
    render(req, res, 'admin.html', { title: 'Panel de administración' });
  });

  // ---------- Archivos estáticos: primero los del cliente, luego los del tema base ----------
  const staticOpts = {
    dotfiles: 'deny', index: false, redirect: false,
    setHeaders(res, filePath) {
      if (/[\\/]media[\\/]/.test(filePath)) res.set('Cache-Control', 'public, max-age=2592000');
      else res.set('Cache-Control', config.isProd ? 'public, max-age=3600' : 'no-cache');
    },
  };
  const tenantStatic = new Map();
  app.use((req, res, next) => {
    if (!tenantStatic.has(req.tenant.slug)) tenantStatic.set(req.tenant.slug, express.static(path.join(req.tenant.siteDir, 'public'), staticOpts));
    tenantStatic.get(req.tenant.slug)(req, res, next);
  });
  app.use(express.static(path.join(BASE_THEME, 'public'), staticOpts));

  app.get('/robots.txt', (req, res) => res.type('text').send(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${req.siteUrl}/sitemap.xml\n`));
  app.get('/sitemap.xml', (req, res) => {
    const urls = [...Object.keys(PAGES).filter((p) => !p.startsWith('/reserva/')), ...core.listCabins().map((c) => `/cabanas/${c.slug}`)];
    res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(req.siteUrl + u)}</loc></url>`).join('')}</urlset>`);
  });

  app.use((req, res) => { res.status(404); render(req, res, '404.html', { title: 'Página no encontrada' }); });

  // Nunca exponer detalles internos de errores.
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'Solicitud inválida' });
    console.error('[error]', err);
    if (req.path.startsWith('/api')) return res.status(500).json({ error: 'Error interno. Intenta nuevamente.' });
    res.status(500).send('Error interno');
  });
  return app;
}

/** Limpieza periódica en todos los clientes activos. */
function housekeeping() {
  for (const t of platform.listTenants()) {
    if (t.status !== 'active') continue;
    try {
      ensureReady(t);
      runWithTenant(t, () => {
        core.expirePending();
        db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
      });
    } catch (e) { console.error(`[limpieza] ${t.slug}:`, e.message); }
  }
}

async function start() {
  const app = createApp();
  // Admin inicial (sólo desarrollo / primer arranque) para el cliente por defecto.
  const def = platform.getTenantBySlug(config.defaultTenant);
  if (def) {
    ensureReady(def);
    await runWithTenant(def, async () => {
      const hasAdmin = db.prepare('SELECT COUNT(*) AS n FROM admins').get().n > 0;
      if (!hasAdmin && config.bootstrapAdmin.email && config.bootstrapAdmin.password) {
        await createAdmin(config.bootstrapAdmin.email, config.bootstrapAdmin.password);
        console.log(`[admin] usuario inicial creado en ${def.slug}: ${config.bootstrapAdmin.email}`);
      }
    });
  }
  setInterval(housekeeping, 60 * 1000).unref();
  app.listen(config.port, () => {
    const tenants = platform.listTenants().map((t) => t.slug).join(', ');
    console.log(`${config.platformName} escuchando en el puerto ${config.port} · modo ${config.tenantMode} · clientes: ${tenants} · Webpay: ${config.webpay.environment}`);
  });
}

if (require.main === module) start();
module.exports = { createApp, housekeeping };
