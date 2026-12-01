# Publicar Canto de Robles en Hostinger

Segundo Web App de Node.js en la misma cuenta de Hostinger, con el **mismo repositorio** que Conguillío pero otras variables. Cada Web App muestra un solo cliente (modo single).

**Lo que necesitas a mano**
- Las variables en `app/.env.hostinger-canto`. Es un archivo de tu PC que no está en GitHub, porque trae la clave `SECRETS_KEY` y la contraseña del admin.
- El código ya está en `main` en GitHub (`sebavelasquez/tu-reserva-chile`).

---

## 1. Crear el Web App

En hPanel → **Sitios web** → **Agregar sitio web** → **Web App de Node.js**, con la misma configuración que Conguillío:

| Campo | Valor |
|---|---|
| Origen | GitHub → `sebavelasquez/tu-reserva-chile`, rama `main` |
| Directorio raíz (Root directory) | `app` |
| Archivo de entrada | `server.js` |
| Versión de Node | 24 |
| Dominio | por ahora el temporal `*.hostingersite.com` (en el paso 6 se pone el definitivo) |

Hostinger permite hasta 5 Web Apps. Con este van 2: Conguillío y Canto de Robles.

## 2. Variables de entorno

Antes del primer despliegue, entra a **Variables de entorno**, usa **Importar** y elige `app/.env.hostinger-canto`. Si no hay opción de importar, cópialas a mano una por una:

| Variable | Valor | Para qué |
|---|---|---|
| `NODE_ENV` | `production` | |
| `TENANT_MODE` | `single` | Este Web App muestra un solo cliente |
| `DEFAULT_TENANT` | `canto-de-robles` | Cuál cliente mostrar |
| `DATA_DIR` | `~/canto-data` | Reservas y ajustes de **este** sitio, fuera de la carpeta que Hostinger reemplaza en cada despliegue. No debe ser `~/tureserva-data`, que es la de Conguillío |
| `BASE_URL` | dejar el placeholder por ahora | Mientras diga REEMPLAZAR se ignora y se usa el dominio de la visita |
| `PLATFORM_NAME` | `Tu Reserva Chile` | |
| `PLATFORM_DOMAIN` | `tureservachile.cl` | |
| `TRUST_PROXY` | `1` | En el subdominio hay un solo proxy delante de la app (`forwardedHops: 1`). Con 3, un visitante podría inventar su IP con la cabecera X-Forwarded-For y saltarse el límite de intentos de login |
| `ALLOW_TEST_PAYMENTS` | `false` | Pagos reales; la transferencia funciona igual |
| `SECRETS_KEY` | (la del archivo) | **La misma de Conguillío.** No la cambies, porque hace falta para pasar todo a un VPS más adelante |
| `ADMIN_EMAIL` | `admin@tureservachile.cl` | Usuario del panel |
| `ADMIN_PASSWORD` | (la del archivo) | Solo se usa en el primer arranque para crear ese usuario. Guárdala en tu gestor de contraseñas |

Después, **Desplegar**.

## 3. Comprobar que quedó en línea

1. Abre `https://<dominio-temporal>/api/health`. Debe responder `"ok":true` y `"storage":"ok"`.
   - Revisa también `"clientIpResolved": true`, y que `forwardedHops` coincida con `TRUST_PROXY`.
   - Prueba anti-suplantación: `curl -H "X-Forwarded-For: 203.0.113.9" https://<dominio>/api/health` debe dar `"clientIpResolved": false`. Eso significa que la IP inventada se ignora. Si da `true`, `TRUST_PROXY` está demasiado alto.
2. Abre la portada. Debe verse el video del Salto El Claro y "Canto de Robles". Revisa **La Cabaña**, **Qué hacer en Pucón** y **Contacto**.
3. Abre `https://<dominio-temporal>/admin` e inicia sesión con `ADMIN_EMAIL` y `ADMIN_PASSWORD`.
4. Cuando el login funcione, puedes **borrar `ADMIN_PASSWORD`** de las variables. El usuario ya quedó guardado en la base.

> Probado en el PC con estas mismas variables: portada, La Cabaña, Qué hacer, Contacto y Reservar responden; están las 27 fotos, $70.000 la noche y mínimo 2 noches; el login del admin funciona y los datos quedan en su propia carpeta.

## 4. Completar el panel (`/admin`)

El sitio en línea parte **limpio**, solo con los datos de `seed.js`. Lo que cargaste en tu PC no viaja: las reseñas escritas y la reserva de prueba hay que ingresarlas de nuevo.

- **Ajustes:** WhatsApp, teléfono y email de Sandra. Mientras no estén, queda tu WhatsApp.
- **Pagos:** datos bancarios para la transferencia (hoy dicen "[completar]"). Mercado Pago se activa aquí cuando Sandra tenga su Access Token.
- **Mi sitio → Opiniones reales:** pegar las reseñas.
- **Airbnb / Booking:** **importante, porque la cabaña también se arrienda en Airbnb.**
  - Pega aquí el enlace iCal de exportación del calendario de Airbnb. Así las fechas que se arriendan en Airbnb aparecen como ocupadas en la web.
  - Copia el enlace de exportación de la web y pégalo en Airbnb, en Disponibilidad → Sincronizar calendarios → Importar.
  - Así no hay reservas dobles.

## 5. Prueba final

1. Haz una reserva de prueba con transferencia. Debe mostrar el código de reserva y los datos bancarios.
2. En **Reservas**, revisa que aparezca y cancélala. Si no la cancelas, vence sola en 24 h.
3. Vuelve a desplegar desde hPanel y comprueba que la reserva sigue ahí. Eso confirma que los datos están en `~/canto-data` y no se borran.

## 6. Dominio definitivo (cuando exista)

- Puede ser un dominio propio de Sandra o un subdominio, por ejemplo `cantoderobles.tureservachile.cl`. El subdominio se crea en la zona DNS de hPanel, porque `tureservachile.cl` ya usa los DNS de Hostinger.
- Conecta el dominio al Web App en hPanel y espera el SSL.
- Cambia `BASE_URL` a `https://<dominio>` y vuelve a desplegar.

## Correos

Los avisos de reserva salen por el SMTP de Hostinger con el buzón **`contacto@tureservachile.cl`**, que es el único operativo (`reservas@` no existe). Variables en el Web App (no están en `app/.env.hostinger-canto`):

```
SMTP_HOST=smtp.hostinger.com
SMTP_PORT=465
SMTP_SECURE=true
SMTP_USER=contacto@tureservachile.cl
SMTP_PASS=<contraseña del buzón>
MAIL_FROM="Canto de Robles <contacto@tureservachile.cl>"
```

`MAIL_FROM` debe usar el mismo buzón que `SMTP_USER`. Si falta, el código usa `contacto@tureservachile.cl` por defecto (`src/config.js`).

## Cómo se actualiza

Cada `git push` a `main` actualiza **los dos** Web Apps (Conguillío y Canto de Robles), si tienen el despliegue automático activado. Los datos de cada uno no se tocan: están en `~/tureserva-data` y `~/canto-data`.
