# Web comercial · Tu Reserva Chile (tureservachile.cl)

Sitio estático (HTML/CSS/JS). No ocupa cupos de Node.js en Hostinger.

- **Contacto, precios y enlace al ejemplo:** se cambian en un solo lugar, el objeto `SITE` al inicio de `main.js`.
- **Probar en tu PC:** `python -m http.server 4000 --directory marketing` → http://localhost:4000
- **Publicar en Hostinger:**
  1. hPanel → Sitios web → Agregar sitio web → sitio vacío / "Empty website" con el dominio `tureservachile.cl`.
  2. Archivos → Administrador de archivos → carpeta `public_html` → subir el contenido de `tureservachile-web.zip` y extraer.
  3. En NIC Chile, poner los servidores de nombres que indique Hostinger (normalmente `ns1.dns-parking.com` y `ns2.dns-parking.com`).
  4. En hPanel → Seguridad → SSL: activar y "Forzar HTTPS".
