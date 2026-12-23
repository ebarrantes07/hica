# HICA · Health Insurance Control

Aplicación web (PWA, funciona en móvil y PC) para armar los reclamos a la aseguradora de salud.

## Qué hace (fase 1)

- **Inicio de sesión** con correo y contraseña (Supabase Auth); recuperar contraseña por correo.
- **Datos en la nube** (Supabase: Postgres + Storage privado). Cada fila y cada archivo pertenecen a un
  usuario y la seguridad por fila (RLS) impide ver datos ajenos.
- **Catálogos**: pacientes, doctores (con especialidad) y aseguradoras; se pueden crear desde el propio reclamo.
- **Reclamo**: paciente, doctor, aseguradora, fecha de atención, notas, **líneas de detalle**
  (consulta, medicamentos, exámenes) con total automático, **estado** (borrador, presentado, en trámite,
  pagado, rechazado), n.º de referencia de la aseguradora, **monto pagado** y % reembolsado.
  Historial de estados y de envíos.
- Los cambios se guardan solos, con aviso; si algo no se guarda, lo escrito se conserva para reintentar.
  Los reclamos nuevos traen la aseguradora de siempre, y los que se dejan vacíos se borran.
- **Documentos** desde la cámara (varias hojas seguidas, con su tipo y una vista de la última; se suben en segundo plano) o desde archivos
  (JPG, PNG, WebP, PDF). Editor tipo CamScanner: detección de bordes, recorte con perspectiva, rotación, filtros.
- **Visor** dentro de la app para las fotos, los PDF adjuntos, el último PDF generado (queda guardado con el
  reclamo) y las copias de lo enviado (en el historial).
- **PDF** armado en el dispositivo; compartir (menú del sistema), descargar o ver. Se guarda una copia de
  lo enviado y se puede marcar el reclamo como presentado.
- **Lista** agrupada por estado (opcional), con búsqueda (sin tildes), filtros por año, estado y paciente, y totales reclamado/pagado/pendiente.
- **Métricas** por año: porcentaje reembolsado (total, por paciente, tipo de gasto, especialidad y doctor),
  pendiente, rechazado, días promedio hasta el pago, reclamos por estado y montos por mes.
- Montos en colones con formato es-CR; acepta `12 500`, `12.500,50` o `12500.50`.
- PWA instalable. Los reclamos de la versión de prueba (solo en el dispositivo) se suben con un botón.

## Puesta en marcha

1. Crea un proyecto en [supabase.com](https://supabase.com) (plan gratuito).
2. Aplica el esquema: pega `supabase/migrations/20261201000000_fase1.sql` en *SQL Editor* y ejecútalo
   (o `npx supabase link` + `npx supabase db push`).
3. *Authentication → Sign In / Providers*: desactiva **Allow new users to sign up**.
   *Authentication → Users → Add user*: crea la cuenta familiar (marca *Auto confirm*).
4. *Authentication → URL Configuration*: pon la URL donde publiques la app en *Site URL*.
5. Copia `.env.example` a `.env.local` con la *Project URL* y la *anon/publishable key*
   (en el hosting, define las mismas variables).

## Desarrollo

```bash
npm install
npm run db:start   # Supabase local con Docker (aplica las migraciones)
npm run dev        # http://localhost:5173
npm test           # pruebas unitarias
npm run test:db    # pruebas del esquema y RLS contra Supabase local
                   # (SUPABASE_TEST_URL, SUPABASE_TEST_ANON_KEY, SUPABASE_TEST_SERVICE_KEY)
npm run build
```

La cámara en vivo requiere HTTPS (o `localhost`). Sin ella, el botón *Cámara* usa la cámara nativa del teléfono.

## Estructura

- `supabase/migrations/` – tablas, triggers (total, fechas, historial), vista `claims_overview`, RLS y bucket
- `supabase/tests/` – pruebas de integración del esquema
- `src/data/` – tipos, acceso a Supabase (`api.ts`), consultas con TanStack Query, cola de subida
- `src/db.ts` – caché local de archivos (IndexedDB) y datos de la versión de prueba
- `src/lib/` – imagen (geometría, detección, filtros), PDF, páginas, formatos es-CR, filtros de la lista
- `src/components/` – pantallas: login, lista, reclamo, métricas, catálogos, cámara, editor
