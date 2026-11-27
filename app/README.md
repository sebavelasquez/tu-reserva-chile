# Tu Reserva Chile — plataforma de webs de reserva

> Cliente nº 1: Cabañas Conguillío. Arquitectura multi-cliente: ver `../PROGRESO.md` y `../PLAN_PLATAFORMA.md`.


Sitio nuevo con reservas online, extras/promociones, pago con **Webpay Plus**, **Mercado Pago** o **transferencia** (confirmación manual) y panel de administración.

- **Stack:** Node.js ≥ 22.13 + Express 5 + SQLite (incluido en Node, sin instalar nada aparte). HTML/CSS/JS sin frameworks ni build.
- **Diseño:** colores del sitio original (navy `#002E5D`, azul `#397DCF`, celeste `#6AA4E9`, turquesa `#41BAAE`), tipografías Nunito Sans (en vez de Proxima Nova) y Montserrat (en vez de Lulo Clean). Estructura basada en `DESIGN.md`: hero con foto/video redondeado y buscador tipo píldora.
- **Contenido:** textos, fotos y video descargados de cabanasconguillio.com (8 alojamientos con sus fotos reales).

## Correr en local

```powershell
cd app
npm install
npm run dev
```

Abre http://localhost:3000 (Cabañas Conguillío). El panel está en http://localhost:3000/admin
(el usuario de desarrollo está en `app/.env`: `ADMIN_EMAIL` / `ADMIN_PASSWORD`).

Otros clientes en local: `http://<cliente>.localhost:3000`. Gestión: `npm run tenant -- list`, `npm run tenant -- create <slug> "Nombre"`, `npm run create-admin -- <slug> <email> <contraseña>`.

Pruebas automáticas de precios y disponibilidad: `npm test`.

### Probar un pago (ambiente de integración de Transbank)
Con `WEBPAY_ENV=integration` se usan las credenciales públicas de prueba. Datos de prueba de Transbank:
- Tarjeta VISA `4051 8856 0044 6623`, CVV `123`, cualquier fecha futura.
- En el "banco" simulado: RUT `11.111.111-1`, clave `123`.

## Páginas

| Ruta | Contenido |
|---|---|
| `/` | Inicio: hero con video + buscador de fechas, bienvenida de Joel, alojamientos con scroll horizontal, promo, cifras, panoramas, ubicación |
| `/sobre-mi` | Historia de Joel y del territorio |
| `/cabanas` y `/cabanas/:slug` | Listado con filtro y detalle con galería, calendario de disponibilidad y cotización |
| `/que-hacer` | Qué hacer en Conguillío y Melipeuco |
| `/contacto` | WhatsApp, email, mapa y formulario |
| `/reservar` | Flujo: fechas → alojamiento → extras/promos → datos → Webpay |
| `/reserva/resultado` | Confirmación o error del pago |
| `/condiciones` | **Borrador** de condiciones de reserva (revisar la política de cancelación) |
| `/admin` | Panel de administración |

## Panel de administración
- **Resumen:** ingresos del mes, ocupación, próximas llegadas.
- **Calendario:** ocupación de las 8 unidades; clic en dos días libres → bloquear o crear reserva manual; clic en una reserva → detalle.
- **Reservas:** búsqueda, detalle, cancelar, **reembolso por Webpay**.
- **Cabañas y precios:** precio semana / fin de semana, capacidad, huéspedes incluidos y cobro adicional, noches mínimas, ocultar.
- **Temporadas:** precio especial por rango de fechas (y mínimo de noches).
- **Extras y promos:** p.ej. *Tinaja privada* ($35.000 por noche elegida) y *Promo: 1 noche de tinaja a $1* (sólo con 3+ noches). Se pueden crear otros (leña, desayuno, late check-out…), con precio tachado, fechas de validez y mínimo de noches.
- **Mensajes**, **Ajustes** (horarios, retención de pago, contacto), cambio de contraseña y registro de actividad.

## Seguridad implementada
- Precios **siempre calculados en el servidor**; el navegador sólo envía ids y cantidades. Al confirmar, se verifica que Webpay autorizó **el mismo monto y la misma orden** (`response_code = 0`, `AUTHORIZED`).
- Retención de fechas durante el pago (25 min por defecto) en transacción atómica: no hay doble reserva. Si la retención venció y otro tomó las fechas, el pago se **reversa automáticamente**.
- Manejo de todos los retornos de Webpay: pago normal, anulación del usuario, timeout y error de formulario. Confirmación idempotente.
- Admin: contraseñas con bcrypt (mín. 12 caracteres), sesión en cookie `HttpOnly` + `SameSite=Strict` (+ `Secure` y prefijo `__Host-` en producción), expiración 8 h, **token CSRF** en cada cambio, límite de 8 intentos fallidos por 15 min, mensaje de error que no revela si el email existe, registro de auditoría.
- Cabeceras: CSP estricta (sin scripts inline, formularios sólo hacia el sitio y Webpay), HSTS en producción, `X-Content-Type-Options`, anti-iframe, `Referrer-Policy`, `Permissions-Policy`.
- Validación de entradas con zod, SQL parametrizado, escape de todo dato mostrado (probado con intentos de XSS), límite de tamaño de peticiones, rechazo de peticiones de otros orígenes, rate limit en API, reservas y contacto, honeypot anti-bots, RUT con dígito verificador.
- `npm audit`: 0 vulnerabilidades.

## Métodos de pago
Cada alojamiento los configura en **Panel → Pagos** con SUS credenciales (el dinero va directo a su cuenta). Se guardan cifradas con `SECRETS_KEY` y nunca se vuelven a mostrar.
- **Webpay Plus:** código de comercio (12 dígitos) + API Key que entrega Transbank al pasar a producción.
- **Mercado Pago (Checkout Pro):** Access Token de producción (botón "Probar conexión"). Cada pago se verifica consultando la API de Mercado Pago. *Aún no probado con una cuenta real.*
- **Transferencia:** fechas retenidas N horas; el dueño confirma en Reservas → "Confirmar pago recibido".
- Modos de prueba (Webpay integración, tokens `TEST-`): sólo en desarrollo o con `ALLOW_TEST_PAYMENTS=true`; el sitio muestra "Sitio en modo de prueba".

## Pasar a producción
1. **Hosting en Hostinger:** plan **Business** o **Cloud** (los únicos con apps Node.js; versiones 22.x/24.x). Crear la app Node.js desde hPanel, comando de inicio `npm start`. Poner `DB_PATH` en una carpeta fuera del directorio que se reemplaza en cada despliegue.
2. Copia `.env.example` a `.env` en el servidor: `NODE_ENV=production`, `BASE_URL=https://www.cabanasconguillio.com`, `TRUST_PROXY=1`, `DB_PATH` en el disco persistente.
3. **Pagos:** define `SECRETS_KEY` (ver `.env.example`) y que cada dueño ingrese sus credenciales en su panel → Pagos. Para Webpay, Transbank pide un proceso de validación antes de entregar las credenciales de producción. URL de retorno: `https://<dominio>/api/webpay/return`.
4. **Correo** (confirmaciones al huésped y aviso al dueño): completa `SMTP_*` (p. ej. Gmail con contraseña de aplicación). Hoy, en local, `OWNER_EMAIL` apunta al correo de Sebastián para pruebas; falta `SMTP_PASS`. Cambiar a cabanasconguillio@gmail.com al entregar.
5. Crea el admin real del cliente: `npm run create-admin -- conguillio correo@dominio.cl "Contraseña-larga-y-segura"` y no dejes `ADMIN_PASSWORD` en el `.env`.
6. Apunta el dominio al nuevo hosting (DNS) y activa HTTPS.
7. Respalda periódicamente el archivo de base de datos.
