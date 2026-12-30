import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, setSession, ApiError } from '../api';
import { ErrorAlert } from '../components/ErrorAlert';

export function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true); setError(null);
    try {
      const res = await api<{ token: string; user: Parameters<typeof setSession>[1] }>(
        '/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
      setSession(res.token, res.user);
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiError ? 'Credenciales inválidas' : 'Error de conexión');
    } finally { setLoading(false); }
  };

  return (
    <div className="login-wrap">
      <form className="login-card card" onSubmit={submit}>
        <h1>SGS Cloud</h1>
        <div className="sub">Sistema de Gestión de Seguros</div>
        <label>Email</label>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
        <label>Contraseña</label>
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        <div className="mt">
          <button className="btn" style={{ width: '100%', justifyContent: 'center' }} disabled={loading}>
            {loading ? 'Ingresando…' : 'Ingresar'}
          </button>
        </div>
        <ErrorAlert error={error} />
      </form>
    </div>
  );
}
