import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const bitacoraRouter = Router();
bitacoraRouter.use(requireAuth);

const ESTADOS = ['abierta', 'en_proceso', 'resuelta', 'cerrada'] as const;
const SEVERIDADES = ['baja', 'media', 'alta', 'critica'] as const;

const schema = z.object({
  titulo: z.string().min(3).max(200),
  descripcion: z.string().max(4000).nullish(),
  causaRaiz: z.string().max(2000).nullish(),
  solucion: z.string().max(2000).nullish(),
  estado: z.enum(ESTADOS).default('abierta'),
  severidad: z.enum(SEVERIDADES).default('media'),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  tags: z.array(z.string().max(40)).max(10).optional(),
});

const patchSchema = schema.partial();

// Lectura: todos. Escritura: admin y asesor (el asesor documenta su operación).
bitacoraRouter.get('/', async (req, res) => {
  const params: unknown[] = [];
  const where: string[] = ['1=1'];
  const add = (cond: string, val?: unknown) => {
    if (val === undefined || val === null || val === '') return;
    params.push(val); where.push(cond.replace('?', `$${params.length}`));
  };
  add('i.estado = ?', req.query.estado);
  add('i.severidad = ?', req.query.severidad);
  add('i.fecha >= ?', req.query.desde);
  add('i.fecha <= ?', req.query.hasta);
  if (req.query.q) {
    params.push(`%${String(req.query.q).replace(/[%_]/g, '')}%`);
    where.push(`(i.titulo ILIKE $${params.length} OR i.descripcion ILIKE $${params.length})`);
  }
  const { rows } = await query(
    `SELECT i.*, u.nombre AS creado_por_nombre
     FROM incidencias i LEFT JOIN usuarios u ON u.id = i.creado_por
     WHERE ${where.join(' AND ')}
     ORDER BY i.fecha DESC, i.created_at DESC
     LIMIT 200`,
    params,
  );
  res.json({ incidencias: rows });
});

bitacoraRouter.get('/stats', async (_req, res) => {
  const { rows } = await query(
    `SELECT estado, COUNT(*)::int AS total FROM incidencias GROUP BY estado`,
  );
  const { rows: sev } = await query(
    `SELECT severidad, COUNT(*)::int AS total FROM incidencias GROUP BY severidad`,
  );
  res.json({ porEstado: rows, porSeveridad: sev });
});

bitacoraRouter.post('/', requireRole('admin', 'asesor'), async (req, res) => {
  const b = schema.parse(req.body);
  const { rows } = await query(
    `INSERT INTO incidencias (titulo, descripcion, causa_raiz, solucion, estado, severidad, fecha, tags, creado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [b.titulo, b.descripcion ?? null, b.causaRaiz ?? null, b.solucion ?? null,
     b.estado, b.severidad, b.fecha ?? new Date().toISOString().slice(0, 10),
     b.tags ?? [], req.user!.id],
  );
  res.status(201).json({ incidencia: rows[0] });
});

bitacoraRouter.patch('/:id', requireRole('admin', 'asesor'), async (req, res) => {
  const b = patchSchema.parse(req.body);
  const map: Record<string, unknown> = {
    titulo: b.titulo, descripcion: b.descripcion, causa_raiz: b.causaRaiz,
    solucion: b.solucion, estado: b.estado, severidad: b.severidad,
    fecha: b.fecha, tags: b.tags,
  };
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [col, val] of Object.entries(map)) {
    if (val !== undefined) { params.push(val); sets.push(`${col} = $${params.length}`); }
  }
  if (!sets.length) throw badRequest('Nada que actualizar');
  sets.push('updated_at = now()');
  params.push(req.params.id);
  const { rows } = await query(
    `UPDATE incidencias SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  if (!rows[0]) throw notFound('Incidencia no encontrada');
  res.json({ incidencia: rows[0] });
});

bitacoraRouter.delete('/:id', requireRole('admin'), async (req, res) => {
  const { rowCount } = await query('DELETE FROM incidencias WHERE id = $1', [req.params.id]);
  if (!rowCount) throw notFound('Incidencia no encontrada');
  res.json({ ok: true });
});
