import { useCallback, useEffect, useState } from 'react';
import { api, getUser } from '../api';
import { ErrorAlert } from '../components/ErrorAlert';

interface Usuario {
  id: string; nombre: string; email: string; rol: string;
  asesorId: string | null; asesorNombre?: string | null;
  activo: boolean; ultimoLogin: string | null; createdAt: string;
}
interface Asesor { id: string; nombre: string }

const ROL_LABEL: Record<string, string> = { admin: 'Administrador', asesor: 'Asesor', lector: 'Lector' };

export function Usuarios() {
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [asesores, setAsesores] = useState<Asesor[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ nombre: '', email: '', password: '', rol: 'lector', asesorId: '' });
  const yo = getUser();

  const load = useCallback(async () => {
    try {
      const [u, c] = await Promise.all([
        api<{ usuarios: Usuario[] }>('/usuarios'),
        api<{ asesores: Asesor[] }>('/produccion/catalogos'),
      ]);
      setUsuarios(u.usuarios); setAsesores(c.asesores);
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const crear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/usuarios', {
        method: 'POST',
        body: JSON.stringify({ ...form, asesorId: form.asesorId || null }),
      });
      setShowForm(false);
      setForm({ nombre: '', email: '', password: '', rol: 'lector', asesorId: '' });
      load();
    } catch (err) { setError(err instanceof Error ? err.message : 'error'); }
  };

  const toggleActivo = async (u: Usuario) => {
    try {
      if (u.activo) {
        await api(`/usuarios/${u.id}`, { method: 'DELETE' });
      } else {
        await api(`/usuarios/${u.id}`, { method: 'PATCH', body: JSON.stringify({ activo: true }) });
      }
      load();
    } catch (e) { setError(e instanceof Error ? e.message : 'error'); }
  };

  return (
    <>
      <div className="topbar">
        <h1>Usuarios</h1>
        <button className="btn" onClick={() => setShowForm(!showForm)}>+ Nuevo usuario</button>
      </div>
      <ErrorAlert error={error} />
      <p className="muted" style={{ marginTop: -8 }}>
        Roles: <b>Administrador</b> edita todo · <b>Asesor</b> ve y registra su producción · <b>Lector</b> solo consulta.
      </p>

      {showForm && (
        <form className="panel" onSubmit={crear}>
          <h3>Nuevo usuario</h3>
          <div className="filters">
            <div><label>Nombre</label><input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} required /></div>
            <div><label>Email</label><input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
            <div><label>Contraseña (mín. 8)</label><input type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
            <div><label>Rol</label>
              <select value={form.rol} onChange={(e) => setForm({ ...form, rol: e.target.value })}>
                <option value="admin">Administrador</option>
                <option value="asesor">Asesor</option>
                <option value="lector">Lector</option>
              </select></div>
            <div><label>Asesor vinculado (opcional)</label>
              <select value={form.asesorId} onChange={(e) => setForm({ ...form, asesorId: e.target.value })}>
                <option value="">—</option>
                {asesores.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
              </select></div>
            <div style={{ alignSelf: 'end' }}><button className="btn" type="submit">Crear</button></div>
          </div>
        </form>
      )}

      <div className="panel">
        <div className="table-wrap">
          <table>
            <thead><tr><th>Nombre</th><th>Email</th><th>Rol</th><th>Asesor</th><th>Estado</th><th>Último login</th><th></th></tr></thead>
            <tbody>
              {usuarios.map((u) => (
                <tr key={u.id}>
                  <td><b>{u.nombre}</b>{u.id === yo?.id && <span className="muted"> (tú)</span>}</td>
                  <td>{u.email}</td>
                  <td><span className="badge neutro">{ROL_LABEL[u.rol] ?? u.rol}</span></td>
                  <td className="muted">{u.asesorNombre ?? '—'}</td>
                  <td>{u.activo ? <span className="badge verde">activo</span> : <span className="badge rojo">inactivo</span>}</td>
                  <td className="muted">{u.ultimoLogin ? new Date(u.ultimoLogin).toLocaleString('es-CO') : 'nunca'}</td>
                  <td>
                    {u.id !== yo?.id && (
                      <button className={`btn small ${u.activo ? 'danger' : 'secondary'}`} onClick={() => toggleActivo(u)}>
                        {u.activo ? 'Desactivar' : 'Activar'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
