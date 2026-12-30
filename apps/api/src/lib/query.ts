import type { Request } from 'express';
import { badRequest } from './errors.js';

/** Parsea ?page=&page_size= con límites duros. */
export function pagination(req: Request, maxSize = 50) {
  const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
  const pageSize = Math.min(maxSize, Math.max(1, parseInt(String(req.query.page_size ?? '25'), 10) || 25));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

/** Valida que un query param de fecha tenga formato YYYY-MM-DD. */
export function fechaQuery(v: unknown, campo: string): string | null {
  if (v == null || v === '') return null;
  const s = String(v);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw badRequest(`${campo} debe tener formato YYYY-MM-DD`);
  return s;
}
