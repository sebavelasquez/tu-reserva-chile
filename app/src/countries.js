'use strict';
// Países frecuentes de turistas en la Araucanía primero; luego el resto en orden alfabético.
// [nombre, código telefónico]
const TOP = [
  ['Chile', '+56'], ['Argentina', '+54'], ['Brasil', '+55'], ['Estados Unidos', '+1'], ['Alemania', '+49'],
  ['Francia', '+33'], ['España', '+34'], ['Uruguay', '+598'], ['Perú', '+51'], ['Colombia', '+57'],
];
const REST = [
  ['Australia', '+61'], ['Austria', '+43'], ['Bélgica', '+32'], ['Bolivia', '+591'], ['Canadá', '+1'], ['China', '+86'],
  ['Corea del Sur', '+82'], ['Costa Rica', '+506'], ['Cuba', '+53'], ['Dinamarca', '+45'], ['Ecuador', '+593'],
  ['El Salvador', '+503'], ['Finlandia', '+358'], ['Guatemala', '+502'], ['Haití', '+509'], ['Honduras', '+504'],
  ['India', '+91'], ['Irlanda', '+353'], ['Israel', '+972'], ['Italia', '+39'], ['Japón', '+81'], ['México', '+52'],
  ['Nicaragua', '+505'], ['Noruega', '+47'], ['Nueva Zelanda', '+64'], ['Países Bajos', '+31'], ['Panamá', '+507'],
  ['Paraguay', '+595'], ['Polonia', '+48'], ['Portugal', '+351'], ['Puerto Rico', '+1'], ['Reino Unido', '+44'],
  ['República Checa', '+420'], ['República Dominicana', '+1'], ['Rusia', '+7'], ['Suecia', '+46'], ['Suiza', '+41'],
  ['Venezuela', '+58'], ['Otro', ''],
];
const COUNTRIES = [...TOP, ...REST].map(([name, dial]) => ({ name, dial }));
const NAMES = new Set(COUNTRIES.map((c) => c.name));

module.exports = { COUNTRIES, isCountry: (n) => NAMES.has(n) };
