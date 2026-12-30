import 'express-async-errors'; // CRÍTICO: Express 4 no captura errores async
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { env } from './config/env.js';
import { pool } from './db/pool.js';
import { HttpError } from './lib/errors.js';
import { startScheduler } from './etl/scheduler.js';
import { runSync } from './etl/sync.js';
import { authRouter } from './modules/auth/routes.js';
import { usuariosRouter } from './modules/usuarios/routes.js';
import { produccionRouter } from './modules/produccion/routes.js';
import { metasRouter } from './modules/metas/routes.js';
import { bitacoraRouter } from './modules/bitacora/routes.js';
import { leadsRouter } from './modules/leads/routes.js';
import { adminRouter } from './modules/admin/routes.js';
import { requireAuth, requireRole } from './middleware/auth.js';

const app = express();
app.disable('x-powered-by');
app.use(helmet());
app.use(cors({
  origin: env.NODE_ENV === 'production'
    ? env.APP_URL
    : true, // dev: cualquier origen local (Vite proxy igual pasa por aquí)
  credentials: false,
}));
app.use(express.json({ limit: '1mb' }));

app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'up', env: env.NODE_ENV });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'down' });
  }
});

// ── API pública de ingesta (sin auth, rate-limited en el router) ─────
app.use('/api/leads', leadsRouter); // /ingesta es público; el resto pide auth

// ── API autenticada ──────────────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/usuarios', usuariosRouter);
app.use('/api/produccion', produccionRouter);
app.use('/api/metas', metasRouter);
app.use('/api/bitacora', bitacoraRouter);
app.use('/api/admin', adminRouter);

// Sync manual on-demand (admin) — Cloud Scheduler puede llamar esto con OIDC
app.post('/api/admin/sync/run', requireAuth, requireRole('admin'), async (_req, res) => {
  const result = await runSync('manual');
  res.json({ ok: true, ...result });
});

// ── Error handler global ─────────────────────────────────────────────
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof HttpError) {
    return res.status(err.statusCode).json({ error: err.message });
  }
  // Errores de validación zod
  if (err && typeof err === 'object' && 'issues' in err) {
    return res.status(400).json({ error: 'datos_invalidos', details: (err as { issues: unknown }).issues });
  }
  console.error('[api] error no controlado:', err);
  res.status(500).json({ error: 'error_interno' });
});

app.listen(env.APP_PORT, () => {
  console.log(`[api] escuchando en http://localhost:${env.APP_PORT} (puerto ${env.APP_PORT})`);
  startScheduler();
});

process.on('unhandledRejection', (reason) => {
  console.error('[api] unhandledRejection:', reason);
});
