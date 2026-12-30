/**
 * ETL Softseguros → staging raw → tablas canónicas.
 * Cada corrida: guarda el payload crudo en raw_softseguros (idempotente
 * por endpoint+external_id) y luego mapea a las tablas de negocio.
 *
 * TODO Fase 0: ajustar mapeo de campos a la API real de Softseguros.
 */
import { createHash } from 'node:crypto';
import { query } from '../db/pool.js';
import { softseguros } from '../integrations/softseguros/client.js';

interface SoftCliente {
  id?: string; tipo_doc?: string; numero_doc?: string; nombre?: string;
  email?: string; telefono?: string; ciudad?: string;
}
interface SoftPoliza {
  id?: string; numero?: string; cliente?: SoftCliente;
  aseguradora?: string; ramo?: string; asesor?: string;
  estado?: string; fecha_emision?: string;
  prima_neta?: number; prima_total?: number;
}
interface SoftPago {
  id?: string; poliza_id?: string; fecha?: string;
  valor?: number; estado?: string; comision_pct?: number; referencia?: string;
}

const hash = (o: unknown) => createHash('sha256').update(JSON.stringify(o)).digest('hex');

async function upsertRaw(endpoint: string, externalId: string | undefined, payload: unknown) {
  await query(
    `INSERT INTO raw_softseguros (endpoint, external_id, payload, hash)
     VALUES ($1,$2,$3::jsonb,$4)
     ON CONFLICT (endpoint, external_id) DO NOTHING`,
    [endpoint, externalId ?? null, JSON.stringify(payload), hash(payload)],
  );
}

async function upsertCliente(c: SoftCliente) {
  if (!c.numero_doc || !c.nombre) return;
  // 1) por softseguros_id si existe
  if (c.id) {
    const upd = await query(
      `UPDATE clientes SET nombre=$2, email=$3, telefono=$4, ciudad=$5,
         updated_at=now() WHERE softseguros_id=$1 RETURNING id`,
      [c.id, c.nombre, c.email ?? null, c.telefono ?? null, c.ciudad ?? null],
    );
    if (upd.rowCount) return upd.rows[0].id as string;
  }
  // 2) por documento
  const ins = await query<{ id: string }>(
    `INSERT INTO clientes (tipo_doc, numero_doc, nombre, email, telefono, ciudad, softseguros_id, raw)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
     ON CONFLICT (tipo_doc, numero_doc)
     DO UPDATE SET nombre=EXCLUDED.nombre, email=EXCLUDED.email,
                   telefono=EXCLUDED.telefono, ciudad=EXCLUDED.ciudad,
                   softseguros_id=COALESCE(EXCLUDED.softseguros_id, clientes.softseguros_id),
                   updated_at=now()
     RETURNING id`,
    [c.tipo_doc ?? 'CC', c.numero_doc, c.nombre, c.email ?? null,
     c.telefono ?? null, c.ciudad ?? null, c.id ?? null, JSON.stringify(c)],
  );
  return ins.rows[0].id;
}

/** Upsert de dimensión por nombre. Cada tabla tiene su propia clave natural. */
async function dimId(table: 'aseguradoras' | 'ramos' | 'asesores', nombre: string | undefined): Promise<string | null> {
  if (!nombre?.trim()) return null;
  const n = nombre.trim();
  if (table === 'aseguradoras') {
    const { rows } = await query<{ id: string }>(
      `INSERT INTO aseguradoras (nombre) VALUES ($1)
       ON CONFLICT (nombre) DO UPDATE SET nombre = EXCLUDED.nombre RETURNING id`, [n]);
    return rows[0].id;
  }
  if (table === 'ramos') {
    const codigo = n.toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30) || 'OTRO';
    const { rows } = await query<{ id: string }>(
      `INSERT INTO ramos (codigo, nombre) VALUES ($1, $2)
       ON CONFLICT (codigo) DO UPDATE SET nombre = EXCLUDED.nombre RETURNING id`, [codigo, n]);
    return rows[0].id;
  }
  // asesores: nombre no es UNIQUE → select-or-insert
  const sel = await query<{ id: string }>('SELECT id FROM asesores WHERE nombre = $1 LIMIT 1', [n]);
  if (sel.rows[0]) return sel.rows[0].id;
  const ins = await query<{ id: string }>(
    'INSERT INTO asesores (nombre) VALUES ($1) RETURNING id', [n]);
  return ins.rows[0].id;
}

async function upsertPoliza(p: SoftPoliza, cache: Map<string, string | null>) {
  if (!p.numero || !p.aseguradora) return;
  const clienteId = p.cliente ? await upsertCliente(p.cliente) : null;
  const getDim = async (t: 'aseguradoras' | 'ramos' | 'asesores', n?: string) => {
    const k = `${t}:${n}`;
    if (!cache.has(k)) cache.set(k, await dimId(t, n));
    return cache.get(k)!;
  };
  const asegId = await getDim('aseguradoras', p.aseguradora);
  const ramoId = await getDim('ramos', p.ramo);
  const asesorId = await getDim('asesores', p.asesor);
  if (!asegId) return;

  if (p.id) {
    const upd = await query(
      `UPDATE polizas SET numero_poliza=$2, cliente_id=$3, ramo_id=$4, asesor_id=$5,
         estado=$6, fecha_emision=$7, prima_neta=$8, prima_total=$9, updated_at=now()
       WHERE softseguros_id=$1 RETURNING id`,
      [p.id, p.numero, clienteId, ramoId, asesorId, p.estado ?? 'vigente',
       p.fecha_emision ?? null, p.prima_neta ?? 0, p.prima_total ?? 0],
    );
    if (upd.rowCount) return upd.rows[0].id as string;
  }
  const ins = await query<{ id: string }>(
    `INSERT INTO polizas (numero_poliza, cliente_id, aseguradora_id, ramo_id, asesor_id,
       estado, fecha_emision, fecha_inicio, prima_neta, prima_total, softseguros_id, raw)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10,$11::jsonb)
     ON CONFLICT (aseguradora_id, numero_poliza) DO UPDATE SET
       prima_neta=EXCLUDED.prima_neta, prima_total=EXCLUDED.prima_total,
       estado=EXCLUDED.estado, updated_at=now()
     RETURNING id`,
    [p.numero, clienteId, asegId, ramoId, asesorId, p.estado ?? 'vigente',
     p.fecha_emision ?? null, p.prima_neta ?? 0, p.prima_total ?? 0,
     p.id ?? null, JSON.stringify(p)],
  );
  return ins.rows[0].id;
}

async function upsertPago(pg: SoftPago, cache: Map<string, string>) {
  if (!pg.poliza_id || !pg.fecha) return;
  const polizaId = cache.get(pg.poliza_id);
  if (!polizaId) return;
  const comision = pg.valor && pg.comision_pct != null
    ? Math.round((Number(pg.valor) * Number(pg.comision_pct)) / 100) : null;
  if (pg.id) {
    await query(
      `INSERT INTO pagos (poliza_id, fecha, valor, estado, comision_pct, comision_valor, referencia, softseguros_id, raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
       ON CONFLICT (softseguros_id) DO UPDATE SET
         valor=EXCLUDED.valor, estado=EXCLUDED.estado, comision_valor=EXCLUDED.comision_valor`,
      [polizaId, pg.fecha, pg.valor ?? 0, pg.estado ?? 'pagado',
       pg.comision_pct ?? null, comision, pg.referencia ?? null,
       pg.id, JSON.stringify(pg)],
    );
  } else {
    await query(
      `INSERT INTO pagos (poliza_id, fecha, valor, estado, comision_pct, comision_valor, referencia, raw)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
      [polizaId, pg.fecha, pg.valor ?? 0, pg.estado ?? 'pagado',
       pg.comision_pct ?? null, comision, pg.referencia ?? null, JSON.stringify(pg)],
    );
  }
}

/** Ejecuta una sincronización completa. Devuelve resumen para sync_log. */
export async function runSync(job = 'full'): Promise<{ registros: number; detalle: Record<string, number> }> {
  const inicio = new Date();
  const detalle: Record<string, number> = { clientes: 0, polizas: 0, pagos: 0, raw: 0 };
  const dimCache = new Map<string, string | null>();
  const polizaMap = new Map<string, string>(); // softseguros_id → poliza uuid

  try {
    // 1) Clientes
    for await (const c of softseguros.paginate<SoftCliente>('clientes')) {
      await upsertRaw('clientes', c.id, c);
      detalle.raw++;
      if (await upsertCliente(c)) detalle.clientes++;
    }

    // 2) Pólizas
    for await (const p of softseguros.paginate<SoftPoliza>('polizas')) {
      await upsertRaw('polizas', p.id, p);
      detalle.raw++;
      const id = await upsertPoliza(p, dimCache);
      if (id && p.id) { polizaMap.set(p.id, id); detalle.polizas++; }
    }

    // 3) Pagos (necesitan el mapa de pólizas)
    for await (const pg of softseguros.paginate<SoftPago>('pagos')) {
      await upsertRaw('pagos', pg.id, pg);
      detalle.raw++;
      await upsertPago(pg, polizaMap);
      detalle.pagos++;
    }

    void job;
    await query(
      `INSERT INTO sync_log (job, estado, inicio, fin, registros, detalle)
       VALUES ($1,'ok',$2,now(),$3,$4::jsonb)`,
      [job, inicio, detalle.polizas + detalle.clientes + detalle.pagos, JSON.stringify(detalle)],
    );
    return { registros: detalle.polizas + detalle.clientes + detalle.pagos, detalle };
  } catch (err) {
    await query(
      `INSERT INTO sync_log (job, estado, inicio, fin, registros, detalle)
       VALUES ($1,'error',$2,now(),0,$3::jsonb)`,
      [job, inicio, JSON.stringify({ error: String(err), ...detalle })],
    );
    throw err;
  }
}
