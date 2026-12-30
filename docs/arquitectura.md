# Arquitectura — SGS Cloud

## Visión

Sistema interno de gestión para agencia de seguros (Colombia). Consolida
producción, metas, bitácora y leads. **SSOT de negocio externo: Softseguros**.
Siigo Nube y la web pública son integraciones futuras previstas por diseño.

## Capas de datos

```
Softseguros API ──► raw_softseguros (JSONB, idempotente)
                       │ ETL (etl/sync.ts)
                       ▼
              tablas canónicas (clientes, polizas, pagos,
              aseguradoras, ramos, asesores)
                       │
                       ▼
              API Node/Express ──► Panel React (Firebase Hosting)
```

- **raw_softseguros**: preserva TODO lo recibido → trazabilidad y reproceso
  sin re-llamar la API. UNIQUE(endpoint, external_id).
- **ingesta_eventos**: idempotencia de eventos externos (webhooks, leads).
- **configuracion**: reglas de negocio parametrizables (umbrales semáforo,
  base de metas) — nunca hardcodear.

## Roles

| Rol | Permisos |
|---|---|
| `admin` | Todo: CRUD usuarios, metas, bitácora, sync manual |
| `asesor` | Producción scopeada a su `asesor_id`, crea incidencias/leads |
| `lector` | Solo lectura de dashboards y reportes |

`scopeAsesor()` en `middleware/auth.ts` fuerza el filtro anti-IDOR:
un asesor nunca ve producción de otros aunque pida otro `asesor_id`.

## Seguridad

JWT (8h) + bcrypt · `requireAuth` revalida `usuarios.activo` en cada request
(token de usuario desactivado muere al instante) · helmet · CORS por APP_URL ·
rate-limit login 10/min yendo público 60/min · SQL 100% parametrizado ·
IPs hasheadas (SHA-256) · `.env` nunca se commitea · Secret Manager en GCP.

## Integraciones futuras

- **Siigo Nube**: agregar `integrations/siigo/client.ts` + ETL propio.
  Empezar solo-lectura; escrituras requieren decisión de negocio.
- **Web pública**: apuntar formularios a `POST /api/leads/ingesta`
  (público, rate-limited, idempotente por `idempotency_key`).

## Escalabilidad

- Cloud Run scale-to-zero; si crece, Cloud SQL sube de tier sin cambiar código.
- ETL idempotente → re-ejecutable sin duplicar datos.
- Índices en FKs y fechas de consulta frecuentes.
- Rate-limit en memoria: OK para 1 instancia; si se escala a N instancias,
  mover a Redis/Memorystore.
