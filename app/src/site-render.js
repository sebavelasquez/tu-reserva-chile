'use strict';
// Variables para las plantillas del tema base. Dos tipos:
//  - vars:  texto plano → se insertan con {{x}} (escapadas por el renderizador)
//  - raw:   HTML generado AQUÍ con esc() en cada dato → se insertan con {{{x}}}
//  - sections: secciones activables → <!--section:x--> … <!--/section:x-->
const { fontsHref } = require('./content');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const paragraphs = (t) => String(t || '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
const imgTag = (src, alt = '', attrs = '') => (src ? `<img src="${esc(src)}" alt="${esc(alt)}" ${attrs}>` : '');
const initials = (name) => String(name).split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

const ICON_WA = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7Z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 .8a4 4 0 0 1-1.8-1.8l.8-1-1-2Z" class="fill"/></svg>';
const ICON_IG = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" class="fill"/></svg>';
const ICON_FB = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8.5a.5.5 0 0 1 .5-.5Z"/></svg>';

const ICON_STAR = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/></svg>';
const decimal = (n, d) => Number(n).toLocaleString('es-CL', { minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: false });
// Número animado al aparecer en pantalla (core.js → initCounters). El texto inicial ya es el valor final (sin JS se ve bien).
const counter = (n, d = 0) => `<span data-count="${Number(n)}" data-decimals="${d}">${decimal(n, d)}</span>`;
const stars = (n) => `<span class="stars" role="img" aria-label="${n} de 5 estrellas">${ICON_STAR.repeat(Math.round(n))}</span>`;

/** HTML de "Opiniones reales": nota general, notas por categoría, lo más mencionado y reseñas. */
function reviewsHtml(r) {
  const maxH = Math.max(1, ...r.highlights.map((h) => h.count));
  return {
    reviewsScore: r.rating ? counter(r.rating, 2) : '',
    reviewsStars: r.rating ? stars(r.rating) : '',
    reviewsCount: r.count ? counter(r.count) : '',
    reviewsCategories: r.categories.filter((x) => x.label).map((x) => `<li data-reveal>
        <span class="rv-cat__label">${esc(x.label)}</span><strong class="rv-cat__score">${counter(x.score, 1)}</strong>
        <span class="rv-bar" aria-hidden="true"><i data-bar="${(x.score / 5).toFixed(3)}"></i></span></li>`).join(''),
    reviewsHighlights: r.highlights.filter((x) => x.label).map((x) => `<li data-reveal>
        <span class="rv-hl__label">${esc(x.label)}</span><span class="rv-hl__count">${counter(x.count)} <small>menciones</small></span>
        <span class="rv-bar" aria-hidden="true"><i data-bar="${(x.count / maxH).toFixed(3)}"></i></span></li>`).join(''),
    reviewsItems: r.items.filter((x) => x.text).map((x) => `<figure class="rv-card" data-reveal>
        ${stars(x.stars)}
        <blockquote>${paragraphs(x.text)}</blockquote>
        <figcaption><span class="rv-card__avatar" aria-hidden="true">${esc(initials(x.name || '?'))}</span>
          <span><strong>${esc(x.name)}</strong>${[x.origin, x.date].filter(Boolean).length ? `<small>${esc([x.origin, x.date].filter(Boolean).join(' · '))}</small>` : ''}</span></figcaption>
      </figure>`).join(''),
    reviewsLink: r.url ? `<a class="link-arrow" href="${esc(r.url)}" target="_blank" rel="noopener">Ver ${r.count ? `las ${esc(r.count)} reseñas` : 'las reseñas'} en ${esc(r.source || 'la fuente original')} <span aria-hidden="true">→</span></a>` : '',
  };
}

function siteVars(tenant, settings, c) {
  const name = tenant.name;
  const wa = (settings.whatsapp || '').replace(/\D/g, '');
  const waUrl = wa ? `https://wa.me/${wa}` : '';
  const sections = { ...c.sections };
  if (!c.explore.items.length) sections.explore = false;
  if (!c.quote.text) sections.quote = false;
  if (!c.location.map_query && !c.location.text && !settings.address) sections.location = false;
  const r = c.reviews;
  if (!r.rating && !r.items.some((x) => x.text)) sections.reviews = false;
  if (!r.items.some((x) => x.text)) sections.reviewItems = false;

  const vars = {
    siteName: name,
    tagline: c.brand.tagline,
    fontsHref: fontsHref(c.theme),
    heroEyebrow: c.hero.eyebrow, heroTitle: c.hero.title, heroSubtitle: c.hero.subtitle,
    introEyebrow: c.intro.eyebrow, introTitle: c.intro.title,
    aboutTitle: c.about.title || 'Sobre nosotros', hostName: c.about.host_name,
    staysTitle: c.stays.title, staysText: c.stays.text,
    exploreTitle: c.explore.title, exploreText: c.explore.text,
    quoteText: c.quote.text, quoteAuthor: c.quote.author,
    locationTitle: c.location.title, locationText: c.location.text,
    phone: settings.phone, email: settings.email, address: settings.address,
    waUrl: waUrl || '/contacto', // sin WhatsApp configurado, los botones llevan a Contacto
    checkIn: settings.check_in_time, checkOut: settings.check_out_time, bookingNote: settings.booking_note,
    mapUrl: c.location.map_query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.location.map_query)}` : '',
    mapEmbed: c.location.map_query ? `https://www.google.com/maps?q=${encodeURIComponent(c.location.map_query)}&z=12&output=embed` : '',
    year: String(new Date().getFullYear()),
    reviewsTitle: r.title, reviewsText: r.text, reviewsSource: r.source, reviewsBadge: r.badge,
    reviewsRating: r.rating ? decimal(r.rating, 2) : '', reviewsTotal: r.count ? String(r.count) : '',
  };

  const socials = [
    waUrl && `<a href="${esc(waUrl)}" target="_blank" rel="noopener" aria-label="WhatsApp">${ICON_WA}</a>`,
    c.social.instagram && `<a href="${esc(c.social.instagram)}" target="_blank" rel="noopener" aria-label="Instagram">${ICON_IG}</a>`,
    c.social.facebook && `<a href="${esc(c.social.facebook)}" target="_blank" rel="noopener" aria-label="Facebook">${ICON_FB}</a>`,
  ].filter(Boolean).join('');

  const fonts = fontsHref(c.theme);
  const raw = {
    ...reviewsHtml(r),
    // Google Fonts sólo si el tema usa alguna (con "Sistema" no se carga nada)
    fontsLink: fonts ? `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${esc(fonts)}">` : '',
    brandMark: c.brand.logo ? imgTag(c.brand.logo, '', 'width="44" height="44"') : `<span class="brand__mono" aria-hidden="true">${esc(initials(name))}</span>`,
    footerLogo: c.brand.logo ? imgTag(c.brand.logo, name, 'width="88" height="88" loading="lazy"') : `<span class="brand__mono brand__mono--lg" aria-hidden="true">${esc(initials(name))}</span>`,
    heroMedia: imgTag(c.hero.image, '', 'fetchpriority="high"'),
    introText: paragraphs(c.intro.text),
    introChips: c.intro.chips.filter(Boolean).map((t) => `<li class="chip">${esc(t)}</li>`).join(''),
    introImage: c.intro.image ? `<figure class="frame frame--tall" data-parallax="0.12">${imgTag(c.intro.image, '', 'loading="lazy"')}</figure>` : '',
    aboutText: paragraphs(c.about.text),
    aboutImage: c.about.image ? `<div class="split__media" data-reveal="scale">${imgTag(c.about.image, c.about.host_name || name, 'loading="lazy" data-parallax-img')}</div>` : '',
    staysImage: imgTag(c.stays.image || c.hero.image, '', 'fetchpriority="high"'),
    exploreImage: imgTag(c.explore.image || c.hero.image, '', 'fetchpriority="high"'),
    aboutHeroImage: imgTag(c.about.image || c.hero.image, '', 'fetchpriority="high"'),
    contactHeroImage: imgTag(c.hero.image, '', 'fetchpriority="high"'),
    exploreCards: c.explore.items.slice(0, 4).map((it, i) => `<a class="explore-card${i === 0 ? ' explore-card--big' : ''}" href="/que-hacer#lugar-${i + 1}" data-reveal>
        ${imgTag(it.image, it.title, 'loading="lazy" data-parallax-img')}
        <span class="explore-card__body"><small>${esc(it.tag)}</small><strong>${esc(it.title)}</strong></span></a>`).join(''),
    exploreList: c.explore.items.map((it, i) => `<article class="split${i % 2 ? ' split--reverse' : ''}" id="lugar-${i + 1}">
        <div>${it.tag ? `<span class="tag" data-reveal>${esc(it.tag)}</span>` : ''}<h2 data-reveal>${esc(it.title)}</h2><div data-reveal>${paragraphs(it.text)}</div></div>
        ${it.image ? `<div class="split__media" data-reveal="scale">${imgTag(it.image, it.title, 'loading="lazy" data-parallax-img')}</div>` : '<div></div>'}
      </article>`).join(''),
    marquee: (() => {
      const words = c.explore.items.map((i) => i.title).filter(Boolean).slice(0, 6);
      if (!words.length) return '';
      const row = words.map((w) => `<span>${esc(w)}</span><i>✦</i>`).join('');
      return `<div class="marquee" aria-hidden="true"><div class="marquee__track" data-marquee>${row}${row}${row}</div></div>`;
    })(),
    quoteImage: imgTag(c.quote.image || c.hero.image, '', 'loading="lazy"'),
    socials,
    waFloat: waUrl ? `<a class="wa-float" href="${esc(waUrl)}" target="_blank" rel="noopener" aria-label="Escríbenos por WhatsApp">${ICON_WA}</a>` : '',
    waButton: waUrl ? `<a class="btn btn--ghost-light btn--lg" href="${esc(waUrl)}" target="_blank" rel="noopener">Escríbenos por WhatsApp</a>` : '',
    contactFacts: [
      waUrl && `<li><span>WhatsApp</span><strong><a href="${esc(waUrl)}" target="_blank" rel="noopener">${esc(settings.phone || '+' + wa)}</a></strong></li>`,
      settings.email && `<li><span>Email</span><strong><a href="mailto:${esc(settings.email)}">${esc(settings.email)}</a></strong></li>`,
      c.social.instagram && `<li><span>Instagram</span><strong><a href="${esc(c.social.instagram)}" target="_blank" rel="noopener">Ver perfil</a></strong></li>`,
    ].filter(Boolean).join(''),
    footerContact: [
      waUrl && `<li><a href="${esc(waUrl)}" target="_blank" rel="noopener">${esc(settings.phone || '+' + wa)}</a></li>`,
      settings.email && `<li><a href="mailto:${esc(settings.email)}">${esc(settings.email)}</a></li>`,
      settings.address && `<li>${esc(settings.address)}</li>`,
    ].filter(Boolean).join(''),
    mapFrame: vars.mapEmbed ? `<div class="map-frame" data-reveal><iframe title="Mapa de ${esc(name)}" src="${esc(vars.mapEmbed)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe></div>` : '',
    mapLink: vars.mapUrl ? `<a class="link-arrow" href="${esc(vars.mapUrl)}" target="_blank" rel="noopener" data-reveal>Abrir en Google Maps <span aria-hidden="true">→</span></a>` : '',
  };
  return { vars, raw, sections };
}

/**
 * Ficha para Google (datos estructurados JSON-LD, tipo LodgingBusiness) que va en la portada.
 * La nota de Airbnb NO se incluye: Google no acepta reseñas de terceros publicadas por el propio negocio.
 */
function lodgingJsonLd({ siteUrl, name, settings, content: c, cabins }) {
  const abs = (u) => (u && u.startsWith('/') ? siteUrl + u : u);
  const images = [...new Set([c.hero.image, ...cabins.flatMap((x) => x.images.slice(0, 4))].filter(Boolean))].slice(0, 8).map(abs);
  const prices = cabins.flatMap((x) => [x.base_price, x.weekend_price]).filter((n) => n > 0);
  const clp = (n) => '$' + n.toLocaleString('es-CL');
  const geo = /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/.exec(c.location.map_query || '');
  const amenities = [...new Set(cabins.flatMap((x) => x.amenities))].slice(0, 20)
    .map((a) => a.replace(/^(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*)\s*/u, '').trim()).filter(Boolean);
  const data = {
    '@context': 'https://schema.org',
    '@type': 'LodgingBusiness',
    name,
    url: siteUrl + '/',
    description: c.seo.home_description || c.hero.subtitle || c.brand.tagline || undefined,
    image: images.length ? images : undefined,
    telephone: settings.phone || (settings.whatsapp ? '+' + settings.whatsapp : undefined),
    email: settings.email || undefined,
    address: settings.address ? { '@type': 'PostalAddress', streetAddress: settings.address, addressCountry: 'CL' } : undefined,
    geo: geo ? { '@type': 'GeoCoordinates', latitude: Number(geo[1]), longitude: Number(geo[2]) } : undefined,
    priceRange: prices.length ? (Math.min(...prices) === Math.max(...prices) ? `${clp(prices[0])} por noche` : `${clp(Math.min(...prices))} – ${clp(Math.max(...prices))} por noche`) : undefined,
    currenciesAccepted: 'CLP',
    checkinTime: settings.check_in_time || undefined,
    checkoutTime: settings.check_out_time || undefined,
    numberOfRooms: cabins.length || undefined,
    amenityFeature: amenities.length ? amenities.map((a) => ({ '@type': 'LocationFeatureSpecification', name: a, value: true })) : undefined,
    sameAs: [c.social.instagram, c.social.facebook, c.reviews && c.reviews.url].filter(Boolean),
  };
  if (!data.sameAs.length) delete data.sameAs;
  // "<" escapado: el JSON no puede cerrar el <script> aunque un texto traiga "</script>"
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

module.exports = { siteVars, esc, counter, lodgingJsonLd };
