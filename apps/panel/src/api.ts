const TOKEN_KEY = 'sgs_token';
const USER_KEY = 'sgs_user';

export interface User {
  id: string;
  nombre: string;
  email: string;
  rol: 'admin' | 'asesor' | 'lector';
  asesorId: string | null;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setSession(token: string, user: User) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}
export function getUser(): User | null {
  try { return JSON.parse(localStorage.getItem(USER_KEY) ?? 'null'); } catch { return null; }
}
export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

/** Wrapper fetch: agrega JWT, parsea JSON, lanza ApiError en !ok. */
export async function api<T = unknown>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
  if (res.status === 401) {
    clearSession();
    window.location.href = '/login';
    throw new ApiError(401, 'sesión_expirada');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? `error_${res.status}`);
  return data as T;
}

// ── Formatos ─────────────────────────────────────────────────────────
export const fmtCOP = (n: number | null | undefined) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(Number(n ?? 0));
export const fmtNum = (n: number | null | undefined) =>
  new Intl.NumberFormat('es-CO').format(Number(n ?? 0));
export const fmtPct = (n: number | null | undefined) => `${Number(n ?? 0).toFixed(1)}%`;
export const fmtFecha = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleDateString('es-CO', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
