import { useCallback, useEffect, useState } from 'react';
import { api, fmtFecha, getUser } from '../api';
import { LineChart } from '../components/LineChart';
import { ErrorAlert } from '../components/ErrorAlert';

interface Lead {
  id: string; nombre: string; email: string | null; telefono: string | null;
  origen: string; canal: string | null; utm_source: string | null;
  estado: string; asesor_nombre?: string; created_at: string; mensaje: string | null;
}
interface Stats {
  total: number; convertidos: number; delMes: number; tasaConversion: number;
  porEstado: { estado: string; total: number }[];
  porAsesor: { nombre: string | null; leads: number; convertidos: number }[];
  serie: { semana: string; total: number }[];
}

const EST_CLS: Record<string, string> = {
  nuevo: 'neutro', contactado: 'amarillo', enviado_softseguros: 'azul',
  convertido: 'verde', descartado: 'rojo',
};
const ESTADOS = ['nuevo', 'contactado', 'enviado_softseguros', 'convertido', 'descartado'];

export function Leads() {
  const user = getUser();
  const puedeEditar = user?.rol === 'admin' || user?.rol === 'asesor';
  const [stats, setStats] = useState<Stats | null>(null);
  const [leads, setLeads] = useState<Lead[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [filtros, setFiltros] = useState({ q: '', estado: '', desde: '', hasta: '' });
  const [error, setError] = useState<string | null>(null);
  const pageSize = 15;

  const loadStats = useCallback(async () => {
    try { setStats(await api<Stats>('/leads/stats')); }
    catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  }, []);

  const loadLeads = useCallback(async () => {
    try {
      const p = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
      Object.entries(filtros).forEach(([k, v]) => v && p.set(k, v));
      const res = await api<{ leads: Lead[]; total: number }>(`/leads?${p}`);
      setLeads(res.leads); setTotal(res.total);
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  }, [page, filtros]);

  useEffect(() => { loadStats(); }, [loadStats]);
  useEffect(() => { loadLeads(); }, [loadLeads]);

  const cambiarEstado = async (l: Lead, estado: string) => {
    try {
      await api(`/leads/${l.id}`, { method: 'PATCH', body: JSON.stringify({ estado }) });
      loadLeads(); loadStats();
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  };

  const maxEstado = Math.max(...(stats?.porEstado.map((e) => e.total) ?? [1]), 1);
  const maxAsesor = Math.max(...(stats?.porAsesor.map((a) => a.leads) ?? [1]), 1);

  return (
    <>
      <div className="topbar">
        <h1>Leads</h1>
        <div className="row">
          <input placeholder="Buscar nombre/email/tel…" value={filtros.q}
            onChange={(e) => { setFiltros({ ...filtros, q: e.target.value }); setPage(1); }} style={{ width: 200 }} />
          <select value={filtros.estado} onChange={(e) => { setFiltros({ ...filtros, estado: e.target.value }); setPage(1); }} style={{ width: 'auto' }}>
            <option value="">Todos los estados</option>
            {ESTADOS.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
          </select>
          <input type="date" value={filtros.desde} onChange={(e) => { setFiltros({ ...filtros, desde: e.target.value }); setPage(1); }} style={{ width: 'auto' }} />
          <input type="date" value={filtros.hasta} onChange={(e) => { setFiltros({ ...filtros, hasta: e.target.value }); setPage(1); }} style={{ width: 'auto' }} />
        </div>
      </div>
      <ErrorAlert error={error} />

      {stats && (
        <>
          <div className="cards">
            <div className="card"><div className="kpi-label">Total leads</div><div className="kpi-value">{stats.total}</div></div>
            <div className="card"><div className="kpi-label">Este mes</div><div className="kpi-value">{stats.delMes}</div></div>
            <div className="card"><div className="kpi-label">Convertidos</div><div className="kpi-value">{stats.convertidos}</div></div>
            <div className="card"><div className="kpi-label">Tasa de conversión</div><div className="kpi-value">{stats.tasaConversion}%</div></div>
          </div>

          <div className="panel">
            <h3>Embudo de conversión</h3>
            {stats.porEstado.map((e) => (
              <div key={e.estado} className="row mt" style={{ gap: 10 }}>
                <span style={{ width: 160, fontSize: 12 }}>{e.estado.replace('_', ' ')}</span>
                <div className="share-bar" style={{ flex: 1 }}>
                  <div style={{ width: `${(e.total / maxEstado) * 100}%`, background: 'var(--blue)' }} />
                </div>
                <span className="num" style={{ width: 90, textAlign: 'right' }}>{e.total} · {stats.total ? Math.round((e.total / stats.total) * 100) : 0}%</span>
              </div>
            ))}
          </div>

          <div className="panel">
            <h3>Leads por semana</h3>
            <LineChart
              labels={stats.serie.map((s) => s.semana.slice(0, 10))}
              series={[{ name: 'Leads', color: '#c9a227', data: stats.serie.map((s) => s.total) }]}
              height={180}
            />
          </div>

          <div className="panel">
            <h3>Conversión por asesor</h3>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Asesor</th><th className="num">Leads</th><th className="num">Convertidos</th><th className="num">Tasa</th></tr></thead>
                <tbody>
                  {stats.porAsesor.map((a, i) => (
                    <tr key={i}>
                      <td>{a.nombre ?? 'Sin asignar'}</td>
                      <td className="num">{a.leads}</td>
                      <td className="num">{a.convertidos}</td>
                      <td className="num">{a.leads ? Math.round((a.convertidos / a.leads) * 100) : 0}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <div className="panel">
        <h3>Listado ({total})</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Fecha</th><th>Nombre</th><th>Contacto</th><th>Origen</th><th>Estado</th><th>Asesor</th><th></th></tr></thead>
            <tbody>
              {leads.map((l) => (
                <tr key={l.id}>
                  <td>{fmtFecha(l.created_at)}</td>
                  <td><b>{l.nombre}</b>{l.mensaje && <div className="muted" style={{ fontSize: 12 }}>{l.mensaje.slice(0, 60)}{l.mensaje.length > 60 ? '…' : ''}</div>}</td>
                  <td className="muted" style={{ fontSize: 12 }}>{[l.email, l.telefono].filter(Boolean).join(' · ') || '—'}</td>
                  <td>{l.origen}{l.utm_source ? ` · ${l.utm_source}` : ''}</td>
                  <td><span className={`badge ${EST_CLS[l.estado] ?? 'neutro'}`}>{l.estado.replace('_', ' ')}</span></td>
                  <td className="muted">{l.asesor_nombre ?? '—'}</td>
                  <td>
                    {puedeEditar && (
                      <select value={l.estado} onChange={(e) => cambiarEstado(l, e.target.value)} style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}>
                        {ESTADOS.map((s) => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
              {!leads.length && <tr><td colSpan={7} className="empty">Sin leads</td></tr>}
            </tbody>
          </table>
        </div>
        {total > pageSize && (
          <div className="row mt spread">
            <button className="btn secondary small" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Anterior</button>
            <span className="muted">Página {page} de {Math.ceil(total / pageSize)}</span>
            <button className="btn secondary small" disabled={page >= Math.ceil(total / pageSize)} onClick={() => setPage(page + 1)}>Siguiente →</button>
          </div>
        )}
      </div>
    </>
  );
}
