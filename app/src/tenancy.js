'use strict';
// Contexto del cliente (tenant) actual. Cada petición HTTP corre "dentro" de su cliente
// gracias a AsyncLocalStorage, así el código de negocio usa `db` sin pasar parámetros
// y es imposible consultar la base de otro cliente por accidente: sin contexto, falla.
const { AsyncLocalStorage } = require('node:async_hooks');

const als = new AsyncLocalStorage();

function currentTenant() {
  const t = als.getStore();
  if (!t) throw new Error('Operación de datos sin cliente en contexto');
  return t;
}

const runWithTenant = (tenant, fn) => als.run(tenant, fn);
const hasTenant = () => !!als.getStore();

module.exports = { currentTenant, runWithTenant, hasTenant };
