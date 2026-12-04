# Mapa DevFest Cochabamba 2026

Mapa interactivo, reto del Aula 404 y panel de organizadores. Se publica en `llajtasoft.com/devfest` como un Cloudflare Worker (D1 para datos, R2 para fotos).

| Página | Dirección | Para quién |
|---|---|---|
| Mapa | `/devfest/?q=<punto>` | Cada QR de aula o piso (celular) |
| Participa y gana | `/devfest/participa` | QR del cartel de 4 hojas (celular) |
| Reto | `/devfest/reto` | Se llega solo con el Aula 404 y 7 toques al logo |
| Panel | `/devfest/admin` | Organizadores (celular y laptop) |

Puntos de QR: `pb-entrada`, `pb-auditorio1`, `p2-gradas`, `p2-lab1`, `p2-lab2`, `p4-auditorio2` (definidos en `public/devfest/assets/plano.js`). El panel, en la pestaña **QRs**, los genera listos para imprimir.

## Correr en local

```bash
npm install
npm run db:local      # crea la base local con el cronograma y los ajustes
npm run dev           # http://localhost:8787/devfest/
```

- Clave del panel en local: la de `ADMIN_PASSWORD` en `.dev.vars` (`devfest-local`).
- **Modo prueba del mapa:** agrega `&demo=1` (por ejemplo `/devfest/?q=p2-lab1&demo=1`) para elegir el QR y mover la hora del día.
- **Desde tu celular:** con `npm run dev` el servidor escucha en toda la red; abre `http://<IP-de-tu-PC>:8787/devfest/` estando en el mismo wifi.
- Para empezar de cero: borra la carpeta `.wrangler/` y vuelve a correr `npm run db:local`.

## Cómo funciona el reto

1. El cartel lleva a `/participa`: nombre, celular, Instagram y consentimiento. Queda una cookie de sesión y un código `DEV-XXXX` para recuperar el registro.
2. En el mapa, el **Aula 404** (4.º piso) muestra «Aula no encontrada» si la persona está registrada, o **401** si no.
3. Con el 404 encontrado, **7 toques al logo** activan el modo desarrollador y llevan a `/reto`.
4. El reto pide 3 fotos con los experts y la selfie del espejo. Al enviar, el servidor guarda la hora oficial.
5. **Cada foto se lee automáticamente en el servidor apenas se sube** (OCR: solo extrae texto, no analiza rostros) y se buscan los @ de cada expert y del GDG. Gana **el primero en enviar con las 4 fotos válidas**. Cuando aparece, el panel suena y muestra un aviso (y manda un Telegram si está configurado). Tú confirmas al ganador.

### Servicio de OCR (necesita una clave)

| Variable | Servicio | Costo |
|---|---|---|
| `GOOGLE_VISION_API_KEY` | Google Cloud Vision (la más precisa con texto sobre fotos) | 1000 imágenes/mes gratis; el proyecto de Google Cloud necesita facturación activa |
| `OCR_SPACE_API_KEY` | OCR.space | Gratis, sin tarjeta: clave en https://ocr.space/ocrapi/freekey |

Si están las dos, se usa Google. En local: quita el `#` de la línea en `.dev.vars`, pega la clave y reinicia `npm run dev`. En producción: `npx wrangler secret put OCR_SPACE_API_KEY` (o `GOOGLE_VISION_API_KEY`).

Sin ninguna clave, el panel lee las fotos con Tesseract en el navegador mientras está abierto. Sirve para capturas con texto sobre fondo liso, pero **falla con texto encima de fotos** (historias de Instagram), así que para el evento hace falta una de las claves.

## Publicar en llajtasoft.com/devfest

> Ya está publicado (Worker `devfest-mapa`, base D1 `devfest`, bucket R2 `devfest-fotos`). Para publicar cambios basta con `npm run deploy`. Los pasos de abajo son para montarlo desde cero en otra cuenta.

```bash
npx wrangler login
npx wrangler d1 create devfest              # copia el database_id en wrangler.jsonc
npx wrangler d1 migrations apply devfest --remote
npx wrangler r2 bucket create devfest-fotos # R2 puede pedir activar el plan (gratis hasta 10 GB)
npx wrangler secret put ADMIN_PASSWORD      # una clave larga, distinta a la local
npx wrangler secret put OCR_SPACE_API_KEY   # o GOOGLE_VISION_API_KEY
# opcional: npx wrangler secret put TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID
```

Luego descomenta `routes` en `wrangler.jsonc` y ejecuta `npm run deploy`. Solo `/devfest*` pasa por este Worker; el resto de llajtasoft.com no cambia.

## Dónde se cambia cada cosa

- **Cronograma y retrasos:** panel → Cronograma (el mapa se actualiza solo en menos de un minuto).
- **Experts y @ del reto, abrir/cerrar reto o registro:** panel → Ajustes.
- **Plano, aulas, QRs y rutas:** `public/devfest/assets/plano.js` (coordenadas de 400 × 420 por piso).
- **API:** `src/worker.js`. **Esquema y datos iniciales:** `migrations/`.
