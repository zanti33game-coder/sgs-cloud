import { Router } from 'express';
import { query } from '../../db/pool.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const adminRouter = Router();
adminRouter.use(requireAuth, requireRole('admin'));

adminRouter.get('/sync/status', async (_req, res) => {
  const { rows } = await query(
    `SELECT id, job, estado, inicio, fin, registros, detalle
     FROM sync_log ORDER BY created_at DESC LIMIT 20`,
  );
  res.json({ syncs: rows });
});
