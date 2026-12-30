import { Router } from 'express';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { hashIp } from '../../lib/security.js';
import { escapeLike } from '../../lib/security.js';
import { pagination } from '../../lib/query.js';
import { publicIngestLimiter, requireAuth, requireRole, scopeAsesor } from '../../middleware/auth.js';
import type { Request } from 'express';

export const leadsRouter = Router();

const leadSchema = z.object({
  nombre: z.string().min(2).max(120),
  email: z.string().email().nullish(),
  telefono: z.string().max(30).nullish(),
  mensaje: z.string().max(2000).nullish(),
  origen: z.enum(['manual', 'formulario', 'link_pago', 'cotizador', 'referido']).default('formulario'),
  canal: z.string().max(60).nullish(),
  utm_source: z.string().max(60).nullish(),
  utm_medium: z.string().max(60).nullish(),
  utm_campaign: z.string().max(60).nullish(),
  asesor_id: z.string().uuid().nullish(),
  idempotency_key: z.string().max(120).optional(),
});

/**
 * POST /api/leads/ingesta — endpoint público para la web futura.
 * Rate-limited + idempotente por (fuente, idempotency_key). La web pública
 * se conectará aquí sin cambios en el resto del sistema.
 */
leadsRouter.post('/ingesta', publicIngestLimiter, async (req: Request, res) => {
  const b = leadSchema.parse(req.body ?? {});
  const idemKey = b.idempotency_key ?? hashIp(`${b.email}|${b.telefono}|${Date.now()}`);
  const ipHash = hashIp(req.ip);

  const inserted = await query(
    `INSERT INTO ingesta_eventos (fuente, idempotency_key, payload)
     VALUES ('web_publica', $1, $2::jsonb)
     ON CONFLICT (fuente, idempotency_key) DO NOTHING
     RETURNING id`,
    [idemKey, JSON.stringify(b)],
  );
  if (!inserted.rowCount) {
    return res.status(200).json({ ok: true, duplicado: true });
  }

  try {
    const { rows } = await query(
      `INSERT INTO leads (nombre, email, telefono, mensaje, origen, canal,
         utm_source, utm_medium, utm_campaign, asesor_id, ip_hash)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [b.nombre, b.email ?? null, b.telefono ?? null, b.mensaje ?? null,
       b.origen, b.canal ?? null, b.utm_source ?? null, b.utm_medium ?? null,
       b.utm_campaign ?? null, b.asesor_id ?? null, ipHash],
    );
    await query(`UPDATE ingesta_eventos SET procesado = true WHERE idempotency_key = $1`, [idemKey]);
    res.status(201).json({ ok: true, lead_id: rows[0].id });
  } catch (err) {
    await query(
      `UPDATE ingesta_eventos SET error = $2 WHERE idempotency_key = $1`,
      [idemKey, String(err)],
    );
    throw err;
  }
});

// ── Resto de endpoints: autenticados ─────────────────────────────────
leadsRouter.use(requireAuth);

leadsRouter.get('/', async (req, res) => {
  const scope = scopeAsesor(req);
  const { page, pageSize, offset } = pagination(req);
  const params: unknown[] = [];
  const where: string[] = ['1=1'];
  const add = (cond: string, val?: unknown) => {
    if (val === undefined || val === null || val === '') return;
    params.push(val); where.push(cond.replace('?', `$${params.length}`));
  };
  add('l.estado = ?', req.query.estado);
  add('l.asesor_id = ?', scope ?? (req.query.asesor_id ? String(req.query.asesor_id) : undefined));
  add('l.origen = ?', req.query.origen);
  add('l.created_at >= ?', req.query.desde);
  add('l.created_at <= ?', req.query.hasta);
  if (req.query.q) {
    const like = `%${escapeLike(String(req.query.q))}%`;
    params.push(like);
    const i = params.length;
    where.push(`(l.nombre ILIKE $${i} OR l.email ILIKE $${i} OR l.telefono ILIKE $${i})`);
  }
  const whereSql = where.join(' AND ');

  const [items, cnt] = await Promise.all([
    query(
      `SELECT l.*, ase.nombre AS asesor_nombre
       FROM leads l LEFT JOIN asesores ase ON ase.id = l.asesor_id
       WHERE ${whereSql}
       ORDER BY l.created_at DESC
       LIMIT ${pageSize} OFFSET ${offset}`,
      params,
    ),
    query(`SELECT COUNT(*)::int AS total FROM leads l WHERE ${whereSql}`, params),
  ]);
  res.json({ leads: items.rows, total: cnt.rows[0].total, page, pageSize });
});

leadsRouter.get('/stats', async (req, res) => {
  const scope = scopeAsesor(req);
  const scopeCond = scope ? 'AND asesor_id = $1' : '';
  const params = scope ? [scope] : [];
  const [tot, estados, porAsesor, serie] = await Promise.all([
    query(`SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE estado='convertido')::int AS convertidos,
             COUNT(*) FILTER (WHERE created_at >= date_trunc('month', now()))::int AS del_mes
           FROM leads WHERE 1=1 ${scopeCond}`, params),
    query(`SELECT estado, COUNT(*)::int AS total FROM leads WHERE 1=1 ${scopeCond}
           GROUP BY estado`, params),
    query(`SELECT ase.nombre, COUNT(*)::int AS leads,
             COUNT(*) FILTER (WHERE l.estado='convertido')::int AS convertidos
           FROM leads l LEFT JOIN asesores ase ON ase.id = l.asesor_id
           WHERE 1=1 ${scope ? 'AND l.asesor_id = $1' : ''}
           GROUP BY ase.nombre ORDER BY leads DESC`, params),
    query(`SELECT date_trunc('week', created_at)::date AS semana, COUNT(*)::int AS total
           FROM leads WHERE 1=1 ${scopeCond}
           GROUP BY 1 ORDER BY 1 DESC LIMIT 12`, params),
  ]);
  res.json({
    total: tot.rows[0].total,
    convertidos: tot.rows[0].convertidos,
    delMes: tot.rows[0].del_mes,
    tasaConversion: tot.rows[0].total ? Math.round((tot.rows[0].convertidos / tot.rows[0].total) * 1000) / 10 : 0,
    porEstado: estados.rows,
    porAsesor: porAsesor.rows,
    serie: serie.rows.reverse(),
  });
});

const patchLeadSchema = z.object({
  estado: z.enum(['nuevo', 'contactado', 'enviado_softseguros', 'convertido', 'descartado']).optional(),
  asesor_id: z.string().uuid().nullish(),
  notas: z.string().max(2000).nullish(),
});

leadsRouter.patch('/:id', requireRole('admin', 'asesor'), async (req, res) => {
  const b = patchLeadSchema.parse(req.body);
  const sets: string[] = [];
  const params: unknown[] = [];
  const map: Record<string, unknown> = { estado: b.estado, asesor_id: b.asesor_id, notas: b.notas };
  for (const [col, val] of Object.entries(map)) {
    if (val !== undefined) { params.push(val); sets.push(`${col} = $${params.length}`); }
  }
  if (!sets.length) return res.json({ ok: true });
  sets.push('updated_at = now()');
  params.push(req.params.id);
  const { rows } = await query(
    `UPDATE leads SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  res.json({ lead: rows[0] });
});
