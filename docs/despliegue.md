# SGS Cloud — Despliegue en Google Cloud

Arquitectura objetivo:

```
Usuarios → Firebase Hosting (panel SPA) ──rewrite /api/**──► Cloud Run (API)
                                                              │
                                              Cloud SQL (PostgreSQL)
                                              Secret Manager (secretos)
                                              Cloud Scheduler → /api/admin/sync/run
```

## 1. Prerrequisitos

```bash
npm install
cp .env.example .env   # llenar valores
```

## 2. Base de datos (Cloud SQL)

```bash
# Crear instancia PostgreSQL (tier mínimo para empezar)
gcloud sql instances create sgs-db \
  --database-version=POSTGRES_16 \
  --tier=db-f1-micro \
  --region=us-central1

# Crear base y usuario
gcloud sql databases create sgs_cloud --instance=sgs-db
gcloud sql users create sgs --instance=sgs-db --password='CLAVE_SECRETA'
```

## 3. Secretos (Secret Manager)

```bash
for s in DATABASE_URL JWT_SECRET SOFTSEGUROS_TOKEN; do
  echo -n "VALOR" | gcloud secrets create $s --data-file=-
done
```

`DATABASE_URL` debe usar el socket Unix de Cloud SQL:
`postgresql://sgs:CLAVE@localhost/sgs_cloud?host=/cloudsql/PROJECT:REGION:sgs-db`

## 4. Deploy de la API (Cloud Run)

```bash
gcloud run deploy sgs-api \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --add-cloudsql-instances PROJECT:us-central1:sgs-db \
  --set-secrets DATABASE_URL=DATABASE_URL:latest,JWT_SECRET=JWT_SECRET:latest,SOFTSEGUROS_TOKEN=SOFTSEGUROS_TOKEN:latest \
  --set-env-vars APP_URL=https://TU_PROYECTO.web.app,NODE_ENV=production,SOFTSEGUROS_MOCK=false,ETL_ENABLED=false

# Migraciones + seed (una sola vez, vía Cloud Run job o local con IP pública)
npm run db:migrate
npm run db:seed
npm run seed:demo -w apps/api   # opcional, datos de prueba
```

## 5. Panel (Firebase Hosting)

```bash
npm run build -w apps/panel
firebase deploy --only hosting
```

El rewrite `/api/**` → Cloud Run evita CORS y da un solo dominio.

## 6. Scheduler ETL diario

```bash
gcloud scheduler jobs create http sgs-etl-daily \
  --schedule="0 2 * * *" --time-zone="America/Bogota" \
  --uri="https://REGION-PROJECT.cloudfunctions.net/..." # o la URL de Cloud Run
```

> Cloud Run requiere invocación autenticada para este endpoint — crear una
> service account con `run.invoker` y usar OIDC token en el scheduler.
> Alternativa simple: dejar `ETL_ENABLED=true` con node-cron dentro de la API
> (suficiente para 1 instancia con min-instances=1).

## 7. Costos estimados (5 usuarios)

| Servicio | Costo/mes |
|---|---|
| Cloud Run (scale-to-zero) | $0–5 |
| Cloud SQL db-f1-micro | ~$7–10 |
| Firebase Hosting | $0 |
| Secret Manager | <$1 |
| Cloud Scheduler | $0 (gratis ≤3 jobs) |
| **Total** | **~$10–15 USD** |

## Notas

- El esquema SQL es **provisional**: se ajusta tras la Fase 0 de descubrimiento
  con la API real de Softseguros (`docs/arquitectura.md`).
- Siigo Nube y la web pública son integraciones futuras — la arquitectura
  ya las prevé (`ingesta_eventos`, `raw_softseguros`, cliente stub).
