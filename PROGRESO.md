# PROGRESO — Web Cabañas Conguillío

> Leer este archivo al empezar cada sesión en vez de re-explorar el código. Mantenerlo corto y actualizado.

## Contexto
- Rediseño de https://www.cabanasconguillio.com (hoy Wix + Wix Hotels). Dueño: Joel. El proyecto lo hace Sebastián para venderlo al alojamiento.
- Contacto del negocio: cabanasconguillio@gmail.com · WhatsApp +56 9 7358 2671 · Ruta Melipeuco–Conguillío Km 4.
- Hosting destino: **Hostinger** (plan de Sebastián, 3 años). Confirmar que el plan soporte apps Node.js.

## Dirección del proyecto
- Sebastián quiere hacer webs para varios clientes → convertir esto en **plataforma multi-cliente**. Plan completo en [PLAN_PLATAFORMA.md](PLAN_PLATAFORMA.md) (propuesta, pendiente de aprobación y de las 5 decisiones de la sección 6). **No subir a GitHub ni desplegar hasta decidir.**

## Stack y estructura (`app/`)
- Node ≥ 22.13, Express 5, `node:sqlite` (DB en `app/data/conguillio.db`), HTML/CSS/JS sin build.
- `server.js` (cabeceras de seguridad, rutas de páginas con plantillas `views/*.html` + `views/partials/`).
- `src/`: `config.js` (.env), `db.js` (esquema + migraciones), `seed.js` (8 cabañas, extras, ajustes), `booking-core.js` (precios/disponibilidad), `webpay.js`, `mercadopago.js`, `mail.js`, `auth.js`, `routes/{public,payments,admin}.js`.
- `public/js/core.js` (utilidades, animaciones de scroll, calendario de rango, buscador, lightbox), páginas: `home.js`, `cabanas.js`, `cabana.js`, `reservar.js`, `resultado.js`, `contacto.js`, `admin.js`.
- `public/css/site.css`, `admin.css`. Medios optimizados en `public/media/` (originales en `/media_raw`).
- Pruebas: `npm test` (`tests/booking.test.js`). Dev: `npm run dev` o preview "conguillio" (`.claude/launch.json`).

## Decisiones
- Precios siempre calculados en servidor; extras por id+cantidad.
- Tinaja = extra "por noche elegida" $35.000; promo "1 noche de tinaja a $1" con 3+ noches.
- Colores originales (navy #002E5D, azul #397DCF); Nunito Sans + Montserrat (sustitutos de Proxima Nova / Lulo).
- Pagos: Webpay Plus (si el dueño lo activa), Mercado Pago Checkout Pro, y transferencia/pago directo con confirmación manual en el panel. Se activan en Ajustes del panel / .env.

## Pendientes del dueño / Sebastián
- [x] Hostinger: plan de Sebastián = **Unlimited Web Hosting** (= Business) → soporta Node.js (hasta 5 apps, Node 22/24). Límites: 120 s por petición, sin workers permanentes (la expiración de reservas ya se hace en cada petición, OK). Poner `DB_PATH` fuera de la carpeta que se redespliega.
- [ ] Despliegue en Hostinger (crear app Node.js en hPanel, variables de entorno, dominio).
- [ ] Método de pago: Mercado Pago (MP_ACCESS_TOKEN) y/o Webpay producción; completar datos bancarios en Panel → Ajustes.
- [ ] Probar Mercado Pago con credenciales TEST- (implementado, sin probar).
- [ ] Confirmar precios (hoy los de Wix: $89.989/noche, Lleuque $100.000, +$10.000 por huésped sobre 2).
- [ ] Confirmar política de cancelación (borrador tipo en `/condiciones`: 100% ≥15 días, 50% 14–7 días, 0% <7).
- [ ] SMTP: falta SMTP_PASS (contraseña de aplicación Gmail de Sebastián). Al entregar, cambiar OWNER_EMAIL a cabanasconguillio@gmail.com.

## Historial
- 2026-11-27 · v1: sitio completo, reservas, Webpay integración probado OK, panel admin, seguridad, 7 pruebas.
- 2026-11-27 · v2: feedback de Sebastián (todo hecho y probado en navegador salvo Mercado Pago real):
  - Video dron de Wix en portada (sección "Conoce el lugar", `media/video-cabanas.mp4`, carga al hacer clic).
  - Botón "volver arriba".
  - Calendario: popovers montados en <body> con posición fija → se abren en la vista actual, ya no los tapa el header (causa de la flecha "rota"); tras elegir llegada pasa solo a salida; luego abre huéspedes.
  - "Ver fotos y detalles" abre en la misma ventana con "← Volver a resultados" y fechas precargadas.
  - Datos del huésped: País (lista con código telefónico automático), "RUT / DNI" (valida DV sólo si tiene formato RUT).
  - Pagos: Webpay + Mercado Pago + transferencia (retención 24 h, datos bancarios, confirmación manual en el panel, correos). Reembolsos por pasarela en el panel.
  - Email visible en Contacto; borrador tipo de cancelación; correo de pruebas → Sebastián.
