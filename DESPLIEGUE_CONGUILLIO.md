# Cómo lanzar la web nueva de Cabañas Conguillío

Esta guía explica, clic por clic, cómo dejar la web nueva funcionando en **cabanasconguillio.com**. No necesitas saber programar. Sigue los pasos en orden y no pases al siguiente hasta que se cumpla el **✅ Listo cuando** de cada uno.

## Lo que va a pasar, en simple

Hoy, quien escribe cabanasconguillio.com llega a la web que Joel tiene en Wix. Vamos a:

1. Crear la web nueva en Hostinger, con una dirección provisoria que nadie conoce.
2. Llenarla con los datos reales y probarla.
3. Cambiar en Wix una especie de "desvío", para que cabanasconguillio.com lleve a la web nueva.

**La web actual de Joel sigue igual hasta el paso 11.** Si te equivocas antes, los huéspedes no se enteran.

## Palabras que vas a encontrar

| Palabra | Qué significa |
|---|---|
| **Dominio** | La dirección: `cabanasconguillio.com`. Es de Joel y seguirá pagándola en Wix |
| **Hostinger** | El servicio donde va a funcionar la web nueva. Es tu cuenta |
| **Registros DNS** | El "desvío": le dicen a internet en qué servicio está la web de un dominio |
| **IP** | El número que identifica al servidor de Hostinger. Se ve así: `123.45.67.89` |
| **Variables de entorno** | Los ajustes internos del sitio, como contraseñas y nombre. Son pares: un nombre y un valor |
| **Desplegar** (*Deploy*) | Publicar el sitio en Hostinger |
| **Reiniciar** | Apagar y encender el sitio, para que tome los ajustes nuevos |
| **Panel** | La página privada donde se administran las reservas. Está en la dirección del sitio, con `/admin` al final |
| **Dirección temporal** | La provisoria que entrega Hostinger. Termina en `.hostingersite.com` |

Hostinger y Wix cambian sus botones de vez en cuando. Por eso, junto a algunos nombres va el original en inglés. Si algo no aparece como dice aquí, **no adivines**: saca una captura y mándasela a Claude.

## Los pasos de un vistazo

| Etapa | Pasos | Quién | ¿Afecta la web actual? |
|---|---|---|---|
| **A. Preparar** | 1 a 3 | Tú y Joel | No |
| **B. Crear el sitio** | 4 a 6 | Tú | No |
| **C. Llenarlo y probarlo** | 7 a 9 | Tú y Joel | No |
| **D. Hacer el cambio** | 10 a 13 | Tú y Joel, juntos | **Sí** |
| **E. Cerrar** | 14 y 15 | Tú y Joel | No |

---

# Etapa A · Preparar

## Paso 1. Pregúntale esto a Joel

Anota las respuestas aquí o en tu celular:

- [ ] ¿Aceptó la propuesta?
- [ ] Al reservar, ¿quiere cobrar **el total** o **el 50%**?
- [ ] Si alguien cancela, ¿cuánto devuelve y hasta cuántos días antes?
- [ ] ¿Qué pasa si cierra el parque?
- [ ] ¿Cuánto cuesta la noche en cada cabaña y domo? ¿Cambia en temporada alta o los fines de semana?
- [ ] ¿Cuál es el mínimo de noches?
- [ ] ¿Qué email quiere usar para entrar al panel? ¿Y cuál quiere mostrar en la web?
- [ ] ¿Publica en Airbnb o Booking?
- [ ] ¿Qué reservas futuras tiene ya tomadas? De cada una: cabaña, fechas, nombre, teléfono, cantidad de personas y monto.

> ⛔ **Si quiere cobrar el 50%, detente aquí.** La web todavía cobra el total. Escríbele a Claude: *"Joel quiere cobrar el 50% al reservar. Hay que agregarlo antes de lanzar"*.

✅ **Listo cuando** tienes todas las respuestas.

## Paso 2. Revisa la cuenta de Wix con Joel

Solo se mira. **No cambien ni borren nada todavía.**

1. En un computador, Joel entra a [wix.com](https://www.wix.com) con su email y contraseña. Que la escriba Joel; tú no la necesitas.
2. Abran la sección **Dominios** (*Domains*) de la cuenta.
3. Busquen `cabanasconguillio.com`. Al lado hay un ícono, normalmente tres puntos. Hagan clic ahí.
4. Elijan **Administrar registros DNS** (*Manage DNS Records*).
5. Saca una foto o captura de **toda** la lista. Es tu respaldo para volver atrás.
6. Pasen el mouse sobre un registro de la sección **A (Host)**. Debe aparecer **Editar** (*Edit*). No hagan clic.
7. Vuelvan a Dominios y revisen que la **renovación automática del dominio** esté activada. Vence el 16 de mayo de 2027.

✅ **Listo cuando** tienes la foto y viste que aparece Editar. Si no aparece, mándale la captura a Claude antes de seguir.

## Paso 3. Ten a mano tus datos

1. **El archivo con los ajustes del sitio.** Ya está preparado en tu Mac. Para abrirlo, copia esta línea en la app Terminal y presiona Enter:

   ```bash
   open -e ~/Proyectos/tu-reserva-chile/app/.env.hostinger-conguillio-definitivo
   ```

   Se abre una ventana con 20 líneas, como `NODE_ENV=production`. Eso son las variables: a la izquierda del `=` va el nombre, y a la derecha, el valor.
2. **Guarda una copia** de ese texto en tu gestor de contraseñas. Trae claves, así que no lo mandes por WhatsApp, correo ni chat.
3. **La contraseña del correo** `contacto@tureservachile.cl`.

> Si Joel quiere entrar al panel con un email distinto de `joelvelasquez2010@gmail.com`, cámbialo ahora en la línea `ADMIN_EMAIL=` y guarda. Después del paso 5 ya no sirve cambiarlo ahí.

✅ **Listo cuando** ves las 20 líneas y sabes la contraseña del correo.

---

# Etapa B · Crear el sitio en Hostinger

## Paso 4. Crea el sitio

1. Entra a [hpanel.hostinger.com](https://hpanel.hostinger.com) con tu cuenta.
2. En el menú, haz clic en **Sitios web** (*Websites*).
3. Clic en **Agregar sitio web** (*Add website*).
4. Elige **Necesito un sitio nuevo** (*I need a new site*) y luego **Aplicación web** (*Web app*).
5. Cuando pida un dominio, **no escribas cabanasconguillio.com**. Elige **Continuar con un dominio temporal** (*Continue with temporary domain*).
6. Elige **Importar repositorio de Git** (*Import your Git repository*) y luego **Continuar con GitHub** (*Continue with GitHub*).
7. Selecciona `tu-reserva-chile` y haz clic en **Siguiente** (*Next*).
8. En la pantalla de configuración (*Build settings*), deja estos valores:

   | Campo | Qué poner |
   |---|---|
   | Rama (*Branch*) | `main` |
   | Tipo de proyecto (*Framework preset*) | `Express` |
   | Versión de Node (*Node version*) | `24.x` |
   | Directorio raíz (*Root directory*) | `app` |
   | Archivo de entrada (*Entry file*) | `server.js` |

   Si tienes dudas, abre en otra pestaña la configuración del sitio de prueba de Conguillío y copia la misma.

**No lo publiques todavía.** Falta el paso 5, que se hace en esa misma pantalla.

✅ **Listo cuando** los cinco campos coinciden con la tabla.

## Paso 5. Pega los ajustes y publica

1. En la misma pantalla, busca **Variables de entorno** (*Environment variables*).
2. Vuelve a la ventana del paso 3. Selecciona todo con **Cmd + A** y copia con **Cmd + C**.
3. En Hostinger, pega con **Cmd + V** en el primer campo de nombre. Las líneas deberían repartirse solas en nombres y valores. Si no lo hacen, agrégalas de a una.
4. Busca `SMTP_PASS`, que está vacía, y escribe ahí la contraseña del correo `contacto@tureservachile.cl`.
5. Revisa estas con especial cuidado:

   | Nombre | Debe decir | Por qué importa |
   |---|---|---|
   | `DATA_DIR` | `~/conguillio-data` | ⚠️ Es donde se guardan las reservas. Si falta, se mezclan con las del sitio de prueba |
   | `DEFAULT_TENANT` | `conguillio` | Le dice al sitio qué web mostrar |
   | `ALLOW_TEST_PAYMENTS` | `false` | Acepta solo pagos reales |
   | `BASE_URL` | vacía | Se completa en el paso 12. Si Hostinger no acepta un valor vacío, no la agregues |
   | `OWNER_EMAIL` | **no debe existir** | Desviaría los avisos de Joel a otra persona |

6. Clic en **Desplegar** (*Deploy*) y espera a que termine. Puede tardar unos minutos.
7. Copia la dirección temporal que te entrega Hostinger y anótala: `https://______________________.hostingersite.com`

✅ **Listo cuando** abres esa dirección y ves la portada de Cabañas Conguillío.

<details>
<summary>Para qué sirve cada una de las 20 variables (no necesitas leerlo)</summary>

| Variable | Para qué |
|---|---|
| `NODE_ENV`, `TENANT_MODE`, `DEFAULT_TENANT` | Indican que es un sitio real y que muestra solo Conguillío |
| `DATA_DIR` | Carpeta donde se guardan reservas, precios y fotos |
| `BASE_URL` | La dirección oficial del sitio |
| `PLATFORM_NAME`, `PLATFORM_DOMAIN` | Nombre y dominio de Tu Reserva Chile |
| `TRUST_PROXY` | Ayuda al sitio a reconocer a cada visitante, para frenar a quien pruebe contraseñas |
| `ALLOW_TEST_PAYMENTS` | Permite o no pagos de mentira |
| `SECRETS_KEY` | Protege las credenciales de pago. **Nunca la cambies.** Es la misma de tus otros sitios |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Crean la cuenta de Joel la primera vez |
| `SUPPORT_EMAIL`, `SUPPORT_PASSWORD` | Crean tu cuenta de soporte protegida |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Permiten enviar los correos automáticos |

</details>

## Paso 6. Comprueba que quedó bien

**A. Que parta sin reservas**

1. Abre la dirección temporal y agrégale `/api/health` al final. Ejemplo: `https://tu-direccion.hostingersite.com/api/health`
2. Aparece una línea de texto. Busca **`"ok":true`** y **`"bookings":0`**.

> ⛔ Si `bookings` no es 0, el sitio está usando los datos de la prueba. Detente y revisa `DATA_DIR` en el paso 5.

**B. Que la seguridad esté bien ajustada**

Escríbele a Claude: *"Revisa TRUST_PROXY en https://tu-direccion.hostingersite.com"*. Te dirá si hay que cambiar algo.

**C. Que funcionen las dos cuentas**

1. Abre la dirección temporal con `/admin` al final.
2. Entra con el email de `ADMIN_EMAIL` y la contraseña de `ADMIN_PASSWORD`. Es la cuenta de Joel.
3. Abre una ventana de incógnito (en Chrome, **Cmd + Shift + N**) y entra en la misma página con `SUPPORT_EMAIL` y `SUPPORT_PASSWORD`. Es tu cuenta.

**D. Borra la contraseña inicial de Joel**

1. En Hostinger: **Sitios web** → el sitio nuevo → **Panel** (*Dashboard*) → **Variables de entorno**.
2. Borra solo `ADMIN_PASSWORD`. La cuenta de Joel ya quedó creada.
3. Clic en **Aplicar cambios** (*Apply changes*).

✅ **Listo cuando** `bookings` es 0 y pudiste entrar con las dos cuentas.

---

# Etapa C · Llenarlo y probarlo

Usa siempre la **dirección temporal**. Lo que cargaste en el sitio de prueba no pasa al nuevo: hay que escribirlo otra vez.

## Paso 7. Carga los datos

Entra a `/admin` con tu cuenta de **soporte**. Las secciones están en el menú: a la izquierda en el computador, arriba en el celular.

**Precios**
1. **Alojamientos y precios** → en la primera cabaña, **Editar**.
2. Revisa **Precio noche (dom–jue)**, **Precio noche (vie–sáb)** y **Noches mínimas**.
3. **Guardar**. Repite con cada cabaña y domo.

**Temporada alta** (si tiene)
1. **Temporadas** → **Nueva temporada**.
2. Completa las fechas y el precio por noche, y guarda.

**Tinaja y promociones**
1. **Extras y promos** → revisa los precios. Para agregar uno, **Nuevo extra**.

**Contacto y horarios**
1. **Ajustes** → revisa **WhatsApp (sólo números)**, **Teléfono visible**, **Email para avisos**, **Hora check-in** y **Hora check-out**.
2. **Guardar ajustes**.

**Mapa y redes**
1. **Mi sitio** → **Ubicación y redes**. Revisa el mapa, Instagram y Facebook.
2. **Guardar cambios**.

**Reservas que Joel ya tiene**
1. **Resumen** → **Reserva manual**.
2. Completa los datos y presiona **Crear reserva**.
3. Repite con todas. Al terminar, compara el **Calendario** con la lista de Joel, una por una.

**Calendarios de Airbnb o Booking** (si los usa)
1. En Airbnb o Booking, busca la opción de **exportar** el calendario de esa cabaña y copia el enlace.
2. En el panel: **Airbnb / Booking** → en la misma cabaña, **Agregar calendario**.
3. Pega el enlace y presiona **Agregar y sincronizar**.

**Política de cancelación**

Esto no se cambia en el panel. Escríbele a Claude: *"Actualiza las Condiciones de reserva de Conguillío con esto: …"* y pega lo que respondió Joel.

✅ **Listo cuando** los precios y el calendario coinciden con lo que te dio Joel.

## Paso 8. Joel conecta sus pagos

Lo hace **Joel con su cuenta**, porque es su dinero. Tu cuenta de soporte no ve esta sección.

**Transferencia**
1. **Pagos** → baja hasta **Transferencia bancaria**.
2. En **Datos para transferir**, reemplaza cada `[completar]` por sus datos: banco, tipo y número de cuenta, titular, RUT y email.
3. **Guardar pagos**.

**Mercado Pago**
1. Joel entra a [mercadopago.cl/developers](https://www.mercadopago.cl/developers) con su cuenta.
2. **Tus integraciones** → **Crear aplicación**. Si pide un nombre, sirve "Web Conguillío".
3. Dentro de la aplicación: **Credenciales de producción** → copia el **Access Token**. Es una clave larga: no la manden por WhatsApp.
4. En el panel: **Pagos** → **Mercado Pago** → péguenla en **Access Token de producción**.
5. **Probar conexión**. Debe aparecer el nombre de la cuenta de Joel y "(Chile)".
6. Revisen que esté marcado **Ofrecer Mercado Pago a los huéspedes** y presionen **Guardar pagos**.

**Su contraseña**
1. **Ajustes** → **Cambiar contraseña**. Joel elige una que solo Joel conozca.

✅ **Listo cuando** Mercado Pago dice "Listo" y ya no queda ningún `[completar]`.

## Paso 9. Prueba todo

**Correo**
1. **Ajustes** → **Enviar correo de prueba**. Mira la dirección que aparece y presiona **Confirmar**.
2. Revisen que llegue, también en spam.

**Reserva por transferencia**
1. Desde tu celular, haz una reserva como si fueras huésped, con tu propio email. No transfieras dinero.
2. En el panel: **Reservas** → abre esa reserva → **Confirmar pago recibido**.
3. Revisa que te llegue el correo de confirmación con la guía.
4. Abre la reserva otra vez → **Cancelar reserva**.

**Reserva con Mercado Pago**
1. Joel baja por un momento el precio de una cabaña a $1.000.
2. Alguien **que no sea Joel** la reserva y paga con su tarjeta. Mercado Pago no permite pagarse a uno mismo.
3. En el panel la reserva debe aparecer como **Pagada**.
4. Joel la abre y usa la opción de reembolsar.
5. **Vuelvan a poner el precio normal.**

**Que no se pierda nada**
1. En Hostinger: panel del sitio nuevo → **Volver a desplegar** (*Redeploy*).
2. Al terminar, revisa que las reservas sigan en el panel.

**Visto bueno**
1. Joel recorre la web en su celular.
2. Pídele que te escriba: *"Está todo bien, hagamos el cambio"*.

✅ **Listo cuando** tienes ese mensaje de Joel.

---

# Etapa D · Hacer el cambio

> **Elige bien el día:** de semana, fuera de temporada alta y con tiempo libre para ti y para Joel. El cambio puede tardar **hasta 48 horas** en llegar a todos. En ese lapso, algunas personas verán la web antigua y otras la nueva. Es normal.

## Paso 10. Evita las reservas dobles

1. Joel desactiva las **reservas en línea** en Wix, **sin apagar la web**. No conozco el botón exacto de su cuenta: si no lo encuentran, manden una captura a Claude. Otra salida es bloquear todas las fechas en el calendario de Wix.
2. Mientras tanto, Joel recibe reservas solo por WhatsApp.
3. Pasa al panel nuevo las reservas que hayan entrado a Wix desde el paso 7, con **Reserva manual**.
4. Abre `/api/health` en la dirección temporal y anota el número de `bookings`: ______

✅ **Listo cuando** ya no se puede reservar en Wix y anotaste el número.

## Paso 11. Cambia el "desvío"

Desde aquí cambia lo que ven los huéspedes. Ten a mano la foto del paso 2.

**Primero, en Hostinger**
1. **Sitios web** → busca el sitio nuevo (el de la dirección temporal, **no el de prueba**) → tres puntos **⋮** → **Conectar dominio** (*Connect domain*).
2. Escribe `cabanasconguillio.com`, sin `www` ni `https://`, y confirma.
3. Hostinger muestra los datos para conectar el dominio. Anota la **IP**: ______________
4. Si además pide un registro **TXT** para verificar el dominio, anótalo. Se agrega en Wix del mismo modo, en la sección TXT.

> ⛔ Si Hostinger solo te ofrece cambiar los **nameservers**, no lo hagas. Busca la opción de **registro A** o la IP en el panel del sitio. Si no aparece, manda una captura a Claude.

**Después, en Wix** (con Joel)
1. **Dominios** → ícono junto a `cabanasconguillio.com` → **Administrar registros DNS**.
2. En la sección **A (Host)**, clic en **+ Agregar registro** (*+ Add Record*):
   - **Nombre de host** (*Host Name*): déjalo **vacío**.
   - **Valor** (*Value*): la IP de Hostinger.
   - **Guardar** (*Save*) y luego **Guardar cambios** (*Save Changes*).
3. En esa misma sección, borra los tres registros antiguos de Wix: `185.230.63.107`, `185.230.63.171` y `185.230.63.186`. En cada uno: ícono de acciones → **Eliminar** (*Delete*).
4. En la sección **CNAME (Aliases)**, borra el registro `www`, que apunta a `cdn3.wixdns.net`.
5. Vuelve a **A (Host)** y agrega otro registro:
   - **Nombre de host:** `www`
   - **Valor:** la misma IP de Hostinger.
   - Guarda igual que antes.
6. No toques nada más.

> Si Hostinger te indicó otro valor para `www`, usa el de Hostinger.

**Así debe quedar**

| Sección | Nombre de host | Valor |
|---|---|---|
| A (Host) | (vacío) | IP de Hostinger |
| A (Host) | `www` | IP de Hostinger |

✅ **Listo cuando** la lista de Wix coincide con esta tabla. Saca otra foto.

## Paso 12. Espera y comprueba

**A. ¿Ya llegó el cambio?**
1. En tu celular, **apaga el wifi** y usa los datos móviles. Así evitas ver una copia antigua.
2. Abre `https://cabanasconguillio.com`.
   - **Sale la web antigua:** todavía no llega. Prueba de nuevo en una hora.
   - **Sale un aviso de "sitio no seguro":** el cambio llegó, pero falta el certificado de seguridad. Espera una hora. Si sigue, en Hostinger entra al sitio → **Seguridad** → **SSL** y mira su estado.
   - **Sale la web nueva sin avisos:** sigue con B.

**B. ¿Funciona también con www?**
1. Abre `https://www.cabanasconguillio.com`. También debe salir la web nueva, sin avisos. Si no, espera un poco más.

**C. Fija la dirección oficial**
1. Abre `https://cabanasconguillio.com` y mira cómo queda escrita arriba, en el navegador. Toca la barra para verla completa.
2. En Hostinger: sitio nuevo → **Variables de entorno** → `BASE_URL`. Escribe el valor que corresponda, sin `/` al final:

   | Arriba quedó | Escribe en `BASE_URL` |
   |---|---|
   | `cabanasconguillio.com` (lo más probable) | `https://cabanasconguillio.com` |
   | `www.cabanasconguillio.com` | `https://www.cabanasconguillio.com` |

3. **Aplicar cambios** (*Apply changes*) y **Reiniciar** (*Restart*).
4. Abre las dos direcciones, con y sin `www`. Ambas deben terminar en la misma.

> ⛔ Si el navegador dice **"demasiadas redirecciones"**, borra el valor de `BASE_URL`, reinicia y avísale a Claude.

✅ **Listo cuando** las dos direcciones abren la web nueva, sin avisos.

## Paso 13. Revisa que todo funcione con la dirección real

- [ ] `https://cabanasconguillio.com/api/health` muestra el mismo número de `bookings` que anotaste en el paso 10, o más si entró una reserva nueva.
- [ ] Puedes entrar a `https://cabanasconguillio.com/admin`.
- [ ] Haces una reserva por transferencia empezando en `www.cabanasconguillio.com`. Llega el correo y sus botones abren la web nueva. Después la cancelas.
- [ ] `https://cabanasconguillio.com/mi-lugar`, una página de la web antigua, te lleva a las cabañas.
- [ ] Le escribes a Claude: *"Ya cambiamos el dominio de Conguillío. Revisa que cabanasconguillio.com esté bien"*.

**Si Joel usa Airbnb o Booking**
1. Panel: **Airbnb / Booking** → en cada cabaña, **Copiar** el enlace para exportar.
2. En Airbnb: **Calendario → Disponibilidad → Conectar otro calendario**, y pégalo. En Booking: **Calendario → Sincronizar calendarios → Importar**.
3. Quita de ahí el calendario antiguo de Wix.

✅ **Listo cuando** todo está marcado. ¡La web nueva está en línea!

## Si algo sale mal y quieres volver atrás

1. En Wix: **Dominios** → ícono junto al dominio → **Administrar registros DNS**.
2. Deja los registros como en la foto del paso 2: los tres registros A de Wix, y `www` en CNAME hacia `cdn3.wixdns.net`. Borra los dos que apuntan a Hostinger. Wix también tiene una opción para [restaurar los originales](https://support.wix.com/en/article/resetting-your-default-a-and-cname-records).
3. La web antigua vuelve sola, también en un plazo de hasta 48 horas.
4. Joel vuelve a activar las reservas en Wix.

Las reservas que ya entraron en la web nueva **no se pierden**: siguen en su panel. Anótalas también en Wix.

---

# Etapa E · Cerrar

## Paso 14. La primera semana

- [ ] Los dos primeros días, revisa **Reservas** y **Mensajes** en la mañana y en la tarde. Revisa también Wix, por si alguien alcanzó a ver la web antigua.
- [ ] Pregúntale a Joel si recibe los correos de aviso.
- [ ] **No cancelen Wix todavía.**

✅ **Listo cuando** pasó al menos una semana sin problemas.

## Paso 15. Dejar Wix

1. En Wix, Joel cancela **solo el plan del sitio** (*Premium* o similar).
2. ⚠️ **No debe cancelar el dominio.** Son dos cobros separados. Si cancela el dominio, la web deja de abrir.
3. Revisen otra vez que la **renovación automática del dominio** siga activada.
4. Antes de eliminar el sitio de prueba en Hostinger, escríbele a Claude: *"Voy a borrar la demo de Conguillío. ¿Es seguro?"*. Nunca borres la carpeta `conguillio-data`, porque ahí están las reservas reales.
5. Cuando la web lleve un tiempo funcionando, pídele a Joel el testimonio que acordaron.

✅ **Listo cuando** Wix cobra solo el dominio y la web sigue abriendo.

---

## Si te pierdes, manda esto a Claude

> *"Estoy en el paso __ de DESPLIEGUE_CONGUILLIO.md. Esperaba ver ______ y veo ______."*

Agrega una captura, **tapando contraseñas y claves**.

## De dónde salen estos pasos

- **Panel:** nombres tomados de la plataforma el 23-12-2026. Con estas mismas variables, el sitio se ensayó en el Mac con una base limpia: abren las páginas principales, entran las dos cuentas y parte con 0 reservas.
- **Hostinger y Wix:** de su documentación, no probados en las cuentas reales: [crear una app](https://www.hostinger.com/support/how-to-deploy-a-nodejs-website-in-hostinger/) · [agregar variables](https://www.hostinger.com/support/how-to-add-environment-variables-during-node-js-application-deployment/) · [conectar un dominio](https://www.hostinger.com/support/how-to-connect-a-custom-domain-to-a-node-js-application/) · [registros para apuntar a Hostinger](https://docs.hostinger.com/domains/pointing) · [apuntar un dominio de Wix a otro sitio](https://support.wix.com/en/article/connecting-a-wix-domain-to-an-external-site)
- **Registros actuales del dominio:** consultados el 23-12-2026. Compáralos con la foto del paso 2; si no coinciden, vale la foto.
