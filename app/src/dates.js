'use strict';
// Fechas como strings 'YYYY-MM-DD' (sin hora). Toda la aritmética en UTC para evitar
// problemas con cambios de horario.
const RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(s) {
  if (typeof s !== 'string' || !RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function addDays(s, n) {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function diffDays(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}

/** Día de la semana (0=domingo) */
function weekday(s) {
  return new Date(s + 'T00:00:00Z').getUTCDay();
}

/** Lista de noches [checkIn, checkOut) */
function nightsBetween(checkIn, checkOut) {
  const out = [];
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Fecha de hoy en Chile */
function todayChile() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

module.exports = { isValidDate, addDays, diffDays, weekday, nightsBetween, todayChile };
