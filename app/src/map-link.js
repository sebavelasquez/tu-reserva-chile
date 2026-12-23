'use strict';
// Mapa de "Mi sitio": el dueño suele pegar el enlace de Google Maps ("Compartir") en vez de una búsqueda.
// Google no acepta un enlace como búsqueda (muestra el mundo entero), así que aquí se convierte en
// "Nombre del lugar (lat,lng)", o sólo el nombre o las coordenadas si el enlace no trae ambos.

const SHORT_HOSTS = ['maps.app.goo.gl', 'goo.gl'];
const GOOGLE_RE = /^(www\.|maps\.)?google\.(com|cl|[a-z]{2}|com\.[a-z]{2}|co\.[a-z]{2})$/;
const HELP = 'No pudimos leer ese enlace de Google Maps. Escribe el nombre y la comuna (ej: "Cabañas X, Pucón") o las coordenadas.';

const coords = (lat, lng) => (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? `${Number(lat)},${Number(lng)}` : null);
const decode = (s) => { try { return decodeURIComponent(s.replace(/\+/g, ' ')).trim(); } catch { return ''; } };

/** Búsqueda equivalente a una dirección completa de Google Maps, o null. No hace peticiones. */
function queryFromMapsUrl(url) {
  const s = url.href;
  const N = '(-?\\d{1,3}(?:\\.\\d+)?)';
  let m = new RegExp(`!3d${N}!4d${N}`).exec(s); // el punto exacto del lugar
  if (m) {
    const at = coords(m[1], m[2]);
    const place = /\/maps\/place\/([^/?]+)/.exec(url.pathname);
    const name = place ? decode(place[1]).slice(0, 100) : '';
    // Un punto sin nombre trae las coordenadas como "nombre" (38°49'48"S…): ahí basta el punto.
    return at && name && !/[°()]|^-?\d/.test(name) ? `${name} (${at})` : at;
  }
  m = new RegExp(`!2d${N}!3d${N}`).exec(s); // código de "Insertar un mapa": viene lng y luego lat
  if (m) return coords(m[2], m[1]);
  const q = url.searchParams.get('q') || url.searchParams.get('query') || url.searchParams.get('destination');
  if (q && !/^https?:/i.test(q)) return q.trim().slice(0, 160);
  m = new RegExp(`/@${N},${N}`).exec(s);
  if (m) return coords(m[1], m[2]);
  m = /\/maps\/(?:place|search)\/([^/?]+)/.exec(url.pathname);
  return (m && decode(m[1]).slice(0, 160)) || null;
}

/**
 * Convierte lo escrito en el campo del mapa. Devuelve { query } o { error }.
 * Los enlaces cortos se resuelven leyendo sólo a dónde redirigen: el servidor únicamente
 * llama a los acortadores de Google, nunca a otra dirección que alguien pegue.
 */
async function resolveMapQuery(raw, fetcher = fetch) {
  let text = String(raw ?? '').trim();
  const iframe = /<iframe[^>]*\ssrc=["']([^"']+)["']/i.exec(text);
  if (iframe) text = iframe[1].replace(/&amp;/g, '&');
  if (/^(maps\.app\.goo\.gl|goo\.gl|(www\.|maps\.)?google\.)/i.test(text)) text = `https://${text}`;
  if (!/^https?:\/\//i.test(text)) return { query: text };
  let url;
  try { url = new URL(text); } catch { return { error: HELP }; }
  for (let hop = 0; hop < 4; hop += 1) {
    if (GOOGLE_RE.test(url.hostname)) {
      const query = queryFromMapsUrl(url);
      return query ? { query } : { error: HELP };
    }
    if (!SHORT_HOSTS.includes(url.hostname)) return { error: HELP };
    try {
      const r = await fetcher(`https://${url.hostname}${url.pathname}`, { redirect: 'manual', signal: AbortSignal.timeout(6000) });
      const next = r.headers.get('location');
      if (!next) return { error: HELP };
      url = new URL(next, url);
    } catch { return { error: 'No pudimos abrir ese enlace de Google Maps. Inténtalo de nuevo en un momento.' }; }
  }
  return { error: HELP };
}

/** Enlaces del mapa para la web a partir de lo guardado: { url, embed, geo }. El nombre rotula el pin y el punto lo ubica. */
function mapLinks(stored) {
  const text = String(stored || '').trim();
  if (!text) return { url: '', embed: '', geo: null };
  const m = /^(?:(.+?)\s*\()?\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*\)?$/.exec(text);
  const geo = m ? { lat: Number(m[2]), lng: Number(m[3]) } : null;
  const name = m && m[1];
  const e = encodeURIComponent;
  if (name) {
    return {
      url: `https://www.google.com/maps/search/${e(name)}/@${geo.lat},${geo.lng},15z`,
      embed: `https://www.google.com/maps?q=${e(name)}&ll=${geo.lat},${geo.lng}&z=12&output=embed`, geo,
    };
  }
  return { url: `https://www.google.com/maps/search/?api=1&query=${e(text)}`, embed: `https://www.google.com/maps?q=${e(text)}&z=12&output=embed`, geo };
}

module.exports = { resolveMapQuery, queryFromMapsUrl, mapLinks };
