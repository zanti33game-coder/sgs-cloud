import cron from 'node-cron';
import { env } from '../config/env.js';
import { runSync } from './sync.js';

/**
 * Scheduler ETL local (node-cron). En Google Cloud se reemplaza por
 * Cloud Scheduler → POST /api/admin/sync con OIDC — ver docs/despliegue.md.
 * Solo arranca si ETL_ENABLED=true.
 */
export function startScheduler() {
  if (!env.ETL_ENABLED) {
    console.log('[etl] scheduler desactivado (ETL_ENABLED=false)');
    return;
  }
  if (!cron.validate(env.ETL_SYNC_CRON)) {
    console.error(`[etl] cron inválido: ${env.ETL_SYNC_CRON}`);
    return;
  }
  cron.schedule(env.ETL_SYNC_CRON, () => {
    runSync('scheduled').catch((err) => console.error('[etl] sync falló:', err));
  });
  console.log(`[etl] scheduler activo — cron: ${env.ETL_SYNC_CRON}`);
}
