# PROGRESO — Web Cabañas Conguillío

> Leer este archivo al empezar cada sesión en vez de re-explorar el código. Mantenerlo corto y actualizado.

## Contexto
- Rediseño de https://www.cabanasconguillio.com (hoy Wix + Wix Hotels). Dueño: Joel. El proyecto lo hace Sebastián para venderlo al alojamiento.
- Contacto del negocio: cabanasconguillio@gmail.com · WhatsApp +56 9 7358 2671 · Ruta Melipeuco–Conguillío Km 4.
- Hosting destino: **Hostinger** (plan de Sebastián, 3 años). Confirmar que el plan soporte apps Node.js.

## Dirección del proyecto
- Sebastián quiere hacer webs para varios clientes → convertir esto en **plataforma multi-cliente**. Plan completo en [PLAN_PLATAFORMA.md](PLAN_PLATAFORMA.md) (propuesta, pendiente de aprobación y de las 5 decisiones de la sección 6). **No subir a GitHub ni desplegar hasta decidir.**

## Stack y estructura (`app/`) — plataforma multi-cliente (desde F1)
- Node ≥ 22.13, Express 5, `node:sqlite`, HTML/CSS/JS sin build. Repo git en la raíz, remoto `origin` = github.com/sebavelasquez/tu-reserva-chile (privado), rama `main`.
- **Clientes (tenants):** registro en `DATA_DIR/platform.db` (tenants + dominios). Cada cliente tiene su base `DATA_DIR/tenants/<slug>.db`.
- **Detección por dominio** (`src/platform.js#resolveHost`): dominio registrado, `<slug>.tureservachile.cl`, o `<slug>.localhost` en desarrollo. `tureservachile.cl` = página de la plataforma (`themes/platform/`).
- **Aislamiento** (`src/tenancy.js`): cada petición corre dentro de su cliente (AsyncLocalStorage); `db` (src/db.js) es un proxy a la base del cliente actual y falla si no hay cliente.
- **Diseño:** `themes/base/` = tema genérico configurable desde el panel → **Mi sitio** (colores, tipografías de una lista, logo, portada, textos, lugares, secciones activables, SEO). Contenido en tabla `content` (JSON validado por `src/content.js`); variables de plantilla en `src/site-render.js` (`{{x}}` escapado, `{{{x}}}` HTML generado con esc, `<!--section:x-->`). `/theme.css` por cliente.
- **Diseño a medida:** `tenants/<slug>/views/` reemplaza vistas del tema base; `pages.json` = títulos; `public/` = medios; `seed.js` = datos iniciales (cabañas, extras, ajustes, contenido). Conguillío tiene todas sus páginas a medida.
- **Fotos subidas:** `DATA_DIR/uploads/<slug>/` servidas en `/uploads/…`; se reducen a 2000 px en el navegador; el servidor valida la firma del archivo (JPG/PNG/WEBP), máx. 6 MB y 400 fotos por cliente.
- **Panel:** pestañas *Mi sitio*, *Alojamientos y precios* (crear/eliminar, tipo, galería) y *Pagos*.
- **Pagos por cliente (F3):** credenciales Webpay/Mercado Pago de CADA cliente en panel → Pagos, cifradas AES-256-GCM (`src/secrets.js`, tabla `secrets`, clave maestra `SECRETS_KEY`; en dev se genera `data/.secrets.key`). Nunca se devuelven ni se auditan. `src/payment-config.js` decide qué métodos están listos; modos de prueba sólo fuera de producción o con `ALLOW_TEST_PAYMENTS=true` (aviso visible en el sitio). Ya no hay credenciales de pago en .env.
- **Correos por cliente:** remitente con nombre del alojamiento, *responder a* su email, colores de su marca, botón "Enviar correo de prueba" en Ajustes.
- `src/`: config, platform, tenancy, db, seed (genérico), booking-core, webpay, mercadopago, mail, auth, countries, routes/{public,payments,admin}.
- **Superadmin (F4):** `/superadmin` sólo en el dominio de la plataforma (`tureservachile.cl`; en dev `http://plataforma.localhost:3000/superadmin`, credenciales en .env SUPER_ADMIN_*). Login + 2FA TOTP obligatorio (`src/totp.js`, secreto cifrado con SECRETS_KEY). Crear clientes, dominios, admin con contraseña temporal, suspender/reactivar, descargar respaldo (.db), archivar (mueve la base a `tenants/_archivados`). Tablas en platform.db: superadmins, super_sessions, platform_audit. Crear cuenta: `npm run superadmin -- <email> <pass>`. Sólo útil en modo multi (no en los despliegues single de Hostinger).
- **Airbnb/Booking (iCal, F7 parcial):** `src/ical.js`. Exporta `/ical/<alojamiento>-<token>.ics` (token secreto por alojamiento, regenerable; sin datos de huéspedes; incluye reservas, bloqueos e importados). Importa .ics externos (tablas `ical_sources`/`ical_events`) que bloquean disponibilidad. Sincroniza al consultar disponibilidad (espera máx. 3 s), antes de crear reservas (máx. 6 s), cuando Airbnb/Booking leen el .ics y en la limpieza periódica. Protección SSRF (https, sin IPs privadas, 2 MB, 15 s). Panel → pestaña "Airbnb / Booking"; en Calendario se ven en rosado.
- Scripts: `npm run tenant -- list|create|add-domain|remove-domain|suspend|activate`, `npm run create-admin -- <cliente> <email> <pass>`.
- Pruebas: `npm test` (30: reservas, aislamiento, fotos, Mi sitio, credenciales cifradas, superadmin e iCal). Dev: preview "conguillio" → http://localhost:3000 (Conguillío, admin en .env ADMIN_*) y http://demo.localhost:3000 (Hostal Demo con tema genérico, admin en .env DEMO_ADMIN_*).

## Decisiones
- Precios siempre calculados en servidor; extras por id+cantidad.
- Tinaja = extra "por noche elegida" $35.000; promo "1 noche de tinaja a $1" con 3+ noches.
- Colores originales (navy #002E5D, azul #397DCF); Nunito Sans + Montserrat (sustitutos de Proxima Nova / Lulo).
- Pagos: Webpay Plus (si el dueño lo activa), Mercado Pago Checkout Pro, y transferencia/pago directo con confirmación manual en el panel. Se activan en Ajustes del panel / .env.

## Pendientes del dueño / Sebastián
- [x] Hostinger: plan de Sebastián = **Unlimited Web Hosting** (= Business) → soporta Node.js (hasta 5 apps, Node 22/24). Límites: 120 s por petición, sin workers permanentes (la expiración de reservas ya se hace en cada petición, OK). Poner `DB_PATH` fuera de la carpeta que se redespliega.
- [x] Despliegue de PRUEBA en Hostinger: **en línea** en https://enriched-lightseagreen-penguin-44.hostingersite.com (2026-11-27). ✅ Persistencia confirmada: la reserva de prueba CCMWZOKMTDC1EB sobrevivió al redespliegue (datos en ~/tureserva-data). TRUST_PROXY=3 configurado y verificado (`/api/health` → clientIpResolved: true). Datos persistieron en 3 redespliegues. Lecciones: Hostinger carga server.js como módulo (no usar sólo require.main); BASE_URL ahora opcional.
  - ⚠️ El sitio de prueba usa el WhatsApp/teléfono/email de Sebastián (Panel → Ajustes) para pruebas. **Antes de entregar, volver a los del dueño** (+56 9 7358 2671 · cabanasconguillio@gmail.com). En Hostinger no hay SMTP: no se envían correos.
  - Config: Web App Node.js desde GitHub, Root directory `app`, entry `server.js`, Node 24, dominio temporal hostingersite.com, **modo single (Conguillío)**, variables importadas desde `app/.env.hostinger` (local, ignorado por git; trae SECRETS_KEY y admin generados; falta poner BASE_URL). Datos en `~/tureserva-data` (fuera de la carpeta que Hostinger reemplaza). Verificar con `/api/health` y que una reserva sobreviva a un redeploy.
  - Hostinger: cada dominio/subdominio = un sitio separado; la app "duerme" sin tráfico; no hay workers permanentes ni puertos propios; límite 120 s por petición.
- [x] **Web comercial publicada (2026-11-28): https://tureservachile.cl** (y www). Sitio estático en Hostinger (`public_html`, contenido de `tureservachile-web.zip`), SSL activo, http→https 301. DNS: NIC Chile → nameservers Hostinger `horizon.dns-parking.com` / `orbit.dns-parking.com` (la zona DNS se administra en hPanel; ahí se crean los subdominios `<cliente>.tureservachile.cl`). Correo **contacto@tureservachile.cl operativo** (MX Hostinger, SPF y DKIM listos). Para actualizar la web: rehacer el zip y subirlo/extraerlo en `public_html`.
  - [ ] Opcional: registro DMARC (TXT `_dmarc` = `v=DMARC1; p=none; rua=mailto:contacto@tureservachile.cl`) para mejor entrega de correos.
  - Idea: los correos de las webs de clientes pueden salir por SMTP de Hostinger (smtp.hostinger.com:465) con un buzón del dominio, en vez de Gmail.
- [ ] Método de pago: Mercado Pago (Access Token) y/o Webpay producción → ingresarlos en Panel → Pagos del cliente; datos bancarios también ahí.
- [ ] Probar Mercado Pago con credenciales TEST- (implementado, sin probar).
- [ ] Confirmar precios (hoy los de Wix: $89.989/noche, Lleuque $100.000, +$10.000 por huésped sobre 2).
- [ ] Confirmar política de cancelación (borrador tipo en `/condiciones`: 100% ≥15 días, 50% 14–7 días, 0% <7).
- [ ] SMTP: falta SMTP_PASS (contraseña de aplicación Gmail de Sebastián). Al entregar, cambiar OWNER_EMAIL a cabanasconguillio@gmail.com.

## Historial
- 2026-11-27 · v1: sitio completo, reservas, Webpay integración probado OK, panel admin, seguridad, 7 pruebas.
- 2026-11-28 · Sincronización iCal con Airbnb/Booking (exportar/importar, panel, SSRF). 30 pruebas OK.
- 2026-11-28 · F4 (superadmin con 2FA) + redirecciones 301 de Wix. 26 pruebas OK. Siguiente: F5 (infra: VPS o probar dominios aparcados en Hostinger con tureservachile.cl) / F7 (sincronizar calendario con Airbnb/Booking por iCal).
- 2026-11-27 · F3 (pagos y correos por cliente): credenciales cifradas por cliente en panel → Pagos, modos de prueba controlados, correos con marca + correo de prueba. 21 pruebas OK. Siguiente: primer despliegue de prueba en Hostinger (F5 parcial) o F4 superadmin.
- 2026-11-27 · F2 (temas y contenido): tema base genérico + Mi sitio + biblioteca de fotos + crear alojamientos; Conguillío movido a diseño a medida (sin cambios visibles). 18 pruebas OK. Siguiente: F3 (credenciales de pago y correos por cliente) o primer despliegue de prueba en Hostinger.
- 2026-11-27 · F0+F1 (plataforma multi-cliente): repo git, tenants por dominio, base por cliente, carpetas themes/base + tenants/<slug>, página tureservachile.cl provisoria, scripts de clientes, 15 pruebas OK. Subido a GitHub (privado): https://github.com/sebavelasquez/tu-reserva-chile (rama main). Siguiente: F2 (temas y contenido por cliente).
- 2026-11-27 · v2: feedback de Sebastián (todo hecho y probado en navegador salvo Mercado Pago real):
  - Video dron de Wix en portada (sección "Conoce el lugar", `media/video-cabanas.mp4`, carga al hacer clic).
  - Botón "volver arriba".
  - Calendario: popovers montados en <body> con posición fija → se abren en la vista actual, ya no los tapa el header (causa de la flecha "rota"); tras elegir llegada pasa solo a salida; luego abre huéspedes.
  - "Ver fotos y detalles" abre en la misma ventana con "← Volver a resultados" y fechas precargadas.
  - Datos del huésped: País (lista con código telefónico automático), "RUT / DNI" (valida DV sólo si tiene formato RUT).
  - Pagos: Webpay + Mercado Pago + transferencia (retención 24 h, datos bancarios, confirmación manual en el panel, correos). Reembolsos por pasarela en el panel.
  - Email visible en Contacto; borrador tipo de cancelación; correo de pruebas → Sebastián.

## Operación (acordado 2026-11-28)
- **Fuente de verdad:** carpeta local = GitHub tras cada push. NO están en GitHub: `app/.env`, `app/.env.hostinger` (SECRETS_KEY + admin de la prueba → respaldar en gestor de contraseñas), `app/data/` (bases locales), `media_raw/`. Otro PC: `git clone` + leer este archivo.
- **Datos locales ≠ producción:** lo que se carga en el panel local no viaja a Hostinger; el contenido de cada cliente se carga en SU panel publicado. Por GitHub viaja sólo código y diseños a medida.
- **Si el dueño acepta:** definir precios/cancelación/medio de pago → sitio de producción (ALLOW_TEST_PAYMENTS=false, SMTP, base limpia) → admin del dueño → restaurar su contacto en Ajustes → credenciales de pago → pago real mínimo + reembolso → redirecciones 301 de URLs Wix (✅ hechas: `tenants/conguillio/redirects.json`; otros clientes pueden tener su propio redirects.json) → DNS en Wix → Search Console → capacitación → recién entonces cancelar Wix.
- **Nuevo cliente (tema base):** reunir logo/fotos/textos/unidades/precios/contacto/pago → nuevo Web App en Hostinger (modo single, DEFAULT_TENANT=<slug>, mismo repo) → `<slug>.tureservachile.cl` o dominio propio → crear admin → cargar todo en su panel (Mi sitio, Alojamientos, Pagos, Ajustes). Diseño a medida = carpeta `tenants/<slug>/` en el repo.
- **Modelo de negocio propuesto (referencial, validar):** implementación única (tema base ~150–300 mil CLP; a medida ~400–800 mil) + mensualidad ~15–35 mil CLP (hosting, SSL, respaldos, actualizaciones, soporte y cambios menores); cambios mayores por hora/paquete. Opción "servidor propio" con pago único más alto sin mantención.
- **Referencia Wix (captura 2026-11-28, USD/mes, precio normal → promo 1er año):** Light 9 (no acepta pagos) · Core 14→7 · Business 27→13,5 · Business Elite 48→24. Para reservar y cobrar se necesita Core o superior (~13–26 mil CLP/mes a precio normal). Propuesta: Plan Esencial ~19.990/mes (tema base) y Plan Pro ~29.990/mes (diseño a medida); anual = 10 meses; implementación base ~190 mil, a medida ~490 mil.
- **2026-11-28 · Prueba de dominios aparcados en Hostinger: NO disponible para Web Apps Node.js** (menú Dominios del sitio sólo ofrece Redirecciones). Conclusión: en el plan compartido, 1 app Node = 1 dominio → cada cliente = un Web App en modo single (máx. 5). Multi-cliente real (superadmin, muchos dominios en una app) queda para un VPS. `tureservachile.cl` (NIC Chile, sin DNS aún) → usarlo para la web comercial de la plataforma.
- **2026-11-28 · Web comercial `marketing/`** (estática, para tureservachile.cl): beneficios, calculadora de ahorro en comisiones, funciones, ejemplo en vivo (sitio de prueba), cómo trabajamos, planes (Esencial $19.990 + $190.000 · Pro $29.990 + $490.000), preguntas y contacto. Contacto/precios/enlace demo en el objeto `SITE` de `marketing/main.js` (hoy WhatsApp de Sebastián y contacto@tureservachile.cl, que aún no existe). Para publicar: `marketing/LEEME.md` + `tureservachile-web.zip` (no versionado). Preview: config "marketing" (puerto 4000).
- **2026-11-28 · Web comercial v2:** blanco/lima (#c8f542)/negro, Montserrat, logo casita (lima), portada fija con simulación de búsqueda guiada por scroll (7 etapas; en celular se reproduce sola), 8 funciones con íconos lineales y efecto al pasar el mouse, ejemplo en vivo = **iframe de la web de Conguillío dentro del teléfono** (el servidor permite enmarcar páginas públicas sólo desde https://tureservachile.cl y www; admin/API/superadmin siguen bloqueados), pasos "Paso 1…4" con línea de progreso, botón WhatsApp con ícono completo.
- **2026-11-28 · Web comercial v3:** el teléfono ahora muestra un **video** (`marketing/media/ejemplo-celular.mp4`, 2 MB, sin audio, sacado de `media_raw/Screenrecording.mp4`; se reproduce sólo cuando está a la vista) en vez del iframe. Los pasos 1→4 van más lentos: en escritorio la sección queda fija (300vh) y avanza con el scroll. URL ficticia de la portada: `tualojamiento.tureservachile.cl` (formato real de subdominio por cliente). El zip se arma con rutas `/` (Compress-Archive de Windows usa `\` y Hostinger lo descomprime mal). Video del teléfono: se recorta el original con ffmpeg `crop=438:596:0:10` (quita la franja sobre el menú y todo lo de abajo: aviso amarillo "modo de prueba", botones WhatsApp/subir). En la página el teléfono tiene barra de estado (9:41), la web con 8 px de margen y esquinas redondeadas (`.phone__page`, aspect-ratio 438/596) y abajo una barra tipo Safari en HTML/CSS con `tualojamiento.tureservachile.cl`. Si se cambia el video, mantener ese recorte o ajustar el aspect-ratio.
