import { Router } from 'express';
import { query } from '../../db/pool.js';
import { badRequest } from '../../lib/errors.js';
import { requireAuth, scopeAsesor, type AuthUser } from '../../middleware/auth.js';
import { fechaQuery } from '../../lib/query.js';
import type { Request } from 'express';

export const produccionRouter = Router();
produccionRouter.use(requireAuth);

// ── Filtros compartidos ──────────────────────────────────────────────
// Intervalos por whitelist (nunca interpolar input del usuario en SQL)
const INTERVALOS: Record<string, string> = {
  semana: '7 days', mes: '1 month', trimestre: '3 months', ano: '1 year',
};

function filtrosProduccion(req: Request, scope: string | null): { where: string; params: unknown[] } {
  const where: string[] = ['1=1'];
  const params: unknown[] = [];
  const add = (cond: string, val?: unknown) => {
    if (val === undefined) { where.push(cond); return; }
    params.push(val);
    where.push(cond.replace('?', `$${params.length}`));
  };

  if (scope) add('p.asesor_id = ?', scope);
  else if (req.query.asesor_id) add('p.asesor_id = ?', String(req.query.asesor_id));
  if (req.query.aseguradora_id) add('p.aseguradora_id = ?', String(req.query.aseguradora_id));
  if (req.query.ramo_id) add('p.ramo_id = ?', String(req.query.ramo_id));

  const desde = fechaQuery(req.query.desde, 'desde');
  const hasta = fechaQuery(req.query.hasta, 'hasta');
  if (desde) add('p.fecha_emision >= ?', desde);
  if (hasta) add('p.fecha_emision <= ?', hasta);

  const periodo = String(req.query.periodo ?? '');
  if (periodo && INTERVALOS[periodo]) {
    add(`p.fecha_emision >= current_date - interval '${INTERVALOS[periodo]}'`);
  }
  return { where: where.join(' AND '), params };
}

const POLIZAS_FROM = `
  FROM polizas p
  JOIN aseguradoras a ON a.id = p.aseguradora_id
  LEFT JOIN ramos r ON r.id = p.ramo_id
  LEFT JOIN asesores ase ON ase.id = p.asesor_id
  LEFT JOIN clientes cl ON cl.id = p.cliente_id
`;

// ── Resumen general del periodo ──────────────────────────────────────
produccionRouter.get('/resumen', async (req, res) => {
  const scope = scopeAsesor(req);
  const { where, params } = filtrosProduccion(req, scope);
  const { rows } = await query(
    `SELECT
       COUNT(*)::int AS polizas,
       COALESCE(SUM(p.prima_neta),0)::float AS prima_neta,
       COALESCE(SUM(p.prima_total),0)::float AS prima_total,
       COUNT(DISTINCT p.cliente_id)::int AS clientes,
       AVG(p.prima_neta)::float AS ticket_promedio
     ${POLIZAS_FROM} WHERE ${where}`,
    params,
  );
  const recaudo = await query(
    `SELECT COALESCE(SUM(pg.valor),0)::float AS recaudo,
            COALESCE(SUM(pg.comision_valor),0)::float AS comision
     FROM pagos pg JOIN polizas p ON p.id = pg.poliza_id
     WHERE ${where.replace(/p\./g, 'p.')}`,
    params,
  );
  res.json({ ...rows[0], recaudo: recaudo.rows[0].recaudo, comision: recaudo.rows[0].comision });
});

// ── KPIs con variación vs periodo anterior ───────────────────────────
// Condiciones WHERE completas por periodo (actual vs anterior)
const PERIODOS: Record<string, { actual: string; anterior: string }> = {
  semana: {
    actual: `p.fecha_emision >= current_date - interval '7 days'`,
    anterior: `p.fecha_emision >= current_date - interval '14 days' AND p.fecha_emision < current_date - interval '7 days'`,
  },
  mes: {
    actual: `p.fecha_emision >= date_trunc('month', current_date)`,
    anterior: `p.fecha_emision >= date_trunc('month', current_date) - interval '1 month' AND p.fecha_emision < date_trunc('month', current_date)`,
  },
  trimestre: {
    actual: `p.fecha_emision >= date_trunc('quarter', current_date)`,
    anterior: `p.fecha_emision >= date_trunc('quarter', current_date) - interval '3 months' AND p.fecha_emision < date_trunc('quarter', current_date)`,
  },
  ano: {
    actual: `p.fecha_emision >= date_trunc('year', current_date)`,
    anterior: `p.fecha_emision >= date_trunc('year', current_date) - interval '1 year' AND p.fecha_emision < date_trunc('year', current_date)`,
  },
};

produccionRouter.get('/kpis', async (req, res) => {
  const scope = scopeAsesor(req);
  const periodo = String(req.query.periodo ?? 'mes');
  const p = PERIODOS[periodo];
  if (!p) throw badRequest('periodo debe ser semana|mes|trimestre|ano');

  const scopeCond = scope ? 'AND p.asesor_id = $1' : '';
  const extraParams = scope ? [scope] : [];

  const metricas = `
    COUNT(*)::int AS polizas,
    COALESCE(SUM(p.prima_neta),0)::float AS prima_neta,
    COUNT(DISTINCT p.cliente_id)::int AS clientes`;

  const q = async (cond: string) => {
    const { rows } = await query(
      `SELECT ${metricas} ${POLIZAS_FROM} WHERE ${cond} ${scopeCond}`,
      extraParams,
    );
    return rows[0] as Record<string, number>;
  };

  const actual = await q(p.actual);
  const anterior = await q(p.anterior);

  const varPct = (a: number, b: number) => (b === 0 ? (a > 0 ? 100 : 0) : Math.round(((a - b) / b) * 1000) / 10);
  res.json({
    periodo,
    actual,
    anterior,
    variacion: {
      polizas: varPct(actual.polizas, anterior.polizas),
      prima_neta: varPct(actual.prima_neta, anterior.prima_neta),
      clientes: varPct(actual.clientes, anterior.clientes),
    },
  });
});

// ── Serie temporal (prima/recaudo/comisión) ─────────────────────────
produccionRouter.get('/serie', async (req, res) => {
  const scope = scopeAsesor(req);
  const { where, params } = filtrosProduccion(req, scope);
  const gran = String(req.query.granularidad ?? 'mes');
  const trunc: Record<string, string> = { dia: 'day', semana: 'week', mes: 'month' };
  if (!trunc[gran]) throw badRequest('granularidad debe ser dia|semana|mes');

  const { rows } = await query(
    `SELECT date_trunc('${trunc[gran]}', p.fecha_emision)::date AS bucket,
            COUNT(*)::int AS polizas,
            COALESCE(SUM(p.prima_neta),0)::float AS prima_neta,
            COALESCE(SUM(p.prima_total),0)::float AS prima_total
     ${POLIZAS_FROM}
     WHERE ${where} AND p.fecha_emision IS NOT NULL
     GROUP BY 1 ORDER BY 1`,
    params,
  );
  // recaudo/comisión por pagos en el mismo bucket
  const { rows: pagos } = await query(
    `SELECT date_trunc('${trunc[gran]}', pg.fecha)::date AS bucket,
            COALESCE(SUM(pg.valor),0)::float AS recaudo,
            COALESCE(SUM(pg.comision_valor),0)::float AS comision
     FROM pagos pg JOIN polizas p ON p.id = pg.poliza_id
     WHERE ${where} AND pg.fecha IS NOT NULL
     GROUP BY 1 ORDER BY 1`,
    params,
  );
  const porBucket = new Map(pagos.map((r) => [String(r.bucket).slice(0, 10), r]));
  res.json({
    granularidad: gran,
    puntos: rows.map((r) => ({
      fecha: r.bucket,
      polizas: r.polizas,
      prima_neta: r.prima_neta,
      prima_total: r.prima_total,
      recaudo: porBucket.get(String(r.bucket).slice(0, 10))?.recaudo ?? 0,
      comision: porBucket.get(String(r.bucket).slice(0, 10))?.comision ?? 0,
    })),
  });
});

// ── Producción por asesor ────────────────────────────────────────────
produccionRouter.get('/por-asesor', async (req, res) => {
  const scope = scopeAsesor(req);
  const { where, params } = filtrosProduccion(req, scope);
  const { rows } = await query(
    `SELECT ase.id, ase.nombre,
            COUNT(*)::int AS polizas,
            COALESCE(SUM(p.prima_neta),0)::float AS prima_neta,
            COUNT(DISTINCT p.cliente_id)::int AS clientes
     ${POLIZAS_FROM}
     WHERE ${where} AND p.asesor_id IS NOT NULL
     GROUP BY ase.id, ase.nombre ORDER BY prima_neta DESC`,
    params,
  );
  const total = rows.reduce((s, r) => s + Number(r.prima_neta), 0);
  res.json({
    asesores: rows.map((r) => ({
      ...r,
      share: total ? Math.round((Number(r.prima_neta) / total) * 1000) / 10 : 0,
    })),
  });
});

// ── Producción por ramo ──────────────────────────────────────────────
produccionRouter.get('/por-ramos', async (req, res) => {
  const scope = scopeAsesor(req);
  const { where, params } = filtrosProduccion(req, scope);
  const { rows } = await query(
    `SELECT COALESCE(r.nombre,'Sin ramo') AS ramo, r.categoria,
            COUNT(*)::int AS polizas,
            COALESCE(SUM(p.prima_neta),0)::float AS prima_neta
     ${POLIZAS_FROM}
     WHERE ${where}
     GROUP BY r.nombre, r.categoria ORDER BY prima_neta DESC`,
    params,
  );
  res.json({ ramos: rows });
});

// ── Comparativo por aseguradora (share + siniestralidad proxy) ──────
produccionRouter.get('/comparativo/aseguradoras', async (req, res) => {
  const scope = scopeAsesor(req);
  const { where, params } = filtrosProduccion(req, scope);
  const { rows } = await query(
    `SELECT a.id, a.nombre,
            COUNT(*)::int AS polizas,
            COUNT(*) FILTER (WHERE p.estado = 'cancelada')::int AS canceladas,
            COALESCE(SUM(p.prima_neta),0)::float AS prima_neta,
            COALESCE(SUM(p.prima_total),0)::float AS prima_total
     ${POLIZAS_FROM}
     WHERE ${where}
     GROUP BY a.id, a.nombre ORDER BY prima_neta DESC`,
    params,
  );
  const total = rows.reduce((s, r) => s + Number(r.prima_neta), 0);
  res.json({
    aseguradoras: rows.map((r) => ({
      ...r,
      share: total ? Math.round((Number(r.prima_neta) / total) * 1000) / 10 : 0,
      tasa_cancelacion: r.polizas ? Math.round((Number(r.canceladas) / Number(r.polizas)) * 1000) / 10 : 0,
    })),
  });
});

// ── Drill-down: detalle de una aseguradora o asesor ──────────────────
produccionRouter.get('/drill/:tipo/:id', async (req, res) => {
  const scope = scopeAsesor(req);
  const { tipo, id } = req.params;
  const { where, params } = filtrosProduccion(req, scope);

  if (tipo !== 'aseguradora' && tipo !== 'asesor') {
    throw badRequest('tipo debe ser aseguradora|asesor');
  }
  const condCol = tipo === 'aseguradora' ? 'p.aseguradora_id' : 'p.asesor_id';
  const paramsFull = [...params, id];
  const whereFull = `${where} AND ${condCol} = $${paramsFull.length}`;

  const resumen = await query(
    `SELECT COUNT(*)::int AS polizas,
            COALESCE(SUM(p.prima_neta),0)::float AS prima_neta,
            COALESCE(SUM(p.prima_total),0)::float AS prima_total,
            COUNT(DISTINCT p.cliente_id)::int AS clientes
     ${POLIZAS_FROM} WHERE ${whereFull}`,
    paramsFull,
  );
  const recaudo = await query(
    `SELECT COALESCE(SUM(pg.valor),0)::float AS recaudo,
            COALESCE(SUM(pg.comision_valor),0)::float AS comision
     FROM pagos pg JOIN polizas p ON p.id = pg.poliza_id
     WHERE ${whereFull}`,
    paramsFull,
  );
  const porRamo = await query(
    `SELECT COALESCE(r.nombre,'Sin ramo') AS ramo,
            COUNT(*)::int AS polizas, COALESCE(SUM(p.prima_neta),0)::float AS prima_neta
     ${POLIZAS_FROM} WHERE ${whereFull}
     GROUP BY r.nombre ORDER BY prima_neta DESC`,
    paramsFull,
  );
  const porAsesor = await query(
    `SELECT ase.nombre, COUNT(*)::int AS polizas, COALESCE(SUM(p.prima_neta),0)::float AS prima_neta
     ${POLIZAS_FROM} WHERE ${whereFull} AND p.asesor_id IS NOT NULL
     GROUP BY ase.nombre ORDER BY prima_neta DESC`,
    paramsFull,
  );
  const porAseg = await query(
    `SELECT a.nombre, COUNT(*)::int AS polizas, COALESCE(SUM(p.prima_neta),0)::float AS prima_neta
     ${POLIZAS_FROM} WHERE ${whereFull}
     GROUP BY a.nombre ORDER BY prima_neta DESC`,
    paramsFull,
  );
  res.json({
    tipo, id,
    resumen: { ...resumen.rows[0], recaudo: recaudo.rows[0].recaudo, comision: recaudo.rows[0].comision },
    porRamo: porRamo.rows, porAsesor: porAsesor.rows, porAseguradora: porAseg.rows,
  });
});

// ── Listado de pólizas (paginado) ────────────────────────────────────
produccionRouter.get('/polizas', async (req, res) => {
  const scope = scopeAsesor(req);
  const { where, params } = filtrosProduccion(req, scope);
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.page_size ?? '25'), 10) || 25));
  const { rows } = await query(
    `SELECT p.id, p.numero_poliza, p.estado, p.fecha_emision, p.prima_neta, p.prima_total,
            cl.nombre AS cliente, a.nombre AS aseguradora, r.nombre AS ramo, ase.nombre AS asesor
     ${POLIZAS_FROM} WHERE ${where}
     ORDER BY p.fecha_emision DESC NULLS LAST
     LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
    params,
  );
  const { rows: cnt } = await query(
    `SELECT COUNT(*)::int AS total ${POLIZAS_FROM} WHERE ${where}`, params);
  res.json({ polizas: rows, total: cnt[0].total, page, pageSize });
});

// ── Catálogos para filtros del panel ─────────────────────────────────
produccionRouter.get('/catalogos', async (_req, res) => {
  const [aseg, ramos, asesores] = await Promise.all([
    query('SELECT id, nombre FROM aseguradoras WHERE activo ORDER BY nombre'),
    query('SELECT id, nombre, categoria FROM ramos ORDER BY nombre'),
    query('SELECT id, nombre FROM asesores WHERE activo ORDER BY nombre'),
  ]);
  res.json({ aseguradoras: aseg.rows, ramos: ramos.rows, asesores: asesores.rows });
});
