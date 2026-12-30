import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../../db/pool.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { fechaQuery } from '../../lib/query.js';

export const metasRouter = Router();
metasRouter.use(requireAuth);

const ALCANCES = ['global', 'aseguradora', 'ramo', 'asesor', 'aseguradora_ramo', 'ramo_asesor', 'aseguradora_asesor'] as const;

const metaBaseSchema = z.object({
  periodo: z.string().regex(/^\d{4}-\d{2}-01$/, 'periodo debe ser YYYY-MM-01'),
  tipoBase: z.enum(['prima_neta', 'recaudo', 'comision']).default('prima_neta'),
  valorObjetivo: z.number().positive(),
  alcance: z.enum(ALCANCES).default('global'),
  aseguradoraId: z.string().uuid().nullish(),
  ramoId: z.string().uuid().nullish(),
  asesorId: z.string().uuid().nullish(),
  umbralVerde: z.number().min(0).max(100).default(90),
  umbralAmarillo: z.number().min(0).max(100).default(70),
  umbralNaranja: z.number().min(0).max(100).default(50),
});

const metaSchema = metaBaseSchema.superRefine((m, ctx) => {
  const necesita: Record<string, string[]> = {
    aseguradora: ['aseguradoraId'], ramo: ['ramoId'], asesor: ['asesorId'],
    aseguradora_ramo: ['aseguradoraId', 'ramoId'],
    ramo_asesor: ['ramoId', 'asesorId'],
    aseguradora_asesor: ['aseguradoraId', 'asesorId'],
  };
  for (const campo of necesita[m.alcance] ?? []) {
    if (!m[campo as keyof typeof m]) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${m.alcance} requiere ${campo}` });
    }
  }
});

const patchSchema = metaBaseSchema.partial();

// Lectura: todos los autenticados. Escritura: solo admin.
metasRouter.get('/', async (req, res) => {
  const { rows } = await query(
    `SELECT m.*, a.nombre AS aseguradora, r.nombre AS ramo, ase.nombre AS asesor,
            u.nombre AS creada_por
     FROM metas m
     LEFT JOIN aseguradoras a ON a.id = m.aseguradora_id
     LEFT JOIN ramos r ON r.id = m.ramo_id
     LEFT JOIN asesores ase ON ase.id = m.asesor_id
     LEFT JOIN usuarios u ON u.id = m.created_by
     WHERE ($1::date IS NULL OR m.periodo = $1::date)
     ORDER BY m.periodo DESC, m.created_at`,
    [req.query.periodo ? fechaQuery(req.query.periodo, 'periodo') : null],
  );
  res.json({ metas: rows });
});

metasRouter.post('/', requireRole('admin'), async (req, res) => {
  const b = metaSchema.parse(req.body);
  const { rows } = await query(
    `INSERT INTO metas (periodo, tipo_base, valor_objetivo, alcance,
       aseguradora_id, ramo_id, asesor_id, umbral_verde, umbral_amarillo, umbral_naranja, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING *`,
    [b.periodo, b.tipoBase, b.valorObjetivo, b.alcance,
     b.aseguradoraId ?? null, b.ramoId ?? null, b.asesorId ?? null,
     b.umbralVerde, b.umbralAmarillo, b.umbralNaranja, req.user!.id],
  );
  res.status(201).json({ meta: rows[0] });
});

metasRouter.patch('/:id', requireRole('admin'), async (req, res) => {
  const b = patchSchema.parse(req.body);
  const sets: string[] = [];
  const params: unknown[] = [];
  const map: Record<string, unknown> = {
    periodo: b.periodo, tipo_base: b.tipoBase, valor_objetivo: b.valorObjetivo,
    alcance: b.alcance, aseguradora_id: b.aseguradoraId, ramo_id: b.ramoId,
    asesor_id: b.asesorId, umbral_verde: b.umbralVerde,
    umbral_amarillo: b.umbralAmarillo, umbral_naranja: b.umbralNaranja,
  };
  for (const [col, val] of Object.entries(map)) {
    if (val !== undefined) { params.push(val); sets.push(`${col} = $${params.length}`); }
  }
  if (!sets.length) throw badRequest('Nada que actualizar');
  sets.push('updated_at = now()');
  params.push(req.params.id);
  const { rows } = await query(
    `UPDATE metas SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
  if (!rows[0]) throw notFound('Meta no encontrada');
  res.json({ meta: rows[0] });
});

metasRouter.delete('/:id', requireRole('admin'), async (req, res) => {
  const { rowCount } = await query('DELETE FROM metas WHERE id = $1', [req.params.id]);
  if (!rowCount) throw notFound('Meta no encontrada');
  res.json({ ok: true });
});

// Cierre / reapertura de meta
metasRouter.post('/:id/cerrar', requireRole('admin'), async (req, res) => {
  const cerrar = req.body?.cerrar !== false;
  const { rows } = await query(
    `UPDATE metas SET cerrada = $1, cerrada_at = CASE WHEN $1 THEN now() ELSE NULL END,
       updated_at = now() WHERE id = $2 RETURNING *`,
    [cerrar, req.params.id],
  );
  if (!rows[0]) throw notFound('Meta no encontrada');
  res.json({ meta: rows[0] });
});

// ── Cumplimiento con semáforo de 4 niveles ───────────────────────────
// Producido real por meta según su alcance, vs valor_objetivo.
metasRouter.get('/cumplimiento', async (req, res) => {
  const periodo = fechaQuery(req.query.periodo, 'periodo');
  const soloAbiertas = req.query.abiertas !== 'false';
  const asesorId = req.query.asesor_id ? String(req.query.asesor_id) : null;

  const { rows: metas } = await query(
    `SELECT m.*, a.nombre AS aseguradora, r.nombre AS ramo, ase.nombre AS asesor
     FROM metas m
     LEFT JOIN aseguradoras a ON a.id = m.aseguradora_id
     LEFT JOIN ramos r ON r.id = m.ramo_id
     LEFT JOIN asesores ase ON ase.id = m.asesor_id
     WHERE ($1::date IS NULL OR m.periodo = $1::date)
       AND ($2::boolean = false OR m.cerrada = false)
       AND ($3::uuid IS NULL OR m.asesor_id = $3 OR m.alcance NOT LIKE '%asesor%')
     ORDER BY m.periodo DESC`,
    [periodo, soloAbiertas, asesorId],
  );

  // Producción del periodo agrupada por combinación de dimensiones.
  // Tres consultas separadas (primas desde polizas, recaudo y comisión
  // desde pagos) y merge en memoria — más claro que subqueries correlacionadas.
  const periodoEfectivo = periodo ?? new Date().toISOString().slice(0, 8) + '01';
  const dims = `p.aseguradora_id, p.ramo_id, p.asesor_id`;
  const groupBy = `GROUP BY p.aseguradora_id, p.ramo_id, p.asesor_id`;

  interface DimRow { aseguradora_id: string | null; ramo_id: string | null; asesor_id: string | null }
  interface ProdRow extends DimRow { prima_neta?: number; recaudo?: number; comision?: number }
  const [primas, recaudos, comisiones] = await Promise.all([
    query<ProdRow>(
      `SELECT ${dims}, COALESCE(SUM(p.prima_neta),0)::float AS prima_neta
       FROM polizas p
       WHERE p.fecha_emision >= $1::date AND p.fecha_emision < ($1::date + interval '1 month')
       ${groupBy}`,
      [periodoEfectivo],
    ),
    query<ProdRow>(
      `SELECT ${dims}, COALESCE(SUM(pg.valor),0)::float AS recaudo
       FROM pagos pg JOIN polizas p ON p.id = pg.poliza_id
       WHERE pg.fecha >= $1::date AND pg.fecha < ($1::date + interval '1 month')
       ${groupBy}`,
      [periodoEfectivo],
    ),
    query<ProdRow>(
      `SELECT ${dims}, COALESCE(SUM(pg.comision_valor),0)::float AS comision
       FROM pagos pg JOIN polizas p ON p.id = pg.poliza_id
       WHERE pg.fecha >= $1::date AND pg.fecha < ($1::date + interval '1 month')
       ${groupBy}`,
      [periodoEfectivo],
    ),
  ]);

  const prodMap = new Map<string, { prima_neta: number; recaudo: number; comision: number }>();
  const key = (r: { aseguradora_id: string | null; ramo_id: string | null; asesor_id: string | null }) =>
    `${r.aseguradora_id}|${r.ramo_id}|${r.asesor_id}`;
  const ensure = (k: string) => {
    if (!prodMap.has(k)) prodMap.set(k, { prima_neta: 0, recaudo: 0, comision: 0 });
    return prodMap.get(k)!;
  };
  for (const r of primas.rows) ensure(key(r)).prima_neta = Number(r.prima_neta);
  for (const r of recaudos.rows) ensure(key(r)).recaudo = Number(r.recaudo);
  for (const r of comisiones.rows) ensure(key(r)).comision = Number(r.comision);

  const baseDe = (tipo: string) =>
    tipo === 'recaudo' ? 'recaudo' : tipo === 'comision' ? 'comision' : 'prima_neta';

  const resultado = metas.map((m) => {
    // Suma producción que matchee el alcance de la meta
    let producido = 0;
    for (const [key, p] of prodMap) {
      const [aseId, ramoId, asesorId2] = key.split('|');
      const matchAseg = !m.alcance.includes('aseguradora') || m.aseguradora_id === aseId;
      const matchRamo = !m.alcance.includes('ramo') || m.ramo_id === ramoId;
      const matchAsesor = !m.alcance.includes('asesor') || m.asesor_id === asesorId2;
      if (matchAseg && matchRamo && matchAsesor) producido += Number(p[baseDe(m.tipo_base) as 'prima_neta']);
    }
    const pct = m.valor_objetivo > 0 ? (producido / Number(m.valor_objetivo)) * 100 : 0;
    const semaforo =
      pct >= Number(m.umbral_verde) ? 'verde'
      : pct >= Number(m.umbral_amarillo) ? 'amarillo'
      : pct >= Number(m.umbral_naranja) ? 'naranja' : 'rojo';
    return { ...m, producido: Math.round(producido * 100) / 100, cumplimiento_pct: Math.round(pct * 10) / 10, semaforo };
  });

  res.json({ metas: resultado });
});
