'use strict';
// Sincronización de calendarios con Airbnb, Booking.com, etc. (formato iCal / .ics).
// - Exportar: cada alojamiento tiene un enlace secreto .ics con sus fechas ocupadas (sin datos de huéspedes).
// - Importar: se leen los .ics de otras plataformas y esas fechas quedan bloqueadas aquí.
// Seguridad al importar (SSRF): sólo https, sin IPs privadas/locales, máx. 2 MB, 15 s, 3 redirecciones.
const crypto = require('node:crypto');
const dns = require('node:dns').promises;
const net = require('node:net');
const config = require('./config');
const { db, tx } = require('./db');
const { currentTenant } = require('./tenancy');
const { addDays, todayChile } = require('./dates');

// ---------- Leer .ics ----------
function unfold(text) { return String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, ''); }
function icsDate(v) {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(v || '').trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}
/** Devuelve [{uid, start, end, summary}] con end EXCLUSIVO (día de salida). */
function parseIcs(text) {
  const events = [];
  let cur = null;
  for (const line of unfold(text).split('\n')) {
    if (line === 'BEGIN:VEVENT') { cur = {}; continue; }
    if (line === 'END:VEVENT') {
      if (cur && cur.start) {
        const end = cur.end && cur.end > cur.start ? cur.end : addDays(cur.start, 1);
        events.push({ uid: (cur.uid || `${cur.start}-${end}`).slice(0, 200), start: cur.start, end, summary: (cur.summary || '').slice(0, 120) });
      }
      cur = null; continue;
    }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const key = line.slice(0, i).split(';')[0].toUpperCase();
    const val = line.slice(i + 1);
    if (key === 'DTSTART') cur.start = icsDate(val);
    else if (key === 'DTEND') cur.end = icsDate(val);
    else if (key === 'UID') cur.uid = val.trim();
    else if (key === 'SUMMARY') cur.summary = val.replace(/\\([,;\\])/g, '$1').replace(/\\n/gi, ' ').trim();
  }
  return events;
}

// ---------- Generar .ics ----------
const icsText = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
const ymd = (d) => d.replace(/-/g, '');
function buildIcs(calName, ranges, uidDomain) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tu Reserva Chile//Calendario//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icsText(calName)}`];
  for (const r of ranges) {
    out.push('BEGIN:VEVENT', `UID:${r.uid}@${uidDomain}`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(r.start)}`, `DTEND;VALUE=DATE:${ymd(r.end)}`, `SUMMARY:${icsText(r.summary || 'No disponible')}`, 'END:VEVENT');
  }
  out.push('END:VCALENDAR');
  return out.join('\r\n') + '\r\n';
}

/** Rangos ocupados de una cabaña (reservas, bloqueos e importados) para exportar. Sin datos personales. */
function exportRanges(cabinId) {
  const from = addDays(todayChile(), -30);
  const to = addDays(todayChile(), 550);
  const now = new Date().toISOString();
  const bookings = db.prepare(`SELECT id, check_in AS start, check_out AS end FROM bookings WHERE cabin_id = ? AND status IN ('paid','manual','pending')
    AND (status != 'pending' OR expires_at > ?) AND check_out > ? AND check_in < ?`).all(cabinId, now, from, to)
    .map((b) => ({ uid: `reserva-${b.id}`, start: b.start, end: b.end, summary: 'Reservado' }));
  const blocks = db.prepare('SELECT id, start_date AS start, end_date AS end FROM blocks WHERE cabin_id = ? AND end_date > ? AND start_date < ?').all(cabinId, from, to)
    .map((b) => ({ uid: `bloqueo-${b.id}`, start: b.start, end: b.end, summary: 'No disponible' }));
  const ext = db.prepare('SELECT id, start_date AS start, end_date AS end FROM ical_events WHERE cabin_id = ? AND end_date > ? AND start_date < ?').all(cabinId, from, to)
    .map((b) => ({ uid: `externo-${b.id}`, start: b.start, end: b.end, summary: 'No disponible' }));
  return [...bookings, ...blocks, ...ext];
}

function cabinToken(cabinId, { rotate = false } = {}) {
  const row = db.prepare('SELECT ical_token FROM cabins WHERE id = ?').get(cabinId);
  if (row && row.ical_token && !rotate) return row.ical_token;
  const t = crypto.randomBytes(18).toString('base64url');
  db.prepare('UPDATE cabins SET ical_token = ? WHERE id = ?').run(t, cabinId);
  return t;
}

// ---------- Descarga segura de calendarios externos ----------
function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  if (v.startsWith('::ffff:')) return isPrivateIp(v.slice(7));
  return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
}
const allowPrivate = () => !config.isProd && process.env.ICAL_ALLOW_PRIVATE === 'true'; // sólo para pruebas automáticas

async function assertSafeUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error('Enlace inválido'); }
  if (u.protocol !== 'https:' && !(allowPrivate() && u.protocol === 'http:')) throw new Error('El enlace debe empezar con https://');
  if (u.username || u.password) throw new Error('Enlace inválido');
  if (allowPrivate()) return u;
  const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw new Error('No se encontró el servidor del calendario');
  if (addrs.some((a) => isPrivateIp(a.address))) throw new Error('Dirección no permitida');
  return u;
}

async function fetchIcs(url) {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    const u = await assertSafeUrl(current);
    const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'TuReservaChile-Calendario/1.0', Accept: 'text/calendar, */*' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { current = new URL(res.headers.get('location'), u).href; continue; }
    if (!res.ok) throw new Error(`El calendario respondió ${res.status}`);
    const reader = res.body.getReader();
    const chunks = []; let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 2 * 1024 * 1024) { reader.cancel(); throw new Error('Calendario demasiado grande'); }
      chunks.push(value);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    if (!text.includes('BEGIN:VCALENDAR')) throw new Error('El enlace no es un calendario iCal');
    return text;
  }
  throw new Error('Demasiadas redirecciones');
}

/** Descarga un calendario externo y reemplaza sus eventos (atómico). */
async function syncSource(source) {
  try {
    const events = parseIcs(await fetchIcs(source.url))
      .filter((e) => e.end > addDays(todayChile(), -1) && e.start < addDays(todayChile(), 730))
      .slice(0, 2000);
    tx(() => {
      db.prepare('DELETE FROM ical_events WHERE source_id = ?').run(source.id);
      const ins = db.prepare('INSERT INTO ical_events (source_id, cabin_id, uid, start_date, end_date, summary) VALUES (?,?,?,?,?,?)');
      for (const e of events) ins.run(source.id, source.cabin_id, e.uid, e.start, e.end, e.summary);
      db.prepare("UPDATE ical_sources SET last_sync = ?, last_status = 'ok', last_count = ? WHERE id = ?").run(new Date().toISOString(), events.length, source.id);
    });
    return { ok: true, count: events.length };
  } catch (e) {
    // Si falla, se conservan los eventos anteriores (más seguro que liberar fechas).
    db.prepare('UPDATE ical_sources SET last_sync = ?, last_status = ? WHERE id = ?').run(new Date().toISOString(), String(e.message).slice(0, 200), source.id);
    return { ok: false, error: e.message };
  }
}

const running = new Map(); // por cliente: evita sincronizaciones simultáneas
/** Sincroniza las fuentes con más de `maxAgeMin` minutos. Devuelve una promesa (se puede no esperar). */
function syncDue(maxAgeMin = 30) {
  const slug = currentTenant().slug;
  if (running.has(slug)) return running.get(slug);
  const limit = new Date(Date.now() - maxAgeMin * 60000).toISOString();
  const due = db.prepare('SELECT * FROM ical_sources WHERE last_sync IS NULL OR last_sync < ?').all(limit);
  if (!due.length) return Promise.resolve();
  const p = (async () => { for (const s of due) await syncSource(s); })().finally(() => running.delete(slug));
  running.set(slug, p);
  return p;
}

/** Espera la sincronización pendiente como máximo `ms` (para no demorar a los huéspedes). */
async function syncDueWithin(ms, maxAgeMin = 30) {
  await Promise.race([syncDue(maxAgeMin), new Promise((r) => setTimeout(r, ms))]);
}

module.exports = { parseIcs, buildIcs, exportRanges, cabinToken, syncSource, syncDue, syncDueWithin, isPrivateIp, assertSafeUrl };
