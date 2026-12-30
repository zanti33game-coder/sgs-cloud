import crypto from 'node:crypto';

/** SHA-256 de una IP — nunca guardamos IPs en claro (privacidad). */
export function hashIp(ip: string | undefined): string | null {
  if (!ip) return null;
  return crypto.createHash('sha256').update(ip).digest('hex');
}

export function hashPayload(payload: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

const ESPECIAL = /[.*+?^${}()|[\]\\]/g;

/** Escapa comodines de LIKE para búsquedas ILIKE seguras sobre índices. */
export function escapeLike(s: string): string {
  return s.replace(ESPECIAL, '\\$&');
}
