'use strict';
const path = require('node:path');
const fs = require('node:fs');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const config = require('./src/config');
const { seed } = require('./src/seed');
const { FORM_ACTION_HOSTS } = require('./src/webpay');
const core = require('./src/booking-core');
const { createAdmin } = require('./src/auth');
const { db } = require('./src/db');

seed();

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
  strictTransportSecurity: config.isProd ? { maxAge: 31536000, includeSubDomains: true } : false,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  crossOriginEmbedderPolicy: false,
}));
app.use((req, res, next) => {
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  next();
});

app.use(cookieParser());

// ---------- API ----------
const apiLimiter = rateLimit({ windowMs: 60 * 1000, limit: 120, standardHeaders: 'draft-7', legacyHeaders: false });
app.use('/api', require('./src/routes/payments')); // retornos Webpay / Mercado Pago (form-urlencoded / webhooks)
app.use('/api', apiLimiter, express.json({ limit: '50kb' }));
// Defensa CSRF adicional: las peticiones que modifican datos deben venir de nuestro origen.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin && origin !== config.baseUrl && origin !== `${req.protocol}://${req.get('host')}`) {
    return res.status(403).json({ error: 'Origen no permitido' });
  }
  const hasBody = Number(req.get('content-length') || 0) > 0 || !!req.get('transfer-encoding');
  if (hasBody && !req.is('application/json')) return res.status(415).json({ error: 'Se requiere JSON' });
  next();
});
app.use('/api/admin', require('./src/routes/admin'));
app.use('/api', require('./src/routes/public'));
app.use('/api', (req, res) => res.status(404).json({ error: 'No encontrado' }));

// ---------- Páginas (plantillas con header/footer compartidos) ----------
const VIEWS = path.join(__dirname, 'views');
const cache = new Map();
const readView = (name) => {
  if (config.isProd && cache.has(name)) return cache.get(name);
  const html = fs.readFileSync(path.join(VIEWS, name), 'utf8');
  cache.set(name, html);
  return html;
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render(res, view, vars = {}) {
  let html = readView(view)
    .replace(/{{>\s*(\w+)\s*}}/g, (_, p) => readView(`partials/${p}.html`));
  const all = { canonical: config.baseUrl, ...vars };
  html = html.replace(/{{(\w+)}}/g, (_, k) => esc(all[k] ?? ''));
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(html);
}

const PAGES = {
  '/': ['index.html', 'Cabañas y Domos con Tinaja junto al Parque Nacional Conguillío', 'Cabañas y domos con tinaja privada en Melipeuco, a 7 km del Parque Nacional Conguillío. Reserva online y paga con Webpay.', 'inicio'],
  '/sobre-mi': ['sobre-mi.html', 'Sobre mí · Joel', 'Soy Joel, profesor y anfitrión de Cabañas Conguillío, en el corazón de la Reserva de la Biósfera Araucarias.', 'sobre-mi'],
  '/cabanas': ['cabanas.html', 'Cabañas y Domos', 'Conoce nuestras 5 cabañas y 3 domos glamping rodeados de bosque nativo, con tinaja privada opcional.', 'cabanas'],
  '/que-hacer': ['que-hacer.html', 'Qué hacer en Conguillío y Melipeuco', 'Parque Nacional Conguillío, Salto Truful-Truful, volcán Llaima, China Muerta, Sollipulli y más, a minutos de las cabañas.', 'que-hacer'],
  '/contacto': ['contacto.html', 'Contacto', 'Escríbenos por WhatsApp, email o el formulario. Ruta Melipeuco – Conguillío Km 4.', 'contacto'],
  '/reservar': ['reservar.html', 'Reservar', 'Elige fechas, alojamiento y extras, y paga seguro con Webpay.', 'reservar'],
  '/reserva/resultado': ['resultado.html', 'Estado de tu reserva', '', 'reservar'],
  '/condiciones': ['condiciones.html', 'Condiciones de reserva', 'Condiciones de reserva, pago y cancelación de Cabañas Conguillío.', ''],
};
for (const [route, [view, title, description, nav]] of Object.entries(PAGES)) {
  app.get(route, (req, res) => render(res, view, { title, description, nav, canonical: config.baseUrl + route }));
}
app.get('/cabanas/:slug', (req, res, next) => {
  const c = core.getCabinBySlug(String(req.params.slug));
  if (!c || !c.active) return next();
  render(res, 'cabana.html', {
    title: c.name, description: `${c.name}: ${c.tagline}. Hasta ${c.capacity} personas, ${c.size_m2} m². Reserva online.`,
    nav: 'cabanas', slug: c.slug, ogImage: c.images[0] || '', canonical: `${config.baseUrl}/cabanas/${c.slug}`,
  });
});
app.get('/admin', (req, res) => {
  res.set('X-Robots-Tag', 'noindex, nofollow');
  render(res, 'admin.html', { title: 'Panel de administración' });
});

// ---------- Archivos estáticos ----------
app.use(express.static(path.join(__dirname, 'public'), {
  dotfiles: 'deny', index: false, redirect: false,
  setHeaders(res, filePath) {
    if (/[\\/]media[\\/]/.test(filePath)) res.set('Cache-Control', 'public, max-age=2592000');
    else res.set('Cache-Control', config.isProd ? 'public, max-age=3600' : 'no-cache');
  },
}));
app.get('/robots.txt', (req, res) => res.type('text').send(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nSitemap: ${config.baseUrl}/sitemap.xml\n`));
app.get('/sitemap.xml', (req, res) => {
  const urls = [...Object.keys(PAGES).filter((p) => !p.startsWith('/reserva/')), ...core.listCabins().map((c) => `/cabanas/${c.slug}`)];
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${esc(config.baseUrl + u)}</loc></url>`).join('')}</urlset>`);
});

app.use((req, res) => { res.status(404); render(res, '404.html', { title: 'Página no encontrada' }); });

// Nunca exponer detalles internos de errores.
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  if (err.type === 'entity.parse.failed' || err.type === 'entity.too.large') return res.status(400).json({ error: 'Solicitud inválida' });
  console.error('[error]', err);
  if (req.path.startsWith('/api')) return res.status(500).json({ error: 'Error interno. Intenta nuevamente.' });
  res.status(500).send('Error interno');
});

// Limpieza periódica de reservas pendientes vencidas y sesiones.
setInterval(() => {
  core.expirePending();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
}, 60 * 1000).unref();

(async () => {
  const hasAdmin = db.prepare('SELECT COUNT(*) AS n FROM admins').get().n > 0;
  if (!hasAdmin && config.bootstrapAdmin.email && config.bootstrapAdmin.password) {
    await createAdmin(config.bootstrapAdmin.email, config.bootstrapAdmin.password);
    console.log(`[admin] usuario inicial creado: ${config.bootstrapAdmin.email}`);
  } else if (!hasAdmin) {
    console.warn('[admin] No hay administradores. Crea uno con: npm run create-admin -- <email> <contraseña>');
  }
  app.listen(config.port, () => {
    console.log(`Cabañas Conguillío escuchando en ${config.baseUrl} (Webpay: ${config.webpay.environment})`);
  });
})();
