import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { query } from '../../db/pool.js';
import { badRequest } from '../../lib/errors.js';
import { loginLimiter, requireAuth, signToken, type AuthUser } from '../../middleware/auth.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const { rows } = await query<{
    id: string; nombre: string; email: string; password_hash: string;
    rol: AuthUser['rol']; asesor_id: string | null;
  }>(
    `SELECT id, nombre, email, password_hash, rol, asesor_id
     FROM usuarios WHERE email = $1 AND activo = true`,
    [email.toLowerCase()],
  );
  const user = rows[0];
  // Mismo mensaje/error si no existe o password incorrecto (anti-enumeración)
  const ok = user && (await bcrypt.compare(password, user.password_hash));
  if (!user || !ok) throw badRequest('Credenciales inválidas');

  await query('UPDATE usuarios SET ultimo_login = now() WHERE id = $1', [user.id]);

  const authUser: AuthUser = {
    id: user.id, nombre: user.nombre, email: user.email,
    rol: user.rol, asesorId: user.asesor_id,
  };
  res.json({ token: signToken(authUser), user: authUser });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});
