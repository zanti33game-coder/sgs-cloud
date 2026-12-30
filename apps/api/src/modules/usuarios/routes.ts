import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';

export const usuariosRouter = Router();
usuariosRouter.use(requireAuth, requireRole('admin'));

const createSchema = z.object({
  nombre: z.string().min(2).max(120),
  email: z.string().email(),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
  rol: z.enum(['admin', 'asesor', 'lector']),
  asesorId: z.string().uuid().nullable().optional(),
});

const updateSchema = createSchema.partial().omit({ password: true }).extend({
  password: z.string().min(8).optional(),
  activo: z.boolean().optional(),
});

function toDto(r: {
  id: string; nombre: string; email: string; rol: string;
  asesor_id: string | null; activo: boolean; ultimo_login: string | null; created_at: string;
}) {
  return {
    id: r.id, nombre: r.nombre, email: r.email, rol: r.rol,
    asesorId: r.asesor_id, activo: r.activo,
    ultimoLogin: r.ultimo_login, createdAt: r.created_at,
  };
}

usuariosRouter.get('/', async (_req, res) => {
  const { rows } = await query(
    `SELECT u.id, u.nombre, u.email, u.rol, u.asesor_id, u.activo, u.ultimo_login, u.created_at,
            a.nombre AS asesor_nombre
     FROM usuarios u LEFT JOIN asesores a ON a.id = u.asesor_id
     ORDER BY u.created_at`,
  );
  res.json({
    usuarios: rows.map((r) => ({
      ...toDto(r as never),
      asesorNombre: (r as { asesor_nombre?: string }).asesor_nombre ?? null,
    })),
  });
});

usuariosRouter.post('/', async (req, res) => {
  const body = createSchema.parse(req.body);
  const hash = await bcrypt.hash(body.password, 10);
  try {
    const { rows } = await query(
      `INSERT INTO usuarios (nombre, email, password_hash, rol, asesor_id)
       VALUES ($1,$2,$3,$4,$5) RETURNING id, nombre, email, rol, asesor_id, activo, ultimo_login, created_at`,
      [body.nombre, body.email.toLowerCase(), hash, body.rol, body.asesorId ?? null],
    );
    res.status(201).json({ usuario: toDto(rows[0] as never) });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') throw badRequest('Ya existe un usuario con ese email');
    throw err;
  }
});

usuariosRouter.patch('/:id', async (req, res) => {
  const body = updateSchema.parse(req.body);
  const sets: string[] = [];
  const params: unknown[] = [];
  const fields: Record<string, unknown> = {
    nombre: body.nombre,
    email: body.email?.toLowerCase(),
    rol: body.rol,
    asesor_id: body.asesorId,
    activo: body.activo,
  };
  for (const [col, val] of Object.entries(fields)) {
    if (val !== undefined) { params.push(val); sets.push(`${col} = $${params.length}`); }
  }
  if (body.password) {
    params.push(await bcrypt.hash(body.password, 10));
    sets.push(`password_hash = $${params.length}`);
  }
  if (!sets.length) throw badRequest('Nada que actualizar');
  params.push(req.params.id);
  const { rows } = await query(
    `UPDATE usuarios SET ${sets.join(', ')} WHERE id = $${params.length}
     RETURNING id, nombre, email, rol, asesor_id, activo, ultimo_login, created_at`,
    params,
  );
  if (!rows[0]) throw notFound('Usuario no encontrado');
  res.json({ usuario: toDto(rows[0] as never) });
});

usuariosRouter.delete('/:id', async (req, res) => {
  // Borrado lógico: desactivar, nunca DELETE físico (preserva auditoría)
  const { rows } = await query(
    `UPDATE usuarios SET activo = false WHERE id = $1 AND activo = true
     RETURNING id`,
    [req.params.id],
  );
  if (!rows[0]) throw notFound('Usuario no encontrado o ya inactivo');
  res.json({ ok: true });
});
