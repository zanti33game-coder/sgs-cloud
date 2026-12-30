import { Navigate, Route, Routes } from 'react-router-dom';
import { getToken, getUser } from './api';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Metas } from './pages/Metas';
import { Bitacora } from './pages/Bitacora';
import { Leads } from './pages/Leads';
import { Usuarios } from './pages/Usuarios';

function RequireAuth({ children }: { children: React.ReactNode }) {
  return getToken() && getUser() ? <>{children}</> : <Navigate to="/login" replace />;
}

function RequireRole({ roles, children }: { roles: string[]; children: React.ReactNode }) {
  const user = getUser();
  if (!user) return <Navigate to="/login" replace />;
  if (!roles.includes(user.rol)) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route path="/" element={<Dashboard />} />
        <Route path="/metas" element={<Metas />} />
        <Route path="/bitacora" element={<Bitacora />} />
        <Route path="/leads" element={<Leads />} />
        <Route path="/usuarios" element={<RequireRole roles={['admin']}><Usuarios /></RequireRole>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
