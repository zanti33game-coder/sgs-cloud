import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';
import { query } from '../db/pool.js';
import { forbidden, unauthorized } from '../lib/errors.js';

export type Rol = 'admin' | 'asesor' | 'lector';

export interface AuthUser {
  id: string;
  email: string;
  nombre: string;
  rol: Rol;
  asesorId: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(user, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN } as jwt.SignOptions);
}

/** Verifica JWT y que el usuario siga activo en BD (un token de usuario
 *  desactivado deja de servir inmediatamente, no al expirar). */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw unauthorized();
    const payload = jwt.verify(header.slice(7), env.JWT_SECRET) as AuthUser;
    const { rows } = await query<{ id: string }>(
      'SELECT id FROM usuarios WHERE id = $1 AND activo = true',
      [payload.id],
    );
    if (!rows[0]) throw unauthorized('Usuario inactivo o inexistente');
    req.user = payload;
    next();
  } catch (err) {
    next(err instanceof jwt.JsonWebTokenError ? unauthorized('Token inválido') : err);
  }
}

export function requireRole(...roles: Rol[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.rol)) return next(forbidden());
    next();
  };
}

/**
 * Scope anti-IDOR para endpoints de producción.
 * - admin / lector → ven todo (null = sin restricción)
 * - asesor → siempre SU asesor_id, ignora el que mande el cliente
 */
export function scopeAsesor(req: Request): string | null {
  if (req.user!.rol === 'asesor') return req.user!.asesorId ?? '00000000-0000-0000-0000-000000000000';
  return null; // admin y lector ven todo
}

export const loginLimiter = rateLimit({
  windowMs: 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'demasiados_intentos' },
});

export const publicIngestLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'demasiadas_solicitudes' },
});
