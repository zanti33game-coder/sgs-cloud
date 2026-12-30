import { useCallback, useEffect, useState } from 'react';
import { api, fmtCOP, fmtNum, fmtPct, getUser } from '../api';
import { LineChart } from '../components/LineChart';
import { ErrorAlert } from '../components/ErrorAlert';

interface Catalogos { aseguradoras: { id: string; nombre: string }[]; ramos: { id: string; nombre: string }[]; asesores: { id: string; nombre: string }[] }
interface Kpis { actual: Record<string, number>; variacion: Record<string, number> }
interface Serie { puntos: { fecha: string; polizas: number; prima_neta: number; recaudo: number; comision: number }[] }
interface AsegComp { aseguradoras: { id: string; nombre: string; polizas: number; prima_neta: number; share: number; tasa_cancelacion: number }[] }
interface Drill {
  resumen: Record<string, number>; porRamo: { ramo: string; polizas: number; prima_neta: number }[];
  porAsesor: { nombre: string; polizas: number; prima_neta: number }[];
  porAseguradora: { nombre: string; polizas: number; prima_neta: number }[];
}

const PERIODOS = [
  { v: 'semana', l: 'Esta semana' }, { v: 'mes', l: 'Este mes' },
  { v: 'trimestre', l: 'Este trimestre' }, { v: 'ano', l: 'Este año' },
];
const GRANULARIDADES = [{ v: 'dia', l: 'Día' }, { v: 'semana', l: 'Semana' }, { v: 'mes', l: 'Mes' }];

function qs(params: Record<string, string>) {
  return Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
}

export function Dashboard() {
  const user = getUser();
  const [periodo, setPeriodo] = useState('mes');
  const [gran, setGran] = useState('mes');
  const [asesorId, setAsesorId] = useState('');
  const [asegId, setAsegId] = useState('');
  const [ramoId, setRamoId] = useState('');
  const [cat, setCat] = useState<Catalogos>({ aseguradoras: [], ramos: [], asesores: [] });
  const [kpis, setKpis] = useState<Kpis | null>(null);
  const [serie, setSerie] = useState<Serie>({ puntos: [] });
  const [comp, setComp] = useState<AsegComp>({ aseguradoras: [] });
  const [drill, setDrill] = useState<{ tipo: string; nombre: string; data: Drill } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const filtros = { periodo, asesor_id: asesorId, aseguradora_id: asegId, ramo_id: ramoId };
  const queryStr = qs(filtros);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [k, s, c] = await Promise.all([
        api<Kpis>(`/produccion/kpis?periodo=${periodo}`),
        api<Serie>(`/produccion/serie?${qs({ ...filtros, granularidad: gran })}`),
        api<AsegComp>(`/produccion/comparativo/aseguradoras?${qs({ asesor_id: asesorId, ramo_id: ramoId })}`),
      ]);
      setKpis(k); setSerie(s); setComp(c);
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
    finally { setLoading(false); }
  }, [periodo, gran, asesorId, asegId, ramoId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api<Catalogos>('/produccion/catalogos').then(setCat).catch(() => {});
  }, []);

  const openDrill = async (tipo: 'aseguradora' | 'asesor', id: string, nombre: string) => {
    try {
      const data = await api<Drill>(`/produccion/drill/${tipo}/${id}?${queryStr}`);
      setDrill({ tipo, nombre, data });
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  };

  const kpiCard = (label: string, value: number | undefined, money: boolean, delta?: number) => (
    <div className="card" key={label}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{money ? fmtCOP(value) : fmtNum(value)}</div>
      {delta !== undefined && (
        <div className={`kpi-delta ${delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat'}`}>
          {delta > 0 ? '▲' : delta < 0 ? '▼' : '■'} {fmtPct(Math.abs(delta))} vs periodo anterior
        </div>
      )}
    </div>
  );

  const labels = serie.puntos.map((p) => p.fecha.slice(0, 10));
  const chartSeries = [
    { name: 'Prima neta', color: '#c9a227', data: serie.puntos.map((p) => p.prima_neta) },
    { name: 'Recaudo', color: '#3498db', data: serie.puntos.map((p) => p.recaudo) },
    { name: 'Comisión', color: '#2ecc71', data: serie.puntos.map((p) => p.comision) },
  ];

  const totalAseg = comp.aseguradoras.reduce((s, a) => s + a.prima_neta, 0);
  const maxAseg = Math.max(...comp.aseguradoras.map((a) => a.prima_neta), 1);

  return (
    <>
      <div className="topbar">
        <h1>Dashboard{user?.rol === 'asesor' ? ' — mi producción' : ''}</h1>
        <div className="filters">
          <div>
            <label>Periodo</label>
            <select value={periodo} onChange={(e) => setPeriodo(e.target.value)}>
              {PERIODOS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
            </select>
          </div>
          <div>
            <label>Ver por</label>
            <select value={gran} onChange={(e) => setGran(e.target.value)}>
              {GRANULARIDADES.map((g) => <option key={g.v} value={g.v}>{g.l}</option>)}
            </select>
          </div>
          <div>
            <label>Asesor</label>
            <select value={asesorId} onChange={(e) => setAsesorId(e.target.value)}>
              <option value="">Todos</option>
              {cat.asesores.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
            </select>
          </div>
          <div>
            <label>Aseguradora</label>
            <select value={asegId} onChange={(e) => setAsegId(e.target.value)}>
              <option value="">Todas</option>
              {cat.aseguradoras.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
            </select>
          </div>
          <div>
            <label>Ramo</label>
            <select value={ramoId} onChange={(e) => setRamoId(e.target.value)}>
              <option value="">Todos</option>
              {cat.ramos.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
            </select>
          </div>
        </div>
      </div>

      <ErrorAlert error={error} />

      <div className="cards">
        {kpiCard('Pólizas', kpis?.actual.polizas, false, kpis?.variacion.polizas)}
        {kpiCard('Prima neta', kpis?.actual.prima_neta, true, kpis?.variacion.prima_neta)}
        {kpiCard('Clientes', kpis?.actual.clientes, false, kpis?.variacion.clientes)}
      </div>

      <div className="panel">
        <h3>Producción en el tiempo {loading && <span className="muted">(cargando…)</span>}</h3>
        <LineChart labels={labels} series={chartSeries} />
      </div>

      <div className="panel">
        <h3>Comparativo por aseguradora <span className="muted">— clic para detalle</span></h3>
        <div className="table-wrap">
          <table>
            <thead><tr>
              <th>Aseguradora</th><th className="num">Pólizas</th><th className="num">Prima neta</th>
              <th className="num">Share</th><th className="num">Cancelación</th><th style={{ width: '22%' }}>Share bar</th>
            </tr></thead>
            <tbody>
              {comp.aseguradoras.map((a) => (
                <tr key={a.id} className="clickable" onClick={() => openDrill('aseguradora', a.id, a.nombre)}>
                  <td><b>{a.nombre}</b></td>
                  <td className="num">{fmtNum(a.polizas)}</td>
                  <td className="num">{fmtCOP(a.prima_neta)}</td>
                  <td className="num">{fmtPct(a.share)}</td>
                  <td className="num">{fmtPct(a.tasa_cancelacion)}</td>
                  <td><div className="share-bar"><div style={{ width: `${(a.prima_neta / maxAseg) * 100}%` }} /></div></td>
                </tr>
              ))}
              {!comp.aseguradoras.length && <tr><td colSpan={6} className="empty">Sin datos</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {drill && (
        <div className="panel drill">
          <div className="panel-head">
            <h3>{drill.tipo === 'aseguradora' ? 'Aseguradora' : 'Asesor'}: {drill.nombre}</h3>
            <button className="btn secondary small" onClick={() => setDrill(null)}>✕ Cerrar</button>
          </div>
          <div className="cards">
            <div className="card"><div className="kpi-label">Pólizas</div><div className="kpi-value">{fmtNum(drill.data.resumen.polizas)}</div></div>
            <div className="card"><div className="kpi-label">Prima neta</div><div className="kpi-value">{fmtCOP(drill.data.resumen.prima_neta)}</div></div>
            <div className="card"><div className="kpi-label">Recaudo</div><div className="kpi-value">{fmtCOP(drill.data.resumen.recaudo)}</div></div>
            <div className="card"><div className="kpi-label">Comisión</div><div className="kpi-value">{fmtCOP(drill.data.resumen.comision)}</div></div>
          </div>
          <div className="drill-grid">
            <div>
              <h4 className="muted">Por ramo</h4>
              <table className="mini-table">
                <tbody>
                  {drill.data.porRamo.map((r) => (
                    <tr key={r.ramo}><td>{r.ramo}</td><td className="num">{fmtNum(r.polizas)}</td><td className="num">{fmtCOP(r.prima_neta)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="muted">{drill.tipo === 'aseguradora' ? 'Quién vendió' : 'Aseguradoras vendidas'}</h4>
              <table className="mini-table">
                <tbody>
                  {(drill.tipo === 'aseguradora' ? drill.data.porAsesor : drill.data.porAseguradora).map((r) => {
                    const total = drill.data.resumen.prima_neta || 1;
                    return (
                      <tr key={r.nombre}>
                        <td>{r.nombre}</td><td className="num">{fmtNum(r.polizas)}</td>
                        <td className="num">{fmtCOP(r.prima_neta)}</td>
                        <td className="num">{fmtPct((Number(r.prima_neta) / total) * 100)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
