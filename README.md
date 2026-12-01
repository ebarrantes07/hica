# HICA · Health Insurance Control

Aplicación web (PWA, funciona en móvil y PC) para armar los reclamos a la aseguradora de salud.

## Qué hace este prototipo

- Crear reclamos (nombre, paciente, fecha de atención) guardados en el dispositivo (IndexedDB).
- Agregar documentos desde **archivos** (JPG, PNG, WebP, PDF) o desde la **cámara** (varias fotos seguidas).
- Editor tipo CamScanner para fotos:
  - detección automática de bordes de la hoja,
  - recorte con 4 esquinas arrastrables (con lupa) y corrección de perspectiva,
  - filtros *Original*, *Mejorado*, *Grises*, *Blanco y negro* (umbral adaptativo que elimina sombras),
  - brillo, contraste y rotación.
- Clasificar cada documento (formulario, factura, resultado, receta, otro) y reordenarlos.
- Generar **un solo PDF** (fotos en A4 + páginas de PDFs importados) para descargar, ver o compartir
  (en el móvil, “Compartir…” abre el menú del sistema: correo, Drive, WhatsApp…).
- Instalable y usable sin conexión (service worker).

## Desarrollo

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # pruebas de geometría / detección / filtros
npm run build    # genera dist/ con el service worker
```

La cámara en vivo requiere HTTPS (o `localhost`). Sin ella, el botón *Cámara* usa la cámara nativa del teléfono.

## Estructura

- `src/lib/geometry.ts` – homografía y corrección de perspectiva
- `src/lib/detect.ts` – detección de la hoja (Otsu + componente conexo)
- `src/lib/filters.ts` – filtros y umbral adaptativo
- `src/lib/pdf.ts` – armado del PDF con pdf-lib
- `src/lib/pages.ts` – alta/edición/orden de páginas
- `src/db.ts` – modelo de datos (Dexie)
- `src/components/` – pantallas: lista, reclamo, cámara, editor
