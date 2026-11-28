'use strict';
// Contenido editable del sitio de cada cliente (tema, textos, fotos, secciones).
// Se guarda como JSON en la tabla `content` de la base del cliente y se valida con zod.
const { z } = require('zod');
const { db } = require('./db');

// Tipografías permitidas (Google Fonts). Sólo estas: así el CSS generado es seguro.
const FONTS = {
  'Nunito Sans': { family: "'Nunito Sans'", css: 'Nunito+Sans:opsz,wght@6..12,300;6..12,400;6..12,600;6..12,700;6..12,800' },
  Montserrat: { family: "'Montserrat'", css: 'Montserrat:wght@400;600;700;800' },
  Poppins: { family: "'Poppins'", css: 'Poppins:wght@300;400;600;700;800' },
  'Playfair Display': { family: "'Playfair Display'", css: 'Playfair+Display:wght@400;600;700;800' },
  Lora: { family: "'Lora'", css: 'Lora:wght@400;600;700' },
  'DM Serif Display': { family: "'DM Serif Display'", css: 'DM+Serif+Display' },
  Raleway: { family: "'Raleway'", css: 'Raleway:wght@300;400;600;700;800' },
  'Work Sans': { family: "'Work Sans'", css: 'Work+Sans:wght@300;400;600;700;800' },
  'Josefin Sans': { family: "'Josefin Sans'", css: 'Josefin+Sans:wght@300;400;600;700' },
  Fraunces: { family: "'Fraunces'", css: 'Fraunces:ital,opsz,wght@0,9..144,300;0,9..144,400;0,9..144,600;1,9..144,400' },
  // Fuente del dispositivo (San Francisco en Apple, Segoe UI en Windows, Roboto en Android): no se descarga nada.
  Sistema: { family: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,'Noto Sans','Liberation Sans'", css: '' },
};
const FONT_NAMES = Object.keys(FONTS);

const DEFAULT_CONTENT = {
  theme: { primary: '#397dcf', dark: '#002e5d', accent: '#41baae', font_body: 'Nunito Sans', font_display: 'Montserrat' },
  brand: { tagline: 'Alojamiento en el sur de Chile', logo: '' },
  hero: { eyebrow: 'Sur de Chile', title: 'Tu refugio en medio de la naturaleza', subtitle: 'Reserva online en pocos pasos y paga de forma segura.', image: '' },
  intro: {
    eyebrow: 'Bienvenidos', title: 'Un lugar para desconectarte',
    text: 'Cuéntales a tus huéspedes quiénes son, qué los hace especiales y por qué deberían elegirlos. Edita este texto en el panel → Mi sitio.',
    image: '', chips: ['Reserva online', 'Pago seguro', 'Atención directa'],
  },
  about: {
    title: 'Sobre nosotros', host_name: '',
    text: 'Aquí va la historia del alojamiento y de sus anfitriones.\n\nPuedes escribir varios párrafos separados por una línea en blanco.',
    image: '',
  },
  stays: { title: 'Nuestros alojamientos', text: 'Elige el que más te acomode y revisa la disponibilidad en línea.', image: '' },
  explore: {
    title: 'Qué hacer en la zona', text: 'Panoramas y lugares imperdibles cerca de nosotros.', image: '',
    items: [],
  },
  quote: { text: '', author: '', image: '' },
  location: { title: 'Cómo llegar', text: '', map_query: '' },
  social: { instagram: '', facebook: '' },
  // Opiniones reales (p. ej. de Airbnb/Booking/Google): nota, notas por categoría y reseñas copiadas por el dueño.
  reviews: {
    title: 'Opiniones reales de nuestros huéspedes', text: '', source: 'Airbnb', url: '',
    rating: 0, count: 0, badge: '', categories: [], highlights: [], items: [],
  },
  sections: { intro: true, stays: true, promo: true, explore: true, quote: true, location: true, reviews: true },
  seo: { home_title: '', home_description: '' },
};

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Color inválido (usa #RRGGBB)');
// Sólo imágenes propias del sitio: subidas al panel (/uploads/…) o del diseño del cliente (/media/…)
const img = z.string().max(300).regex(/^$|^\/(uploads|media)\/[A-Za-z0-9_\-/]+\.(webp|jpg|jpeg|png)$/, 'Imagen inválida')
  .refine((v) => !v.includes('..'), 'Imagen inválida');
const txt = (n) => z.string().trim().max(n);
const httpsUrl = (host) => z.string().trim().max(200).regex(new RegExp(`^$|^https://(www\\.)?${host}/[A-Za-z0-9_.\\-/?=&%]*$`), `Debe ser un enlace https://${host}/…`);

// Enlace a la fuente de las opiniones: sólo plataformas conocidas, siempre https.
const reviewUrl = z.string().trim().max(300)
  .regex(/^$|^https:\/\/(www\.)?(airbnb\.[a-z.]{2,8}|booking\.com|google\.[a-z.]{2,8}|maps\.app\.goo\.gl|tripadvisor\.[a-z.]{2,8})\/[A-Za-z0-9_.\-/?=&%]*$/, 'Enlace inválido (Airbnb, Booking, Google o Tripadvisor, con https)');
const score = z.coerce.number().min(0).max(5).transform((n) => Math.round(n * 100) / 100);

const CONTENT_SCHEMA = z.object({
  theme: z.object({ primary: hex, dark: hex, accent: hex, font_body: z.enum(FONT_NAMES), font_display: z.enum(FONT_NAMES) }),
  brand: z.object({ tagline: txt(120), logo: img }),
  hero: z.object({ eyebrow: txt(80), title: txt(140), subtitle: txt(260), image: img }),
  intro: z.object({ eyebrow: txt(80), title: txt(140), text: txt(2000), image: img, chips: z.array(txt(60)).max(6) }),
  about: z.object({ title: txt(80), host_name: txt(60), text: txt(6000), image: img }),
  stays: z.object({ title: txt(120), text: txt(600), image: img }),
  explore: z.object({
    title: txt(120), text: txt(600), image: img,
    items: z.array(z.object({ title: txt(100), tag: txt(60), text: txt(1200), image: img })).max(12),
  }),
  quote: z.object({ text: txt(300), author: txt(80), image: img }),
  location: z.object({ title: txt(120), text: txt(800), map_query: txt(160) }),
  social: z.object({ instagram: httpsUrl('instagram\\.com'), facebook: httpsUrl('facebook\\.com') }),
  reviews: z.object({
    title: txt(120), text: txt(400), source: txt(40), url: reviewUrl,
    rating: score, count: z.coerce.number().int().min(0).max(100000), badge: txt(90),
    categories: z.array(z.object({ label: txt(40), score })).max(8),
    highlights: z.array(z.object({ label: txt(40), count: z.coerce.number().int().min(0).max(100000) })).max(10),
    items: z.array(z.object({
      name: txt(60), origin: txt(60), date: txt(40), stars: z.coerce.number().int().min(1).max(5), text: txt(1500),
    })).max(30),
  }),
  sections: z.object({ intro: z.boolean(), stays: z.boolean(), promo: z.boolean(), explore: z.boolean(), quote: z.boolean(), location: z.boolean(), reviews: z.boolean() }),
  seo: z.object({ home_title: txt(90), home_description: txt(200) }),
});

/** Mezcla profunda (sólo objetos planos; arreglos se reemplazan). */
function merge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over === undefined ? base : over;
  const out = { ...base };
  for (const k of Object.keys(base)) if (over && Object.prototype.hasOwnProperty.call(over, k)) out[k] = merge(base[k], over[k]);
  return out;
}

/** Contenido del cliente actual (valores guardados sobre los valores por defecto). */
function getContent() {
  const row = db.prepare("SELECT value FROM content WHERE key = 'site'").get();
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch { saved = {}; }
  return merge(DEFAULT_CONTENT, saved);
}

/** Valida y guarda. Devuelve { ok } o { error }. */
function saveContent(input) {
  const p = CONTENT_SCHEMA.safeParse(merge(DEFAULT_CONTENT, input));
  if (!p.success) return { error: p.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' · ') };
  db.prepare("INSERT INTO content (key, value) VALUES ('site', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(JSON.stringify(p.data));
  return { ok: true, content: p.data };
}

/** Mezcla un color con blanco (t = 0..1) para tonos claros. */
function tint(h, t) {
  const n = parseInt(h.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c + (255 - c) * t));
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}
function shade(h, t) {
  const n = parseInt(h.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(c * (1 - t)));
  return `#${ch.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

/** CSS de variables del tema (valores ya validados: colores hex y fuentes de la lista). */
function themeCss(theme) {
  const t = CONTENT_SCHEMA.shape.theme.safeParse(theme).success ? theme : DEFAULT_CONTENT.theme;
  return `:root{--blue:${t.primary};--blue-600:${shade(t.primary, 0.15)};--sky:${tint(t.primary, 0.35)};--sky-100:${tint(t.primary, 0.9)};`
    + `--navy:${t.dark};--navy-900:${shade(t.dark, 0.4)};--teal:${t.accent};`
    + `--font:${FONTS[t.font_body].family},ui-sans-serif,system-ui,sans-serif;--font-wide:${FONTS[t.font_display].family},${FONTS[t.font_body].family},sans-serif;}\n`;
}

/** URL de Google Fonts para el tema; '' si sólo usa la fuente del sistema (no se carga nada). */
function fontsHref(theme) {
  const names = [...new Set([theme.font_body, theme.font_display])].filter((n) => FONTS[n] && FONTS[n].css);
  if (!names.length) return '';
  return `https://fonts.googleapis.com/css2?${names.map((n) => `family=${FONTS[n].css}`).join('&')}&display=swap`;
}

module.exports = { DEFAULT_CONTENT, CONTENT_SCHEMA, FONT_NAMES, getContent, saveContent, themeCss, fontsHref, merge };
