import { useCallback, useEffect, useState } from 'react';
import { api, fmtCOP, fmtNum, fmtPct, getUser } from '../api';
import { ErrorAlert } from '../components/ErrorAlert';

interface Meta {
  id: string; periodo: string; tipo_base: string; valor_objetivo: number; alcance: string;
  aseguradora_id: string | null; ramo_id: string | null; asesor_id: string | null;
  umbral_verde: number; umbral_amarillo: number; umbral_naranja: number;
  cerrada: boolean; aseguradora?: string; ramo?: string; asesor?: string;
  producido?: number; cumplimiento_pct?: number; semaforo?: string;
}
interface Catalogos { aseguradoras: { id: string; nombre: string }[]; ramos: { id: string; nombre: string }[]; asesores: { id: string; nombre: string }[] }

const SEMAFORO_CLS: Record<string, string> = { verde: 'verde', amarillo: 'amarillo', naranja: 'naranja', rojo: 'rojo' };
const ALCANCE_LABEL: Record<string, string> = {
  global: 'Global', aseguradora: 'Aseguradora', ramo: 'Ramo', asesor: 'Asesor',
  aseguradora_ramo: 'Aseguradora + Ramo', ramo_asesor: 'Ramo + Asesor', aseguradora_asesor: 'Aseguradora + Asesor',
};

export function Metas() {
  const user = getUser();
  const esAdmin = user?.rol === 'admin';
  const [metas, setMetas] = useState<Meta[]>([]);
  const [cat, setCat] = useState<Catalogos>({ aseguradoras: [], ramos: [], asesores: [] });
  const [periodo, setPeriodo] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    periodo: new Date().toISOString().slice(0, 8) + '01',
    tipoBase: 'prima_neta', valorObjetivo: '', alcance: 'global',
    aseguradoraId: '', ramoId: '', asesorId: '',
  });

  const load = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([
        api<{ metas: Meta[] }>(`/metas/cumplimiento${periodo ? `?periodo=${periodo}` : ''}`),
        api<Catalogos>('/produccion/catalogos'),
      ]);
      setMetas(m.metas); setCat(c);
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  }, [periodo]);
  useEffect(() => { load(); }, [load]);

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/metas', {
        method: 'POST',
        body: JSON.stringify({
          periodo: form.periodo, tipoBase: form.tipoBase,
          valorObjetivo: Number(form.valorObjetivo), alcance: form.alcance,
          aseguradoraId: form.aseguradoraId || null, ramoId: form.ramoId || null,
          asesorId: form.asesorId || null,
        }),
      });
      setShowForm(false); load();
    } catch (err) { setError(err instanceof Error ? err.message : 'error'); }
  };

  const toggleCierre = async (m: Meta) => {
    try {
      await api(`/metas/${m.id}/cerrar`, { method: 'POST', body: JSON.stringify({ cerrar: !m.cerrada }) });
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  };

  const alcanceNecesita = (a: string) => ({
    aseguradora: ['aseguradoraId'], ramo: ['ramoId'], asesor: ['asesorId'],
    aseguradora_ramo: ['aseguradoraId', 'ramoId'],
    ramo_asesor: ['ramoId', 'asesorId'], aseguradora_asesor: ['aseguradoraId', 'asesorId'],
  }[a] ?? []);

  return (
    <>
      <div className="topbar">
        <h1>Metas y semáforo</h1>
        <div className="row">
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} style={{ width: 'auto' }}>
            <option value="">Todos los periodos</option>
            {[...new Set(metas.map((m) => m.periodo.slice(0, 7)))].sort().reverse().map((p) => (
              <option key={p} value={`${p}-01`}>{p}</option>
            ))}
          </select>
          {esAdmin && <button className="btn" onClick={() => setShowForm(!showForm)}>+ Nueva meta</button>}
        </div>
      </div>
      <ErrorAlert error={error} />

      {showForm && (
        <form className="panel" onSubmit={crear}>
          <h3>Nueva meta</h3>
          <div className="filters">
            <div><label>Periodo (mes)</label>
              <input type="month" value={form.periodo.slice(0, 7)} onChange={(e) => setForm({ ...form, periodo: e.target.value + '-01' })} required /></div>
            <div><label>Base</label>
              <select value={form.tipoBase} onChange={(e) => setForm({ ...form, tipoBase: e.target.value })}>
                <option value="prima_neta">Prima neta</option>
                <option value="recaudo">Recaudo</option>
                <option value="comision">Comisión</option>
              </select></div>
            <div><label>Alcance</label>
              <select value={form.alcance} onChange={(e) => setForm({ ...form, alcance: e.target.value })}>
                {Object.entries(ALCANCE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select></div>
            <div><label>Valor objetivo (COP)</label>
              <input type="number" min="1" value={form.valorObjetivo} onChange={(e) => setForm({ ...form, valorObjetivo: e.target.value })} required /></div>
          </div>
          <div className="filters mt">
            {alcanceNecesita(form.alcance).includes('aseguradoraId') && (
              <div><label>Aseguradora</label>
                <select value={form.aseguradoraId} onChange={(e) => setForm({ ...form, aseguradoraId: e.target.value })} required>
                  <option value="">—</option>{cat.aseguradoras.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                </select></div>)}
            {alcanceNecesita(form.alcance).includes('ramoId') && (
              <div><label>Ramo</label>
                <select value={form.ramoId} onChange={(e) => setForm({ ...form, ramoId: e.target.value })} required>
                  <option value="">—</option>{cat.ramos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                </select></div>)}
            {alcanceNecesita(form.alcance).includes('asesorId') && (
              <div><label>Asesor</label>
                <select value={form.asesorId} onChange={(e) => setForm({ ...form, asesorId: e.target.value })} required>
                  <option value="">—</option>{cat.asesores.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
                </select></div>)}
            <div style={{ alignSelf: 'end' }}><button className="btn" type="submit">Guardar meta</button></div>
          </div>
        </form>
      )}

      <div className="panel">
        <div className="table-wrap">
          <table>
            <thead><tr>
              <th>Periodo</th><th>Alcance</th><th>Detalle</th><th>Base</th>
              <th className="num">Objetivo</th><th className="num">Producido</th>
              <th className="num">Cumplimiento</th><th>Semáforo</th><th></th>
            </tr></thead>
            <tbody>
              {metas.map((m) => (
                <tr key={m.id}>
                  <td>{m.periodo.slice(0, 7)}</td>
                  <td>{ALCANCE_LABEL[m.alcance] ?? m.alcance}</td>
                  <td className="muted">
                    {[m.aseguradora, m.ramo, m.asesor].filter(Boolean).join(' · ') || '—'}
                  </td>
                  <td>{m.tipo_base}</td>
                  <td className="num">{fmtCOP(m.valor_objetivo)}</td>
                  <td className="num">{fmtCOP(m.producido)}</td>
                  <td className="num"><b>{fmtPct(m.cumplimiento_pct)}</b></td>
                  <td>
                    <span className={`badge ${SEMAFORO_CLS[m.semaforo ?? ''] ?? 'neutro'}`}>{m.semaforo ?? '—'}</span>
                    {m.cerrada && <span className="badge cerrada"> CERRADA</span>}
                  </td>
                  <td>
                    {esAdmin && (
                      <button className="btn secondary small" onClick={() => toggleCierre(m)}>
                        {m.cerrada ? 'Reabrir' : 'Cerrar'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {!metas.length && <tr><td colSpan={9} className="empty">Sin metas{esAdmin ? ' — crea la primera' : ''}</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: 12 }}>
          Umbrales por defecto: verde ≥90% · amarillo ≥70% · naranja ≥50% · rojo &lt;50%.
          {fmtNum(metas.length)} metas en total.
        </p>
      </div>
    </>
  );
}
