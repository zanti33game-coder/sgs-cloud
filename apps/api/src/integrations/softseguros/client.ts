/**
 * Cliente de la API de Softseguros.
 * - Modo real: paginate() itera `next` con page_size (máx 10 según API).
 * - Modo mock (SOFTSEGUROS_MOCK=true): genera datos determinísticos sin red.
 *
 * TODO (Fase 0): mapear campos reales cuando llegue la documentación oficial.
 * Los campos canónicos usados por el ETL están en etl/sync.ts.
 */
import { env } from '../../config/env.js';

export interface Paginated<T> {
  results: T[];
  next: string | null;
  count?: number;
}

interface RawResponse {
  results?: unknown[];
  next?: string | null;
  count?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url: string): Promise<RawResponse> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (env.SOFTSEGUROS_AUTH_TYPE === 'token' && env.SOFTSEGUROS_TOKEN) {
    headers.Authorization = `Token ${env.SOFTSEGUROS_TOKEN}`;
  } else if (env.SOFTSEGUROS_AUTH_TYPE === 'basic' && env.SOFTSEGUROS_USERNAME) {
    headers.Authorization = `Basic ${Buffer.from(`${env.SOFTSEGUROS_USERNAME}:${env.SOFTSEGUROS_PASSWORD}`).toString('base64')}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Softseguros ${res.status} en ${url}`);
  return (await res.json()) as RawResponse;
}

async function* paginateReal<T>(endpoint: string): AsyncGenerator<T> {
  let url: string | null = `${env.SOFTSEGUROS_BASE_URL.replace(/\/$/, '')}/${endpoint.replace(/^\//, '')}?page_size=${env.SOFTSEGUROS_PAGE_SIZE}`;
  while (url) {
    let data: RawResponse | null = null;
    for (let attempt = 0; attempt <= env.SOFTSEGUROS_RETRY_MAX; attempt++) {
      try {
        data = await fetchJson(url);
        break;
      } catch (err) {
        if (attempt === env.SOFTSEGUROS_RETRY_MAX) throw err;
        await sleep(env.SOFTSEGUROS_RETRY_BACKOFF_MS ?? 1000 * 2 ** attempt);
      }
    }
    if (!data) return;
    for (const item of data.results ?? []) yield item as T;
    url = data.next ?? null;
    if (url) await sleep(env.SOFTSEGUROS_RATE_LIMIT_MS);
  }
}

// ── Mock determinístico ──────────────────────────────────────────────
function mockFor<T>(endpoint: string, count: number, factory: (i: number) => T): T[] {
  return Array.from({ length: count }, (_, i) => factory(i));
}

async function* paginateMock<T>(endpoint: string): AsyncGenerator<T> {
  const ep = endpoint.toLowerCase();
  if (ep.includes('poliza') || ep.includes('policy')) {
    for (const p of mockFor('polizas', 40, (i) => ({
      id: `ss-pol-${1000 + i}`, numero: `POL-${String(i + 1).padStart(5, '0')}`,
      cliente: { tipo_doc: 'CC', numero_doc: String(1000000000 + i * 137), nombre: `Cliente Demo ${i + 1}` },
      aseguradora: ['SURA', 'HDI', 'Colmena'][i % 3], ramo: ['Autos', 'Vida', 'Salud'][i % 3],
      asesor: `Asesor ${String.fromCharCode(65 + (i % 5))}`,
      estado: i % 9 === 0 ? 'cancelada' : 'vigente',
      fecha_emision: new Date(Date.now() - i * 18 * 864e5).toISOString().slice(0, 10),
      prima_neta: 500000 + i * 12500, prima_total: 600000 + i * 15000,
    }))) yield p as T;
  } else if (ep.includes('cliente') || ep.includes('customer')) {
    for (const c of mockFor('clientes', 25, (i) => ({
      id: `ss-cli-${2000 + i}`, tipo_doc: i % 5 === 0 ? 'NIT' : 'CC',
      numero_doc: String(2000000000 + i * 991), nombre: `Cliente Demo ${i + 1}`,
      email: `cliente${i + 1}@demo.com`, telefono: `30012345${String(i).padStart(2, '0')}`,
      ciudad: ['Bogotá', 'Medellín', 'Cali'][i % 3],
    }))) yield c as T;
  } else if (ep.includes('pago') || ep.includes('payment')) {
    for (const p of mockFor('pagos', 60, (i) => ({
      id: `ss-pag-${3000 + i}`, poliza_id: `ss-pol-${1000 + (i % 40)}`,
      fecha: new Date(Date.now() - i * 9 * 864e5).toISOString().slice(0, 10),
      valor: 50000 + i * 3200, estado: i % 12 === 0 ? 'pendiente' : 'pagado',
      comision_pct: 10 + (i % 5), referencia: `REF-${400000 + i}`,
    }))) yield p as T;
  } else {
    yield { id: 'mock-empty', endpoint, note: 'endpoint sin mock — devuelve vacío' } as T;
  }
}

/** Itera todos los registros de un endpoint (mock o real según env). */
export async function* paginate<T>(endpoint: string): AsyncGenerator<T> {
  if (env.SOFTSEGUROS_MOCK) {
    yield* paginateMock<T>(endpoint);
  } else {
    yield* paginateReal<T>(endpoint);
  }
}

export const softseguros = {
  mock: env.SOFTSEGUROS_MOCK,
  paginate,
};
