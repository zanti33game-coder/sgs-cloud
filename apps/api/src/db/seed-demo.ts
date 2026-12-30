/**
 * Dataset de demostración — datos 100% hipotéticos y determinísticos.
 * Uso: npm run seed:demo -w apps/api
 * LIMPIA las tablas transaccionales antes de cargar (nunca `usuarios`).
 */
import { randomUUID } from 'node:crypto';
import { pool, query, withTransaction } from './pool.js';

// PRNG determinístico para datos reproducibles
function mulberry32(a: number) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261230);
const pick = <T>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];
const between = (min: number, max: number) => min + rand() * (max - min);

const ASEGURADORAS = ['SURA', 'HDI Seguros', 'Seguros Colmena', 'AXA Colpatria', 'La Bolívar', 'Positiva', 'Mundial', 'Estado', 'SBS', 'Suratep'];
const RAMOS = [
  { codigo: 'AUTO', nombre: 'Autos', categoria: 'patrimonial' },
  { codigo: 'VIDA', nombre: 'Vida', categoria: 'personas' },
  { codigo: 'SALUD', nombre: 'Salud', categoria: 'personas' },
  { codigo: 'HOGAR', nombre: 'Hogar', categoria: 'patrimonial' },
  { codigo: 'ARL', nombre: 'ARL', categoria: 'personas' },
  { codigo: 'MASC', nombre: 'Mascotas', categoria: 'mascotas' },
  { codigo: 'VIAJES', nombre: 'Viajes', categoria: 'personas' },
  { codigo: 'EXEQ', nombre: 'Exequias', categoria: 'personas' },
  { codigo: 'RC', nombre: 'Responsabilidad Civil', categoria: 'patrimonial' },
  { codigo: 'CUMP', nombre: 'Cumplimiento', categoria: 'cumplimiento' },
];
const ASESOR_NOMBRES = ['Andrés Peña', 'Camila Restrepo', 'Jorge Díaz', 'Marcela Rojas', 'Felipe Gómez'];
const CIUDADES = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga', 'Pereira'];
const NOMBRES = ['Juan Pablo', 'María Fernanda', 'Carlos Andrés', 'Laura Valentina', 'Andrés Felipe', 'Daniela', 'Santiago', 'Valentina', 'Alejandro', 'Paula', 'Diego', 'Isabella', 'Tomás', 'Sara', 'Nicolás'];
const APELLIDOS = ['García', 'Rodríguez', 'Martínez', 'López', 'González', 'Hernández', 'Pérez', 'Sánchez', 'Ramírez', 'Torres', 'Díaz', 'Vargas', 'Castro', 'Ruiz', 'Álvarez'];

function nombreCompleto() {
  return `${pick(NOMBRES)} ${pick(APELLIDOS)} ${pick(APELLIDOS)}`;
}
function cédula() {
  return String(Math.floor(between(1e9, 9.9e9)));
}
function fechaISO(d: Date) {
  return d.toISOString().slice(0, 10);
}
function addDays(d: Date, n: number) {
  const x = new Date(d); x.setDate(x.getDate() + n); return x;
}

async function main() {
  console.log('[seed:demo] limpiando tablas transaccionales...');
  await query(`TRUNCATE pagos, polizas, clientes, leads, incidencias, metas, raw_softseguros, ingesta_eventos, sync_log RESTART IDENTITY CASCADE`);
  await query(`UPDATE usuarios SET asesor_id = NULL`);
  await query(`DELETE FROM asesores`);
  await query(`DELETE FROM aseguradoras`);
  await query(`DELETE FROM ramos`);

  await withTransaction(async (c) => {
    // Catálogos
    const asegIds = new Map<string, string>();
    for (const nombre of ASEGURADORAS) {
      const { rows } = await c.query<{ id: string }>(
        'INSERT INTO aseguradoras (nombre) VALUES ($1) RETURNING id', [nombre]);
      asegIds.set(nombre, rows[0].id);
    }
    const ramoIds = new Map<string, string>();
    for (const r of RAMOS) {
      const { rows } = await c.query<{ id: string }>(
        'INSERT INTO ramos (codigo, nombre, categoria) VALUES ($1,$2,$3) RETURNING id',
        [r.codigo, r.nombre, r.categoria]);
      ramoIds.set(r.codigo, rows[0].id);
    }
    const asesorIds = new Map<string, string>();
    for (const nombre of ASESOR_NOMBRES) {
      const { rows } = await c.query<{ id: string }>(
        'INSERT INTO asesores (nombre, email) VALUES ($1,$2) RETURNING id',
        [nombre, `${nombre.toLowerCase().replace(/\s+/g, '.')}@agencia.local`]);
      asesorIds.set(nombre, rows[0].id);
    }
    // Vincular el usuario asesor demo al primer asesor
    const primerAsesor = [...asesorIds.values()][0];
    await c.query(`UPDATE usuarios SET asesor_id = $1 WHERE email = 'asesor@seguros.local'`, [primerAsesor]);

    // Clientes + pólizas + pagos — ~24 meses de historia
    const hoy = new Date();
    let totalPolizas = 0, totalPrima = 0, totalRecaudo = 0, totalComision = 0;

    for (let i = 0; i < 60; i++) {
      const nombre = nombreCompleto();
      const tipoDoc = rand() > 0.2 ? 'CC' : 'NIT';
      const { rows: cli } = await c.query<{ id: string }>(
        `INSERT INTO clientes (tipo_doc, numero_doc, nombre, email, telefono, ciudad, departamento)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [tipoDoc, cédula(), nombre,
         `${nombre.toLowerCase().replace(/[^a-z]/g, '.')}@email.com`,
         `3${Math.floor(between(10, 99))}${Math.floor(between(1000000, 9999999))}`,
         pick(CIUDADES), 'Colombia']);
      const clienteId = cli[0].id;

      // 1-3 pólizas por cliente
      const nPolizas = 1 + Math.floor(rand() * 3);
      for (let p = 0; p < nPolizas; p++) {
        const aseguradora = pick(ASEGURADORAS);
        const ramo = pick(RAMOS);
        const asesor = pick(ASESOR_NOMBRES);
        // Emisión sesgada a últimos 24 meses, más densidad reciente
        const mesesAtras = Math.floor(between(0, 24));
        const emision = addDays(hoy, -mesesAtras * 30 - Math.floor(between(0, 28)));
        const fin = addDays(emision, 365);
        const primaNeta = Math.round(between(350_000, 8_500_000));
        const primaTotal = Math.round(primaNeta * between(1.16, 1.24));
        const estado = rand() > 0.12 ? 'vigente' : pick(['cancelada', 'vencida']);
        const tieneSiniestro = rand() < 0.2;

        const { rows: pol } = await c.query<{ id: string }>(
          `INSERT INTO polizas (numero_poliza, cliente_id, aseguradora_id, ramo_id, asesor_id,
             estado, fecha_emision, fecha_inicio, fecha_fin, prima_neta, prima_total,
             softseguros_id, raw)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
          [`POL-${String(totalPolizas + 1).padStart(6, '0')}`, clienteId,
           asegIds.get(aseguradora)!, ramoIds.get(ramo.codigo)!, asesorIds.get(asesor)!,
           estado, fechaISO(emision), fechaISO(emision), fechaISO(fin),
           primaNeta, primaTotal, `ss-${randomUUID()}`,
           JSON.stringify({ demo: true, fuente: 'seed-demo' })]);
        const polizaId = pol[0].id;
        totalPolizas++; totalPrima += primaNeta;

        // 1-12 pagos mensuales según vigencia
        const mesesVigencia = Math.min(mesesAtras === 0 ? 1 : mesesAtras, 12);
        for (let m = 0; m < mesesVigencia; m++) {
          const fechaPago = addDays(emision, m * 30 + 5);
          if (fechaPago > hoy) break;
          const valor = Math.round(primaTotal / 12);
          const comisionPct = between(8, 15);
          const comision = Math.round((valor * comisionPct) / 100);
          totalRecaudo += valor; totalComision += comision;
          await c.query(
            `INSERT INTO pagos (poliza_id, fecha, valor, estado, comision_pct, comision_valor, referencia, raw)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [polizaId, fechaISO(fechaPago), valor,
             rand() > 0.08 ? 'pagado' : pick(['pendiente', 'rechazado']),
             Math.round(comisionPct * 100) / 100, comision,
             `REF-${Math.floor(between(1e8, 9.9e8))}`,
             JSON.stringify({ demo: true })]);
        }
        void tieneSiniestro; // flag informativo del seed
      }
    }

    // Leads
    const estadosLead = ['nuevo', 'contactado', 'enviado_softseguros', 'convertido', 'descartado'];
    for (let i = 0; i < 30; i++) {
      const estado = pick(estadosLead);
      await c.query(
        `INSERT INTO leads (nombre, email, telefono, mensaje, origen, canal, utm_source, estado, asesor_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [nombreCompleto(), `lead${i}@email.com`, `30${Math.floor(between(10000000, 99999999))}`,
         pick(['Quiero cotizar un seguro de auto', 'Necesito seguro de vida para mi familia',
               'Información sobre ARL para mi empresa', 'Renovar póliza de hogar', 'Seguro para mascota']),
         pick(['formulario', 'link_pago', 'cotizador']), pick(['web', 'whatsapp', 'redes']),
         pick(['google', 'facebook', 'instagram', 'directo']), estado,
         rand() > 0.3 ? [...asesorIds.values()][Math.floor(rand() * asesorIds.size)] : null]);
    }

    // Incidencias (bitácora)
    const adminId = (await c.query<{ id: string }>(`SELECT id FROM usuarios WHERE rol='admin' LIMIT 1`)).rows[0]?.id;
    const incidencias = [
      ['Error de dirección en póliza de auto', 'La dirección de riesgo no coincide con la del cliente', 'Dato digitado incorrecto en origen', 'Corregido en Softseguros y resincronizado', 'resuelta', 'media'],
      ['Cédula duplicada en cliente', 'El cliente ya existía con otra grafía del nombre', 'Falta normalización de nombres', 'Merge manual de fichas', 'resuelta', 'baja'],
      ['Retraso en sync nocturno', 'El ETL falló por timeout de la API', 'Rate limit del proveedor', 'Reintento con backoff implementado', 'cerrada', 'alta'],
      ['Pago rechazado sin notificación', 'El cliente no recibió confirmación', 'Webhook de pasarela no configurado', 'Pendiente configurar notificaciones', 'en_proceso', 'media'],
      ['Comisión no calculada en póliza vieja', 'Póliza migrada sin porcentaje de comisión', 'Datos históricos incompletos', 'Se estimó comisión promedio por ramo', 'resuelta', 'baja'],
    ];
    for (const [titulo, desc, causa, solucion, estado, sev] of incidencias) {
      await c.query(
        `INSERT INTO incidencias (titulo, descripcion, causa_raiz, solucion, estado, severidad, creado_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [titulo, desc, causa, solucion, estado, sev, adminId ?? null]);
    }

    // Metas de ejemplo (mes actual y anterior)
    const primerDiaMes = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
    const metas = [
      { periodo: primerDiaMes, tipo: 'prima_neta', valor: 250_000_000, alcance: 'global' },
      { periodo: primerDiaMes, tipo: 'prima_neta', valor: 80_000_000, alcance: 'aseguradora', aseg: 'SURA' },
      { periodo: primerDiaMes, tipo: 'comision', valor: 15_000_000, alcance: 'ramo', ramo: 'AUTO' },
    ];
    for (const m of metas) {
      await c.query(
        `INSERT INTO metas (periodo, tipo_base, valor_objetivo, alcance, aseguradora_id, ramo_id, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [fechaISO(m.periodo), m.tipo, m.valor, m.alcance,
         m.alcance === 'aseguradora' ? asegIds.get(m.aseg!) : null,
         m.alcance === 'ramo' ? ramoIds.get(m.ramo!) : null,
         adminId ?? null]);
    }

    console.log(`[seed:demo] ${totalPolizas} pólizas · $${(totalPrima / 1e6).toFixed(1)}M prima neta · $${(totalRecaudo / 1e6).toFixed(1)}M recaudo · $${(totalComision / 1e6).toFixed(1)}M comisión`);
  });
}

main()
  .catch((err) => { console.error('[seed:demo] error:', err); process.exitCode = 1; })
  .finally(() => pool.end());
