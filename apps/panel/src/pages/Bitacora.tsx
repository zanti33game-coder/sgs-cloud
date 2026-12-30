import { useCallback, useEffect, useState } from 'react';
import { api, fmtFecha, getUser } from '../api';
import { ErrorAlert } from '../components/ErrorAlert';

interface Incidencia {
  id: string; titulo: string; descripcion: string | null; causa_raiz: string | null;
  solucion: string | null; estado: string; severidad: string; fecha: string;
  creado_por_nombre?: string; tags: string[];
}

const SEV_CLS: Record<string, string> = { baja: 'neutro', media: 'amarillo', alta: 'naranja', critica: 'rojo' };
const EST_CLS: Record<string, string> = { abierta: 'rojo', en_proceso: 'amarillo', resuelta: 'verde', cerrada: 'neutro' };

export function Bitacora() {
  const user = getUser();
  const puedeEditar = user?.rol === 'admin' || user?.rol === 'asesor';
  const [items, setItems] = useState<Incidencia[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState({ estado: '', severidad: '', q: '' });
  const [form, setForm] = useState({ titulo: '', descripcion: '', causaRaiz: '', solucion: '', severidad: 'media' });
  const [showForm, setShowForm] = useState(false);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (filtro.estado) params.set('estado', filtro.estado);
      if (filtro.severidad) params.set('severidad', filtro.severidad);
      if (filtro.q) params.set('q', filtro.q);
      const res = await api<{ incidencias: Incidencia[] }>(`/bitacora?${params}`);
      setItems(res.incidencias);
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  }, [filtro]);
  useEffect(() => { load(); }, [load]);

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/bitacora', { method: 'POST', body: JSON.stringify(form) });
      setShowForm(false); setForm({ titulo: '', descripcion: '', causaRaiz: '', solucion: '', severidad: 'media' });
      load();
    } catch (err) { setError(err instanceof Error ? err.message : 'error'); }
  };

  const cambiarEstado = async (i: Incidencia, estado: string) => {
    try {
      await api(`/bitacora/${i.id}`, { method: 'PATCH', body: JSON.stringify({ estado }) });
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  };

  return (
    <>
      <div className="topbar">
        <h1>Bitácora de incidencias</h1>
        <div className="row">
          <input placeholder="Buscar…" value={filtro.q} onChange={(e) => setFiltro({ ...filtro, q: e.target.value })} style={{ width: 180 }} />
          <select value={filtro.estado} onChange={(e) => setFiltro({ ...filtro, estado: e.target.value })} style={{ width: 'auto' }}>
            <option value="">Todos los estados</option>
            {['abierta', 'en_proceso', 'resuelta', 'cerrada'].map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {puedeEditar && <button className="btn" onClick={() => setShowForm(!showForm)}>+ Registrar</button>}
        </div>
      </div>
      <ErrorAlert error={error} />

      {showForm && (
        <form className="panel" onSubmit={crear}>
          <h3>Nueva incidencia</h3>
          <label>Título</label>
          <input value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} required />
          <div className="filters mt">
            <div><label>Descripción</label><textarea rows={2} value={form.descripcion} onChange={(e) => setForm({ ...form, descripcion: e.target.value })} /></div>
            <div><label>Causa raíz</label><input value={form.causaRaiz} onChange={(e) => setForm({ ...form, causaRaiz: e.target.value })} /></div>
            <div><label>Solución</label><input value={form.solucion} onChange={(e) => setForm({ ...form, solucion: e.target.value })} /></div>
            <div><label>Severidad</label>
              <select value={form.severidad} onChange={(e) => setForm({ ...form, severidad: e.target.value })}>
                {['baja', 'media', 'alta', 'critica'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select></div>
          </div>
          <div className="mt"><button className="btn" type="submit">Guardar</button></div>
        </form>
      )}

      <div className="panel">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Fecha</th><th>Título</th><th>Severidad</th><th>Estado</th><th>Registró</th><th></th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>{fmtFecha(i.fecha)}</td>
                  <td>
                    <b>{i.titulo}</b>
                    {i.descripcion && <div className="muted" style={{ fontSize: 12 }}>{i.descripcion}</div>}
                    {(i.causa_raiz || i.solucion) && (
                      <details style={{ fontSize: 12 }}>
                        <summary className="muted">causa / solución</summary>
                        {i.causa_raiz && <div><b>Causa:</b> {i.causa_raiz}</div>}
                        {i.solucion && <div><b>Solución:</b> {i.solucion}</div>}
                      </details>
                    )}
                  </td>
                  <td><span className={`badge ${SEV_CLS[i.severidad]}`}>{i.severidad}</span></td>
                  <td><span className={`badge ${EST_CLS[i.estado]}`}>{i.estado.replace('_', ' ')}</span></td>
                  <td className="muted">{i.creado_por_nombre ?? '—'}</td>
                  <td>
                    {puedeEditar && i.estado !== 'cerrada' && (
                      <select value="" onChange={(e) => e.target.value && cambiarEstado(i, e.target.value)} style={{ width: 'auto', padding: '4px 8px', fontSize: 12 }}>
                        <option value="">cambiar…</option>
                        {['abierta', 'en_proceso', 'resuelta', 'cerrada'].filter((s) => s !== i.estado).map((s) => (
                          <option key={s} value={s}>{s.replace('_', ' ')}</option>
                        ))}
                      </select>
                    )}
                  </td>
                </tr>
              ))}
              {!items.length && <tr><td colSpan={6} className="empty">Sin incidencias registradas</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
