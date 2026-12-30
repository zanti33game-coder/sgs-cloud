# SGS Cloud — Sistema de Gestión de Seguros

Sistema interno de gestión para agencia de seguros en Colombia.
Monorepo npm workspaces: API Node/Express + Panel React, PostgreSQL,
desplegado en Google Cloud (Cloud Run + Cloud SQL + Firebase Hosting).

> **Estado**: prototipo funcional con datos hipotéticos. El esquema SQL es
> provisional y se ajustará cuando se tenga la API real de Softseguros
> (ver `docs/arquitectura.md`).

## Características

- **Dashboard BI**: KPIs con variación vs periodo anterior, filtros por
  periodo/asesor/aseguradora/ramo, gráfica de líneas (prima/recaudo/comisión),
  comparativo por aseguradora con share y cancelaciones, drill-down dinámico.
- **Metas**: alcances global/aseguradora/ramo/asesor y combinados,
  semáforo de 4 niveles (verde/amarillo/naranja/rojo), cierre de metas.
- **Bitácora**: incidencias con causa raíz, solución, severidad y estado.
- **Leads**: ingesta pública idempotente (`POST /api/leads/ingesta`) lista
  para la web futura + embudo de conversión y stats.
- **Usuarios**: admin crea/desactiva usuarios; roles `admin`/`asesor`/`lector`.
- **ETL Softseguros**: paginación, reintentos con backoff, rate-limit,
  staging raw JSONB + upserts idempotentes. Mock incluido.

## Stack

Node 22 · TypeScript · Express 4 · PostgreSQL 16+ · React 18 · Vite ·
JWT + bcrypt · zod · helmet · node-cron · Docker · Firebase Hosting ·
Cloud Run · Cloud SQL · Secret Manager · Cloud Scheduler.

## Inicio rápido (local)

```bash
npm install
cp .env.example .env          # llenar DATABASE_URL y JWT_SECRET
createdb sgs_cloud            # o usar la DB que definas en .env
npm run db:migrate
npm run db:seed               # usuarios demo
npm run seed:demo             # datos hipotéticos de producción/leads/metas
npm run dev:api               # :4000
npm run dev:panel             # :5173 (proxy /api → :4000)
```

**Credenciales demo**: `admin@seguros.local`/`admin123` (admin),
`asesor@seguros.local`/`asesor123` (asesor, solo ve lo suyo),
`lector@seguros.local`/`lector123` (solo lectura).

## Estructura

```
apps/api/src/
  config/env.ts        # env validado con zod
  db/                  # pool, migrate, seed, seed-demo
  lib/                 # errores HTTP, helpers de query y seguridad
  middleware/auth.ts   # JWT, requireAuth (revalida activo), requireRole, scopeAsesor, rate limits
  modules/             # auth, usuarios, produccion, metas, bitacora, leads, admin
  integrations/        # softseguros/client.ts (paginate + mock) — siigo futuro
  etl/                 # sync.ts (raw→canónico) + scheduler.ts
database/migrations/   # SQL versionado (nunca editar migraciones aplicadas)
apps/panel/src/        # React + react-router, tema dark/light
infra/                 # Dockerfile, firebase.json, docs/despliegue.md
```

## Scripts útiles

| Comando | Qué hace |
|---|---|
| `npm run dev:api` / `dev:panel` | servidores de desarrollo |
| `npm run typecheck` | typecheck estricto del API |
| `npm run build` | compila API + panel |
| `npm run db:migrate` | aplica migraciones pendientes |
| `npm run seed:demo` | recarga datos hipotéticos |
| `POST /api/admin/sync/run` | sync ETL manual (admin) |

## Reglas de negocio parametrizables

Viven en la tabla `configuracion` y `.env` — nunca hardcodear:
umbrales de semáforo (`semaforo_*_pct`), base de metas (`meta_base_default`),
atribución de comisiones, catálogos de Softseguros.

## Documentación

- `docs/arquitectura.md` — capas de datos, roles, seguridad, integraciones
- `docs/despliegue.md` — paso a paso Google Cloud + costos
- `AGENTS.md` — contexto completo para agentes de IA
