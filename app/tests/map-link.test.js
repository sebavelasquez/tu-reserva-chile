'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolveMapQuery, mapLinks } = require('../src/map-link');

const PLACE = 'https://www.google.cl/maps/place/Caba%C3%B1as+Conguillio/@-38.8301316,-71.6653755,17z/data=!3m1!4b1!4m9!3m8!1s0x0:0x0!5m2!4m1!1i2!8m2!3d-38.8301358!4d-71.6628006!16s';
const noFetch = () => { throw new Error('no debía pedir nada'); };
const redirectTo = (location, calls = []) => async (u) => { calls.push(u); return { headers: new Headers(location ? { location } : {}) }; };

test('mapa: una búsqueda o coordenadas se guardan tal cual, sin salir a internet', async () => {
  assert.deepEqual(await resolveMapQuery(' Cabañas X, Pucón ', noFetch), { query: 'Cabañas X, Pucón' });
  assert.deepEqual(await resolveMapQuery('-39.298124,-71.940065', noFetch), { query: '-39.298124,-71.940065' });
  assert.deepEqual(await resolveMapQuery('', noFetch), { query: '' });
});

test('mapa: enlaces de Google Maps se convierten en el punto exacto o el nombre', async () => {
  assert.deepEqual(await resolveMapQuery(PLACE, noFetch), { query: 'Cabañas Conguillio (-38.8301358,-71.6628006)' });
  assert.deepEqual(await resolveMapQuery('https://www.google.com/maps/@-38.83,-71.66,15z', noFetch), { query: '-38.83,-71.66' });
  assert.deepEqual(await resolveMapQuery('https://www.google.com/maps/place/Caba%C3%B1as+Conguillio/', noFetch), { query: 'Cabañas Conguillio' });
  assert.deepEqual(await resolveMapQuery('https://maps.google.com/?q=Melipeuco', noFetch), { query: 'Melipeuco' });
  assert.deepEqual(await resolveMapQuery('<iframe src="https://www.google.com/maps/embed?pb=!1m18!2d-71.66!3d-38.83!2m3" width="600"></iframe>', noFetch), { query: '-38.83,-71.66' });
});

test('mapa: un enlace corto se resuelve; otros sitios se rechazan sin pedirles nada', async () => {
  const calls = [];
  assert.deepEqual(await resolveMapQuery('https://maps.app.goo.gl/abc123', redirectTo(PLACE, calls)), { query: 'Cabañas Conguillio (-38.8301358,-71.6628006)' });
  assert.deepEqual(calls, ['https://maps.app.goo.gl/abc123']);
  for (const bad of ['http://127.0.0.1:3000/x', 'https://ejemplo.cl/mapa', 'https://google.com.evil.example/maps/@-1,-1', 'https://']) {
    assert.ok((await resolveMapQuery(bad, noFetch)).error, bad);
  }
  assert.ok((await resolveMapQuery('https://maps.app.goo.gl/x', redirectTo('http://169.254.169.254/'))).error);
  assert.ok((await resolveMapQuery('https://maps.app.goo.gl/x', redirectTo(null))).error);
  assert.match((await resolveMapQuery('https://maps.app.goo.gl/x', async () => { throw new Error('red'); })).error, /Inténtalo/);
});

test('mapa: lo guardado arma el mapa con el nombre en el punto exacto', () => {
  const named = mapLinks('Cabañas Conguillio (-38.8301358,-71.6628006)');
  assert.equal(named.embed, 'https://www.google.com/maps?q=Caba%C3%B1as%20Conguillio&ll=-38.8301358,-71.6628006&z=12&output=embed');
  assert.deepEqual(named.geo, { lat: -38.8301358, lng: -71.6628006 });
  assert.deepEqual(mapLinks('-39.298124,-71.940065').geo, { lat: -39.298124, lng: -71.940065 });
  assert.equal(mapLinks('-39.298124,-71.940065').embed, 'https://www.google.com/maps?q=-39.298124%2C-71.940065&z=12&output=embed');
  assert.equal(mapLinks('Cabañas X, Pucón').geo, null);
  assert.equal(mapLinks('').embed, '');
});
