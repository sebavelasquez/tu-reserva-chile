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
const { createAdmin, ensureSupportAccount } = require('./src/auth');
const { db } = require('./src/db');
const { getContent, themeCss } = require('./src/content');
const { siteVars, lodgingJsonLd } = require('./src/site-render');
const { testModeActive } = require('./src/payment-config');
const ical = require('./src/ical');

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
  const settings = core.getSettings();
  const content = getContent();
  const site = siteVars(req.tenant, settings, content);
  let html = readView(req.tenant, view).replace(/{{>\s*(\w+)\s*}}/g, (_, p) => readView(req.tenant, `partials/${p}.html`));
  // Secciones desactivadas en "Mi sitio" se eliminan completas
  html = html.replace(/<!--section:(\w+)-->([\s\S]*?)<!--\/section:\1-->/g, (_, k, inner) => (site.sections[k] === false ? '' : inner));
  const cabins = core.listCabins();
  // Ficha para Google (JSON-LD) sólo en la portada
  const raw = { ...site.raw, jsonLd: view === 'index.html' ? lodgingJsonLd({ siteUrl: req.siteUrl, name: req.tenant.name, settings, content, cabins }) : '' };
  // HTML generado en site-render.js (cada dato ya escapado)
  html = html.replace(/{{{(\w+)}}}/g, (_, k) => raw[k] ?? '');
  // Precio "desde" y noches mínimas de los alojamientos activos (para textos como "Desde $70.000 la noche").
  const priceFrom = cabins.length ? Math.min(...cabins.map((c) => Math.min(c.base_price, c.weekend_price))) : 0;
  const all = {
    priceFrom: priceFrom ? '$' + priceFrom.toLocaleString('es-CL') : '',
    minNights: cabins.length ? String(Math.min(...cabins.map((c) => c.min_nights || 1))) : '1',
    canonical: req.siteUrl, favicon: content.brand.logo || '/favicon.svg', ogImage: content.hero.image || content.brand.logo || '',
    ...site.vars, ...vars,
  };
  // WhatsApp, Facebook, etc. necesitan la dirección completa de la foto para la vista previa
  if (all.ogImage && all.ogImage.startsWith('/')) all.ogImage = req.siteUrl + all.ogImage;
  html = html.replace(/{{(\w+)}}/g, (_, k) => esc(all[k] ?? ''));
  // Aviso visible si algún medio de pago está en modo prueba (los pagos no son reales)
  if (view !== 'admin.html' && testModeActive(settings)) {
    html = html.replace(/<body([^>]*)>/, '<body$1><div class="test-banner" role="note">Sitio en modo de prueba: los pagos no son reales.</div>');
  }
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(html);
}

/** Títulos de página: tenants/<slug>/pages.json (diseño a medida) o generados desde "Mi sitio". */
const pagesCache = new Map();
function tenantPages(tenant) {
  const file = path.join(tenant.siteDir, 'pages.json');
  if (!pagesCache.has(file) || !config.isProd) pagesCache.set(file, fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null);
  return pagesCache.get(file);
}
/**
 * Páginas propias de un diseño a medida, declaradas en pages.json con "view":
 * { "/la-cabana": { "title": "…", "description": "…", "view": "la-cabana.html", "nav": "cabana", "cabin": "slug" } }
 * La vista debe existir en tenants/<slug>/views (no se aceptan rutas fuera de esa carpeta).
 */
const VIEW_RE = /^[a-z0-9-]{1,60}\.html$/;
function customPages(tenant) {
  const all = tenantPages(tenant) || {};
  return Object.fromEntries(Object.entries(all).filter(([route, m]) => m && typeof m.view === 'string' && VIEW_RE.test(m.view)
    && /^\/[a-z0-9-/]{1,80}$/.test(route) && !PAGES[route] && fs.existsSync(path.join(tenant.siteDir, 'views', m.view))));
}
function pageMeta(req, route, fallbackTitle, fallbackDesc) {
  const custom = tenantPages(req.tenant);
  if (custom && custom[route]) return custom[route];
  const c = getContent();
  if (route === '/') return { title: c.seo.home_title || c.brand.tagline || req.tenant.name, description: c.seo.home_description || c.hero.subtitle };
  if (route === '/sobre-nosotros' || route === '/sobre-mi') return { title: c.about.title, description: c.brand.tagline };
  if (route === '/cabanas' || route === '/alojamientos') return { title: c.stays.title, description: c.stays.text };
  if (route === '/que-hacer') return { title: c.explore.title, description: c.explore.text };
  return { title: fallbackTitle, description: fallbackDesc };
}

// Rutas → vista, título/descr. por defecto, ítem activo del menú.
const PAGES = {
  '/': ['index.html', '', '', 'inicio'],
  '/sobre-nosotros': ['sobre.html', 'Sobre nosotros', '', 'sobre-mi'],
  '/sobre-mi': ['sobre.html', 'Sobre mí', '', 'sobre-mi'],
  '/cabanas': ['cabanas.html', 'Alojamientos', '', 'cabanas'],
  '/alojamientos': ['cabanas.html', 'Alojamientos', '', 'cabanas'],
  '/que-hacer': ['que-hacer.html', 'Qué hacer', '', 'que-hacer'],
  '/contacto': ['contacto.html', 'Contacto', 'Escríbenos por WhatsApp, email o el formulario.', 'contacto'],
  '/reservar': ['reservar.html', 'Reservar', 'Elige fechas, alojamiento y extras, y paga de forma segura.', 'reservar'],
  '/reserva/resultado': ['resultado.html', 'Estado de tu reserva', '', 'resultado'],
  '/condiciones': ['condiciones.html', 'Condiciones de reserva', 'Condiciones de reserva, pago y cancelación.', ''],
};
const SITEMAP_SKIP = new Set(['/reserva/resultado', '/sobre-mi', '/alojamientos']);

/** ¿Son el mismo dominio, uno con www y el otro sin? */
const isWwwTwin = (a, b) => a === `www.${b}` || b === `www.${a}`;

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
  // Las páginas públicas de los sitios se pueden mostrar SÓLO dentro de la web de la plataforma
  // (vitrina de ejemplos). Panel admin, API y superadmin siguen sin poder mostrarse en otra página.
  const showcase = [`https://${config.platformDomain}`, `https://www.${config.platformDomain}`, ...(config.isProd ? [] : ['http://localhost:4000'])];
  app.use((req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    const p = req.path;
    if ((req.method === 'GET' || req.method === 'HEAD') && !p.startsWith('/admin') && !p.startsWith('/api') && !p.startsWith('/superadmin')) {
      const csp = res.get('Content-Security-Policy');
      if (csp) res.set('Content-Security-Policy', csp.replace("frame-ancestors 'none'", `frame-ancestors ${showcase.join(' ')}`));
      res.removeHeader('X-Frame-Options');
    }
    next();
  });
  app.use(cookieParser());

  // ---------- ¿Qué cliente es? (por dominio) ----------
  app.use((req, res, next) => {
    const r = platform.resolveHost(req.get('host'));
    // URL del sitio: BASE_URL si es válida (modo single); si no, el dominio de la visita.
    req.siteUrl = config.tenantMode === 'single' && config.baseUrl ? config.baseUrl
      : `${config.isProd ? 'https' : req.protocol}://${req.get('host')}`; // en producción siempre https
    // www ↔ sin www: una sola dirección, la de BASE_URL. Sin esto, desde la otra se ve el sitio pero el
    // control de origen rechaza reservas e inicio de sesión. Otros dominios (el temporal) no se redirigen.
    if (config.tenantMode === 'single' && config.baseUrl && isWwwTwin(platform.normalizeHost(req.get('host')), new URL(config.baseUrl).hostname)) {
      res.set('Cache-Control', 'public, max-age=3600'); // corto: si BASE_URL estaba mal, el navegador no lo recuerda para siempre
      const target = req.originalUrl.startsWith('/') ? req.originalUrl : '/';
      return res.redirect(['GET', 'HEAD'].includes(req.method) ? 301 : 308, config.baseUrl + target);
    }
    if (!r) return res.status(404).type('text').send('Sitio no encontrado.');
    if (r.type === 'platform') { req.isPlatform = true; return next(); }
    if (r.tenant.status !== 'active') return res.status(503).type('text').send('Este sitio no está disponible temporalmente.');
    req.tenant = r.tenant;
    ensureReady(r.tenant);
    next();
  });

  // ---------- Sitio de la plataforma (tureservachile.cl): portada + panel de superadmin ----------
  const platformRouter = express.Router();
  platformRouter.use('/api/super', express.json({ limit: '20kb' }), require('./src/superadmin').router);
  platformRouter.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));
  platformRouter.get('/superadmin', (req, res) => {
    res.set({ 'Cache-Control': 'no-cache', 'X-Robots-Tag': 'noindex, nofollow' });
    res.type('html').send(fs.readFileSync(path.join(PLATFORM_THEME, 'superadmin.html'), 'utf8'));
  });
  platformRouter.get(['/', '/index.html'], (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.type('html').send(fs.readFileSync(path.join(PLATFORM_THEME, 'index.html'), 'utf8'));
  });
  platformRouter.use(express.static(path.join(PLATFORM_THEME, 'public'), { index: false, dotfiles: 'deny' }));
  platformRouter.use(express.static(path.join(BASE_THEME, 'public'), { index: false, dotfiles: 'deny' })); // css/js comunes
  platformRouter.use((req, res) => res.status(404).type('text').send('No encontrado'));
  app.use((req, res, next) => (req.isPlatform ? platformRouter(req, res, next) : next()));

  // ---------- Cuerpos de las peticiones (antes de fijar el contexto) ----------
  app.use('/api/webpay/return', express.urlencoded({ extended: false, limit: '10kb' }));
  app.use('/api/admin/media', express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '6mb' }));
  app.use('/api', express.json({ limit: '200kb' }));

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
    const isUpload = req.path === '/admin/media' && req.is('image/*');
    if (hasBody && !isUpload && !req.is('application/json')) return res.status(415).json({ error: 'Se requiere JSON' });
    next();
  });
  // Estado del servicio (para verificar despliegues): no expone rutas ni datos sensibles.
  app.get('/api/health', (req, res) => {
    let storage = 'ok';
    try { fs.accessSync(config.dataDir, fs.constants.W_OK); db.prepare('SELECT 1').get(); } catch { storage = 'error'; }
    // proxy: sólo cantidades, para calibrar TRUST_PROXY (no se exponen IPs)
    const xffList = String(req.get('x-forwarded-for') || '').split(',').map((x) => x.trim()).filter(Boolean);
    const xff = xffList.length;
    // ¿La app identifica al visitante real? (primer salto del proxy = visitante). Sin exponer IPs.
    const clientIpResolved = xff > 0 && req.ip === xffList[0];
    res.set('Cache-Control', 'no-store').json({ ok: storage === 'ok', storage, uptimeSec: Math.round(process.uptime()), bookings: db.prepare('SELECT COUNT(*) AS n FROM bookings').get().n, host: platform.normalizeHost(req.get('host')), proxy: { forwardedHops: xff, clientIpResolved, protocol: req.protocol, secure: req.secure } });
  });

  app.use('/api/admin', require('./src/routes/admin'));
  app.use('/api', require('./src/routes/public'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));

  // ---------- Redirecciones 301 del sitio anterior (tenants/<slug>/redirects.json) ----------
  // { "/ruta-vieja": "/ruta-nueva", "/prefijo/*": "/destino" }. Sólo destinos internos (evita redirecciones abiertas).
  const redirectCache = new Map();
  function redirectsFor(tenant) {
    if (config.isProd && redirectCache.has(tenant.slug)) return redirectCache.get(tenant.slug);
    const file = path.join(tenant.siteDir, 'redirects.json');
    let map = {};
    try { map = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}; } catch (e) { console.error(`[redirects] ${tenant.slug}:`, e.message); }
    const safe = Object.entries(map).filter(([from, to]) => typeof to === 'string' && /^\/(?!\/)[^\s\\]*$/.test(to) && from.startsWith('/'));
    redirectCache.set(tenant.slug, safe);
    return safe;
  }
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const p = req.path.toLowerCase().replace(/\/+$/, '') || '/';
    for (const [from, to] of redirectsFor(req.tenant)) {
      const f = from.toLowerCase();
      if (f.endsWith('/*') ? (p === f.slice(0, -2) || p.startsWith(f.slice(0, -1))) : p === f) {
        // Se conserva la consulta (?checkIn=…) para no perder las fechas elegidas.
        const q = req.originalUrl.indexOf('?');
        return res.redirect(301, to.includes('?') || q < 0 ? to : to + req.originalUrl.slice(q));
      }
    }
    next();
  });

  // ---------- Páginas ----------
  for (const [route, [view, title, description, nav]] of Object.entries(PAGES)) {
    app.get(route, (req, res) => render(req, res, view, { ...pageMeta(req, route, title, description), nav, canonical: req.siteUrl + route }));
  }
  // Páginas propias del diseño a medida (pages.json con "view")
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const m = customPages(req.tenant)[req.path];
    if (!m) return next();
    if (m.guide) res.set('X-Robots-Tag', 'noindex'); // guía del huésped: no aparece en Google
    const cabin = m.cabin ? core.getCabinBySlug(String(m.cabin)) : null;
    render(req, res, m.view, {
      title: m.title || '', description: m.description || '', nav: m.nav || '', canonical: req.siteUrl + req.path,
      ...(cabin ? { slug: cabin.slug, ogImage: cabin.images[0] || '' } : {}),
    });
  });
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
      // CSS y JS: el navegador pregunta siempre si cambió (respuesta 304 si no). Así una actualización
      // se ve al recargar normal, sin Ctrl+F5.
      else if (/\.(css|js)$/i.test(filePath)) res.set('Cache-Control', 'no-cache');
      else res.set('Cache-Control', config.isProd ? 'public, max-age=86400' : 'no-cache');
    },
  };
  const tenantStatic = new Map();
  app.use((req, res, next) => {
    if (!tenantStatic.has(req.tenant.slug)) tenantStatic.set(req.tenant.slug, express.static(path.join(req.tenant.siteDir, 'public'), staticOpts));
    tenantStatic.get(req.tenant.slug)(req, res, next);
  });
  app.use(express.static(path.join(BASE_THEME, 'public'), staticOpts));

  // Tema del cliente (colores y tipografías de "Mi sitio")
  app.get('/theme.css', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.type('css').send(themeCss(getContent().theme));
  });
  // Fotos subidas desde el panel: DATA_DIR/uploads/<cliente>/
  const uploadStatic = new Map();
  app.use('/uploads', (req, res, next) => {
    const dir = path.join(config.dataDir, 'uploads', req.tenant.slug);
    if (!uploadStatic.has(dir)) uploadStatic.set(dir, express.static(dir, { dotfiles: 'deny', index: false, redirect: false, maxAge: '30d', fallthrough: false }));
    uploadStatic.get(dir)(req, res, (err) => (err ? res.status(404).end() : next()));
  });

  // Calendario iCal de cada alojamiento para Airbnb/Booking: /ical/<alojamiento>-<token>.ics (enlace secreto)
  app.get('/ical/:file', (req, res, next) => {
    const m = /^([a-z0-9-]{1,60})-([A-Za-z0-9_-]{24})\.ics$/.exec(String(req.params.file));
    if (!m) return next();
    const cabin = core.getCabinBySlug(m[1]);
    const row = cabin && db.prepare('SELECT ical_token FROM cabins WHERE id = ?').get(cabin.id);
    const a = Buffer.from(m[2]);
    const b = Buffer.from((row && row.ical_token) || '');
    if (!cabin || a.length !== b.length || !require('node:crypto').timingSafeEqual(a, b)) return res.status(404).type('text').send('No encontrado');
    ical.syncDue(60); // aprovecha la visita de Airbnb/Booking para actualizar (no se espera)
    res.set({ 'Cache-Control': 'no-cache', 'Content-Disposition': `inline; filename="${cabin.slug}.ics"` });
    res.type('text/calendar; charset=utf-8').send(ical.buildIcs(`${cabin.name} · ${req.tenant.name}`, ical.exportRanges(cabin.id), req.get('host')));
  });

  app.get('/robots.txt', (req, res) => res.type('text').send(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${req.siteUrl}/sitemap.xml\n`));
  app.get('/sitemap.xml', (req, res) => {
    const redirected = redirectsFor(req.tenant).map(([from]) => from.toLowerCase());
    const isRedirected = (u) => redirected.some((f) => (f.endsWith('/*') ? u === f.slice(0, -2) || u.startsWith(f.slice(0, -1)) : u === f));
    const urls = [...Object.keys(PAGES).filter((p) => !SITEMAP_SKIP.has(p)), ...Object.entries(customPages(req.tenant)).filter(([, m]) => !m.guide).map(([u]) => u), ...core.listCabins().map((c) => `/cabanas/${c.slug}`)]
      .filter((u) => !isRedirected(u));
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
        ical.syncDue(60).catch(() => {});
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
      // Un error aquí no debe impedir que el sitio abra.
      try {
        const support = await ensureSupportAccount(config.supportAccount.email, config.supportAccount.password);
        if (support) console.log(`[admin] cuenta de soporte protegida en ${def.slug}: ${support}`);
      } catch (e) { console.error('[admin] cuenta de soporte:', e.message); }
    });
  }
  setInterval(housekeeping, 60 * 1000).unref();
  app.listen(config.port, () => {
    const tenants = platform.listTenants().map((t) => t.slug).join(', ');
    console.log(`${config.platformName} escuchando en el puerto ${config.port} · modo ${config.tenantMode} · clientes: ${tenants} · pagos de prueba: ${!config.isProd || config.allowTestPayments ? 'permitidos' : 'bloqueados'}`);
  });
}

// Arranca siempre, salvo cuando lo cargan las pruebas automáticas (node --test).
// Hostinger (LiteSpeed) carga este archivo envuelto, por eso no basta con require.main === module.
if (require.main === module || !process.env.NODE_TEST_CONTEXT) {
  start().catch((e) => { console.error('[inicio] no se pudo iniciar:', e); process.exit(1); });
}
module.exports = { createApp, housekeeping };
