# AGENTS.md — Contexto para agentes de IA

> Lee esto antes de modificar código. Complementa `README.md` y `docs/`.

## Qué es

**SGS Cloud** — sistema interno de gestión para agencia de seguros (Colombia).
Stack: monorepo npm workspaces · Node 22 + Express + TS · React 18 + Vite ·
PostgreSQL · despliegue Google Cloud (Cloud Run + Cloud SQL + Firebase Hosting).

SSOT externo: **Softseguros** (clientes, pólizas, pagos, comisiones).
Siigo Nube y web pública = integraciones futuras previstas, NO implementadas.

## Reglas de negocio pendientes (parametrizar, NO hardcodear)

El esquema SQL es **provisional** — se definirá con la API real de Softseguros.
Viven en `configuracion`/`.env`:

1. Umbrales semáforo → `semaforo_verde_pct`, `semaforo_amarillo_pct`, `semaforo_naranja_pct`
2. Base de metas → `meta_base_default`, `metas.tipo_base`
3. Atribución comisión link→pago → pendiente de definir
4. Escritura Siigo → prohibida hasta decisión formal de negocio

## Comandos verificados

```bash
npm install
cp .env.example .env
npm run db:migrate          # migrations en database/migrations/
npm run db:seed             # usuarios demo
npm run seed:demo           # datos hipotéticos (LIMPIA tablas transaccionales)
npm run dev:api             # :4000
npm run dev:panel           # :5173 (proxy /api)
npm run typecheck           # tsc --noEmit (api)
npm run build               # api + panel
```

Demo: `admin@seguros.local`/`admin123` · `asesor@seguros.local`/`asesor123` ·
`lector@seguros.local`/`lector123`.

## Convenciones

- TypeScript strict, ESM (`"type":"module"`, imports con `.js`)
- SQL 100% parametrizado (`$1,$2...`) — NUNCA concatenar valores de usuario
- Errores HTTP vía `HttpError` de `lib/errors.ts`; el handler global traduce
- Validación de inputs con `zod`
- Upserts idempotentes por UNIQUE (`softseguros_id`, `idempotency_key`, etc.)
- JSONB para payloads crudos (`raw`, `payload`)
- Roles: `admin` (todo) · `asesor` (scopeado) · `lector` (solo lectura)
- `requireAuth` revalida `usuarios.activo` en cada request — mantener
- Panel: fetch wrapper `api()` en `src/api.ts`, tema vía `data-theme` +
  `localStorage('sgs_theme')`, formato `fmtCOP`/`fmtPct`/`fmtFecha`

## Gotchas

- **`express-async-errors` es crítico** — importado primero en `index.ts`.
  Sin él los errores async tumban el proceso. No quitar.
- **Postgres `interval '1 quarter'` NO existe** — usar `'3 months'`.
- **Un INSERT = un ON CONFLICT** — para dos claves únicas, UPDATE primero.
- **`scopeAsesor`**: TODO endpoint de producción/lectura de datos de negocio
  debe pasar por él (anti-IDOR). `asesor` ve solo lo suyo; `admin`/`lector` todo.
- **`/api/leads/ingesta` es público** (rate-limited) — el resto de `/api/leads`
  exige `requireAuth` (PII).
- **Endpoints de escritura**: verificar `requireRole('admin')` o el conjunto
  correcto — `lector` jamás escribe.
- **`seed-demo` hace TRUNCATE** de tablas transaccionales — nunca incluir
  `usuarios` ni catálogos de roles.
- **Migraciones**: nunca editar una ya aplicada → crear `NNNN_nombre.sql`.
- **`metas.alcance`** es CHECK constraint — validar longitud/enum antes de
  agregar valores nuevos.
- **Dockerfile**: el build necesita `package-lock.json` en raíz — correr
  `npm install` una vez antes de construir imagen.

## Seguridad (no regresionar)

JWT+roles · bcrypt · helmet · CORS por APP_URL · rate limits · HMAC en
webhooks futuros · SQL parametrizado · IPs hasheadas · `.env` en .gitignore ·
scopeAsesor · revalidación de usuario activo por request.

Pendiente prod: refresh tokens, audit_log automático, OWASP ZAP, rate-limit
distribuido si hay N instancias de Cloud Run.

## Estructura clave

```
apps/api/src/
  index.ts               # express + async-errors + routers + error handler
  config/env.ts          # zod env (carga .env raíz)
  db/pool.ts             # pg Pool + query + withTransaction
  db/migrate.ts          # runner migrations
  middleware/auth.ts     # JWT, requireAuth/Role, scopeAsesor, limiters
  modules/*/routes.ts    # un router por dominio
  integrations/softseguros/client.ts  # paginate() mock|real, retry+backoff
  etl/sync.ts            # runSync: raw→canónico, sync_log
apps/panel/src/
  api.ts                 # fetch+token+formatos
  App.tsx / components/  # Layout, LineChart (SVG), ErrorAlert
  pages/                 # Login, Dashboard, Metas, Bitacora, Leads, Usuarios
database/migrations/     # 0001_init.sql
docs/                    # arquitectura.md, despliegue.md
```

## Al modificar

1. Lee `docs/arquitectura.md` antes de tocar esquema o integraciones.
2. Nuevos endpoints con datos de negocio → `requireAuth` + `scopeAsesor`.
3. Nuevas reglas de negocio → `configuracion`/`.env`.
4. Verifica: `typecheck` + `build` + prueba endpoint con `Invoke-RestMethod`.
5. Nunca commitear `.env`, datos reales de clientes ni credenciales.
