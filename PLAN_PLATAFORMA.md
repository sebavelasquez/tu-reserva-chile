# Plan: de "web de Cabañas Conguillío" a plataforma multi-cliente

> Objetivo: una sola aplicación que sirva a muchos alojamientos, cada uno con su dominio, diseño, panel y medios de pago propios. Cabañas Conguillío es el cliente nº 1.
> Estado: **propuesta, pendiente de aprobación**. Las estimaciones son en sesiones de trabajo conmigo (1 sesión ≈ una conversación como las de hoy).

## 1. Cómo funcionará

```
                 cabanasconguillio.com ─┐
                 otroalojamiento.cl ────┼─► Servidor (VPS) ─► Caddy (HTTPS automático por dominio)
  cliente3.tuplataforma.cl (pruebas) ───┘                        │
                                                                 ▼
                                                      App Node.js (una sola)
                                                      1. ¿Qué dominio pidió?  → cliente X
                                                      2. Carga tema, textos, fotos y base de datos de X
                                                                 │
                         ┌───────────────────────────────────────┼──────────────────────────┐
                  platform.db                          tenants/conguillio/          tenants/otro/
           (clientes, dominios, superadmin)          data.db · media/ · tema       data.db · media/ · tema
```

**Decisiones técnicas propuestas**
| Tema | Propuesta | Por qué |
|---|---|---|
| Identificar al cliente | Por el dominio de cada visita (`Host`) | Cada cliente con su dominio, sin rutas raras |
| Base de datos | **Un archivo SQLite por cliente** + uno de plataforma | Aislamiento total (un error no mezcla datos de dos clientes), respaldo/exportación/borrado por cliente con un archivo, y permite instalar a un cliente en su propio servidor (opción "premium") sin cambiar código |
| Diseño por cliente | "Tema": colores, tipografías, logo, fotos, video, textos y secciones activables, en un `tema.json` + `/theme.css` generado | Una base común; lo a medida se cobra aparte |
| Contenido | Editable desde el panel del cliente (textos, fotos, cabañas, extras) | El cliente no depende de ti para cambios menores |
| Pagos | Credenciales de Webpay / Mercado Pago **de cada cliente**, guardadas cifradas (AES-256-GCM) | El dinero va directo al cliente, nunca pasa por ti |
| Correo | Proveedor transaccional de la plataforma (Brevo / Resend) con "responder a" el correo del cliente | Un solo SMTP confiable para todos |
| Servidor | VPS (Hostinger KVM u otro) con Caddy + Node + respaldos diarios fuera del servidor | El hosting compartido no permite muchos dominios en una app Node; el VPS sí, y cuesta pocos dólares al mes |
| Despliegue | GitHub → despliegue automático al VPS | Corriges una vez, se actualizan todos |

## 2. Fases

| Fase | Qué incluye | Estimación |
|---|---|---|
| **F0 · Base** ✅ | Repositorio privado en GitHub, estructura de carpetas nueva, modo "un cliente" que sigue funcionando igual que hoy | 0,5 |
| **F1 · Núcleo multi-cliente** ✅ | `platform.db` (clientes, dominios, estado activo/suspendido), detección del cliente por dominio, una base de datos por cliente, adaptar todo el código actual para usar "la base del cliente actual", **pruebas automáticas de aislamiento** (un cliente nunca ve datos de otro) | 1–2 |
| **F2 · Temas y contenido** ✅ | Tema por cliente (colores, tipografías, logo, hero con foto/video), textos de cada página editables, secciones activables, subida de fotos desde el panel (con validación de tipo y tamaño), páginas genéricas: Inicio, Sobre nosotros, Alojamientos, Qué hacer, Contacto | 2 |
| **F3 · Pagos y correos por cliente** ✅ | El cliente ingresa sus credenciales Webpay/Mercado Pago y datos bancarios en su panel (cifrados), URLs de retorno por dominio, correos con la marca de cada cliente | 1 |
| **F4 · Superadmin y alta de clientes** ✅ | Tu panel: crear cliente desde una plantilla, asignar dominio, suspender/reactivar, ver uso, exportar/borrar datos de un cliente | 1 |
| **F5 · Infraestructura** | VPS, Caddy con HTTPS automático por dominio, despliegue desde GitHub, respaldos diarios externos, monitoreo de caídas, entorno de pruebas (staging) | 1 (+ tu tiempo creando cuentas) |
| **F6 · Conguillío en producción** | Migrar Cabañas Conguillío como cliente nº 1, probar en subdominio, apuntar su dominio (DNS en Wix), cancelar Wix | 0,5–1 |
| **F7 · Diferenciadores (después)** | **Sincronizar calendario con Airbnb y Booking (iCal)** — clave para vender, evita dobles reservas entre plataformas · cobro automático de tu mensualidad (suscripciones Mercado Pago) · estadísticas · códigos de descuento · multi-idioma (inglés para turistas) | según prioridad |

**Total para tener la plataforma funcionando con Conguillío en línea: ~7–9 sesiones.**

## 2b. Arranque sin VPS (validar el negocio sin pagar más)
- El código se hace multi-cliente desde ya, pero con un **modo "un cliente"** (`TENANT_MODE=single`).
- Etapa de prueba: cada cliente se despliega como una app Node.js en **Hostinger Unlimited** (hasta 5 apps), con su propio dominio. Costo extra: $0.
- Antes de vender, hacer un **despliegue de prueba** en Hostinger para confirmar que la base SQLite se conserva entre actualizaciones.
- Paso al VPS cuando haya ~3–5 clientes pagando (sus mensualidades cubren el VPS) o cuando mantener copias separadas sea pesado. La migración es copiar el archivo de datos de cada cliente al VPS y cambiar su DNS; el código es el mismo.
- **Atajo probado (2026-11-28): no funciona** — Hostinger no permite dominios aparcados en Web Apps Node.js. Antes: el plan Unlimited permite hasta 100 *dominios aparcados*. Si Hostinger deja aparcarlos sobre una app Node.js (y les da HTTPS), una sola app atendería a varios clientes sin VPS. Verificarlo en el primer despliegue de prueba.
- Alternativa gratuita para experimentar: Oracle Cloud "Always Free" (VPS gratis, pide tarjeta para registrarse y a veces no hay cupo). No recomendado para clientes reales.

## 3. Costos aproximados mensuales (verificar precios al contratar)
- VPS básico: del orden de US$5–10/mes (aguanta decenas de clientes de este tamaño).
- Correo transaccional: planes gratuitos alcanzan al inicio.
- Respaldos externos: ~US$1/mes.
- Dominio de tu plataforma (para subdominios de prueba y tu marca): ~US$10–15/año.
- Tu plan Hostinger Unlimited actual sirve para tu web comercial/portafolio (WordPress o HTML), no para la plataforma.

## 4. Modelo de negocio sugerido
- **Instalación / diseño**: pago único (más alto si el diseño es 100 % a medida, como el de Conguillío).
- **Mensualidad**: hosting, HTTPS, respaldos, actualizaciones y soporte.
- **Opción "servidor propio"** (para quien no quiera depender de ti): misma app instalada en un hosting a nombre del cliente; cobras instalación + mantención opcional.
- El cliente siempre es dueño de: su dominio, sus cuentas de pago y sus datos (exportables).

## 5. Seguridad y aspectos legales
- Aislamiento por archivo de base de datos + pruebas automáticas que lo verifican.
- Credenciales de pago cifradas con una clave maestra que sólo existe en el servidor.
- Superadmin con contraseña fuerte y segundo factor (2FA).
- Respaldos cifrados fuera del servidor y prueba periódica de restauración.
- Documentos: términos del servicio, política de privacidad por sitio y contrato de tratamiento de datos con cada cliente. Revisar con un abogado la Ley 21.719 de protección de datos personales.

## 5b. Decisiones tomadas
- 2026-11-27 · Sin VPS por ahora (no contratado); arranque en Hostinger Unlimited (= Business compartido: 2 CPU, 3 GB RAM, respaldos diarios, shell, 100 dominios aparcados).
- 2026-11-27 · Diseño: **tema base para la mayoría + diseño a medida para algunos clientes**. Implementación: cada cliente puede tener su carpeta `tenants/<cliente>/theme/` con plantillas y CSS propios que reemplazan a las del tema base; lo que no se reemplaza se hereda. Cabañas Conguillío = primer cliente "a medida" (su diseño actual).
- 2026-11-27 · Plataforma: **Tu Reserva Chile** · dominio **tureservachile.cl** (comprado). Subdominios de prueba: `<cliente>.tureservachile.cl`.

## 6. Decisiones que necesito de ti antes de partir
1. **Nombre y dominio de tu plataforma** (ej. `reservas-sur.cl`) — se usa para subdominios de prueba y tu panel.
2. **¿VPS?** Recomiendo un VPS (Hostinger KVM u otro). Lo contratas tú y yo lo configuro.
3. **Personalización por cliente**: ¿todos con la misma estructura y su tema, o algunos con diseño a medida?
4. **¿Los clientes editan su propio contenido** o lo haces tú por ellos? (recomiendo que puedan editar textos, fotos, precios y disponibilidad).
5. **Orden**: ¿partimos con F0+F1 o prefieres primero dejar Conguillío en línea tal cual (modo un cliente) y migrar después? Recomiendo **F0 → F1 primero**: hacerlo ahora es más barato que migrar datos reales después.
