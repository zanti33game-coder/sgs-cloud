import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { clearSession, getUser } from '../api';
import { useState } from 'react';

const NAV = [
  { to: '/', label: 'Dashboard', icon: '📊', roles: ['admin', 'asesor', 'lector'] },
  { to: '/metas', label: 'Metas', icon: '🎯', roles: ['admin', 'asesor', 'lector'] },
  { to: '/bitacora', label: 'Bitácora', icon: '📓', roles: ['admin', 'asesor', 'lector'] },
  { to: '/leads', label: 'Leads', icon: '🎣', roles: ['admin', 'asesor', 'lector'] },
  { to: '/usuarios', label: 'Usuarios', icon: '👥', roles: ['admin'] },
] as const;

const ROL_LABEL: Record<string, string> = { admin: 'Administrador', asesor: 'Asesor', lector: 'Lector' };

export function Layout() {
  const user = getUser();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  const toggleTheme = () => {
    const cur = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = cur;
    localStorage.setItem('sgs_theme', cur);
  };

  const logout = () => { clearSession(); navigate('/login'); };

  return (
    <div className="shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">SGS Cloud<small>Sistema de Gestión</small></div>
        <nav className="nav">
          {NAV.filter((n) => n.roles.includes(user?.rol as never)).map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} onClick={() => setOpen(false)}>
              <span>{n.icon}</span> {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="foot">
          <div className="user-chip">
            <b>{user?.nombre}</b>
            {ROL_LABEL[user?.rol ?? ''] ?? user?.rol}
          </div>
          <button className="btn secondary small" onClick={toggleTheme}>
            {document.documentElement.dataset.theme === 'dark' ? '☀️ Claro' : '🌌 Oscuro'}
          </button>
          <button className="btn secondary small" onClick={logout}>Salir</button>
        </div>
      </aside>
      <main className="main">
        <button className="btn secondary small hamb" onClick={() => setOpen(!open)}>☰ Menú</button>
        <Outlet />
      </main>
    </div>
  );
}
