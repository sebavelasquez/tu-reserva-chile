# Lanzar Cabañas Conguillío en cabanasconguillio.com

Pasos para crear el sitio definitivo en el Hostinger de Sebastián y apuntar hacia él el dominio de Joel, que sigue en Wix.

**Hasta la etapa 5, la web actual de Joel no cambia.** Las etapas 1 a 4 se pueden hacer con calma. No empezar antes de que Joel acepte.

## Antes de empezar

**Respuestas de Joel**
- [ ] ¿Cobra el 50% o el total al reservar? **Si es el 50%, detenerse aquí:** la web cobra el total y hay que desarrollarlo antes.
- [ ] Política de cancelación, y qué pasa si cierra el parque.
- [ ] Precios, temporadas y mínimo de noches.
- [ ] Datos bancarios para transferencias.
- [ ] Reservas futuras que ya tiene, y si publica en Airbnb o Booking.
- [ ] Email que quiere mostrar en la web y usar para entrar al panel.

**De la cuenta de Wix**
- [ ] Foto de los registros DNS actuales.
- [ ] Confirmado que los registros A y CNAME tienen la opción Editar.
- [ ] Renovación automática del **dominio** activada (vence el 16-05-2027).

**De Sebastián**
- [ ] El archivo `app/.env.hostinger-conguillio-definitivo`. Está solo en su Mac, porque trae claves. Respaldarlo en el gestor de contraseñas.
- [ ] La contraseña del buzón `contacto@tureservachile.cl`.

---

## 1. Crear el sitio en Hostinger

En hPanel → **Sitios web** → **Agregar sitio web** → **Web App de Node.js**:

| Campo | Valor |
|---|---|
| Origen | GitHub → `sebavelasquez/tu-reserva-chile`, rama `main` |
| Directorio raíz | `app` |
| Archivo de entrada | `server.js` |
| Versión de Node | 24 |
| Dominio | **el temporal** `*.hostingersite.com` |

Se parte con el dominio temporal para revisar todo antes del cambio. `cabanasconguillio.com` se conecta en la etapa 5.

## 2. Variables de entorno

**Antes del primer despliegue**, importar `app/.env.hostinger-conguillio-definitivo` o copiar cada valor:

| Variable | Valor | Para qué |
|---|---|---|
| `NODE_ENV` | `production` | |
| `TENANT_MODE` | `single` | Este sitio muestra un solo cliente |
| `DEFAULT_TENANT` | `conguillio` | Cuál cliente |
| `DATA_DIR` | `~/conguillio-data` | ⚠️ **La más importante.** Sin ella, el sitio usaría la misma base que la demo (`~/tureserva-data`) y mezclaría las reservas |
| `BASE_URL` | vacía | Se completa en la etapa 5. Antes de eso, el panel y las reservas no funcionarían en el dominio temporal |
| `PLATFORM_NAME` | `Tu Reserva Chile` | |
| `PLATFORM_DOMAIN` | `tureservachile.cl` | |
| `TRUST_PROXY` | `1` | Se comprueba en las etapas 3 y 5 |
| `ALLOW_TEST_PAYMENTS` | `false` | Solo pagos reales |
| `SECRETS_KEY` | la del archivo | Es **la misma** de los otros sitios, para poder pasar todo a un VPS. No cambiarla: cifra las credenciales de pago |
| `ADMIN_EMAIL` | `joelvelasquez2010@gmail.com` | Cuenta Dueño de Joel. Cambiarla **antes** del primer arranque si prefiere otro email |
| `ADMIN_PASSWORD` | la del archivo | Contraseña inicial de Joel. Solo se usa en el primer arranque |
| `SUPPORT_EMAIL` | `soporte@tureservachile.cl` | Cuenta de soporte protegida |
| `SUPPORT_PASSWORD` | la del archivo | Distinta de la demo |
| `SMTP_HOST` | `smtp.hostinger.com` | Correos automáticos |
| `SMTP_PORT` | `465` | |
| `SMTP_SECURE` | `true` | |
| `SMTP_USER` | `contacto@tureservachile.cl` | |
| `SMTP_PASS` | **escribirla en Hostinger** | Contraseña del buzón. Viene vacía en el archivo |
| `MAIL_FROM` | `Tu Reserva Chile <contacto@tureservachile.cl>` | |

`OWNER_EMAIL` no se agrega: desviaría los avisos de Joel. Si hace falta para ensayar, borrarla y reiniciar antes de la etapa 5.

Luego, **Desplegar**.

## 3. Comprobar que funciona

1. Abrir `https://<dominio-temporal>/api/health`. Debe decir `"ok":true`, `"storage":"ok"` y **`"bookings":0`**. Si hay reservas, está usando la base de la demo: revisar `DATA_DIR`.
2. En la misma respuesta, `clientIpResolved` debe ser `true`. Si es `false`, poner en `TRUST_PROXY` el número de `forwardedHops` y reiniciar.
3. Comprobar que nadie pueda inventar su dirección. Debe responder `"clientIpResolved":false`:
   ```
   curl -H "X-Forwarded-For: 203.0.113.9" https://<dominio-temporal>/api/health
   ```
4. Entrar a `/admin` con la cuenta de Joel y con la de soporte, en ventanas distintas.
5. Cuando ambas funcionen, borrar `ADMIN_PASSWORD` de Hostinger. Mantener las dos `SUPPORT_`.

## 4. Completar y ensayar

Lo cargado en la demo no pasa al sitio nuevo.

**Con la cuenta de soporte**
- [ ] **Alojamientos y precios**, **Temporadas** y **Extras y promos**: lo confirmado por Joel.
- [ ] **Ajustes:** WhatsApp, teléfono, email y horarios.
- [ ] **Mi sitio:** revisar redes y mapa.
- [ ] **Condiciones de reserva:** quitar "Borrador sujeto a confirmación" y dejar la política de Joel. Es un cambio de código: pedirlo a Claude.
- [ ] **Reservas:** ingresar las futuras como **Reserva manual**.
- [ ] **Airbnb / Booking**, si los usa: pegar aquí sus calendarios. El enlace del sitio nuevo se copia allá en la etapa 5, porque cambia con el dominio.

**Joel, con su cuenta Dueño**
- [ ] **Pagos:** sus datos de transferencia, que parten diciendo "[completar]".
- [ ] **Pagos:** su Access Token de Mercado Pago → **Probar conexión** → **Guardar pagos**.
- [ ] **Ajustes:** cambiar su contraseña.

**Ensayo**
1. **Ajustes → Enviar correo de prueba**, revisando la dirección antes de confirmar.
2. Reserva por transferencia: revisar los correos, confirmarla y cancelarla.
3. Reserva con Mercado Pago de monto chico, pagada por alguien que no sea Joel. Reembolsarla desde el panel.
4. Volver a desplegar y comprobar que las reservas siguen ahí.
5. Joel revisa todo en su celular y **da el visto bueno por escrito**.

---

## 5. Día del cambio

Elegir un día de poca demanda. El cambio puede tardar **hasta 48 horas** en llegar a todos.

**A. Evitar reservas dobles**
1. En Wix, desactivar las reservas en línea sin apagar la web. Mientras tanto, Joel reserva por WhatsApp.
2. Pasar al panel nuevo las últimas reservas de Wix.
3. Anotar el número de `bookings` que muestra `/api/health`.

**B. Conectar el dominio en Hostinger**
1. En Sitios web, junto al sitio nuevo → **Conectar dominio** → `cabanasconguillio.com`, sin `www` ni `https://`.
2. Anotar los datos DNS que muestre para el dominio y para `www`. Si pide verificar el dominio, agregar en Wix el registro TXT que indique.

**C. Cambiar los registros en Wix**

Dominios → acciones de `cabanasconguillio.com` → **Administrar registros DNS**.

| Registro | Hoy, en Wix (revisado el 23-12-2026) | Nuevo |
|---|---|---|
| **A**, nombre vacío | `185.230.63.107`, `185.230.63.171` y `185.230.63.186` | La IP de Hostinger. Borrar las tres de Wix, no solo una |
| **www** | CNAME `cdn3.wixdns.net` | Lo que indique Hostinger: suele ser un registro A con la misma IP |

No tocar los demás registros. Hoy el dominio no tiene correo propio (sin MX).

**D. Comprobar, en este orden**
1. Con datos móviles, `https://cabanasconguillio.com` muestra la web nueva, sin aviso de seguridad. Si hay aviso, esperar o activar el SSL en hPanel.
2. `/api/health` muestra el mismo número de reservas anotado en A. Repetir también los puntos 2 y 3 de la etapa 3: los proxies pueden cambiar con el dominio.
3. `https://www.cabanasconguillio.com` también abre la web nueva, sin aviso de seguridad. Mirar en qué dirección queda la barra al abrir la versión **sin** `www`:
   - **Sigue sin `www`** (lo esperado): poner `BASE_URL=https://cabanasconguillio.com`, sin barra final, y reiniciar.
   - **Cambia sola a `www`:** Hostinger está redirigiendo hacia allá. Poner `BASE_URL=https://www.cabanasconguillio.com`. Con la otra, las dos redirecciones chocarían y el sitio no abriría.

   Después de reiniciar, abrir ambas: tienen que terminar en la misma dirección. Si el navegador dice "demasiadas redirecciones", vaciar `BASE_URL` y reiniciar.
4. Iniciar sesión en el panel y hacer una reserva por transferencia entrando por `www`. Cancelarla al final.
5. Abrir una dirección antigua, como `/mi-lugar`: debe llevar a la página nueva.
6. Revisar que los enlaces de los correos abran `cabanasconguillio.com`.
7. Si usa Airbnb o Booking, copiar allá el calendario nuevo y quitar el de Wix.

## Si algo sale mal

Volver a poner en Wix los registros de la columna "Hoy", o usar la opción de restaurar los registros A y CNAME originales. La web antigua vuelve cuando el cambio se propague, también hasta 48 horas. Por eso **no se cancela Wix todavía**. Las reservas que ya entraron siguen en el panel nuevo.

## 6. Después

- [ ] Durante 48 horas, revisar a diario Reservas y Mensajes, y también Wix.
- [ ] Tras al menos **una semana** sin problemas, Joel cancela **solo el plan del sitio** en Wix, **no el dominio**.
- [ ] Agregar `cabanasconguillio.com` a Google Search Console y enviar `/sitemap.xml`.
- [ ] Eliminar la demo de Hostinger. **Nunca borrar `~/conguillio-data`.**
- [ ] Pedir el testimonio cuando la web lleve un tiempo funcionando.

---

**Ensayado en el Mac (23-12-2026)** con estas variables y una base limpia: las páginas principales, `/admin` y el ingreso de ambas cuentas funcionan, y parte con 0 reservas. También se comprobó que, con `BASE_URL` puesta, `www` lleva a la dirección principal. Los pasos de Hostinger y Wix siguen su documentación; los nombres de los botones pueden variar:
[Conectar un dominio a una app Node.js](https://www.hostinger.com/support/how-to-connect-a-custom-domain-to-a-node-js-application/) · [Apuntar un dominio a Hostinger](https://docs.hostinger.com/domains/pointing) · [Conectar un dominio de Wix a un sitio externo](https://support.wix.com/en/article/connecting-a-wix-domain-to-an-external-site) · [Restaurar registros en Wix](https://support.wix.com/en/article/resetting-your-default-a-and-cname-records)
