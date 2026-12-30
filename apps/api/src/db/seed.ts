import bcrypt from 'bcryptjs';
import { pool, query } from './pool.js';

const DEMO_USERS = [
  { nombre: 'Administrador', email: 'admin@seguros.local', password: 'admin123', rol: 'admin' as const },
  { nombre: 'Asesor Demo',    email: 'asesor@seguros.local', password: 'asesor123', rol: 'asesor' as const },
  { nombre: 'Lector Demo',   email: 'lector@seguros.local', password: 'lector123', rol: 'lector' as const },
];

async function main() {
  for (const u of DEMO_USERS) {
    const hash = await bcrypt.hash(u.password, 10);
    await query(
      `INSERT INTO usuarios (nombre, email, password_hash, rol)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (email) DO NOTHING`,
      [u.nombre, u.email, hash, u.rol],
    );
  }
  console.log(`[seed] ${DEMO_USERS.length} usuarios demo asegurados (idempotente)`);

  // Reglas de negocio por defecto — editables en tabla configuracion
  const defaults: Array<[string, unknown]> = [
    ['semaforo_verde_pct', 90],
    ['semaforo_amarillo_pct', 70],
    ['semaforo_naranja_pct', 50],
    ['meta_base_default', 'prima_neta'],
  ];
  for (const [clave, valor] of defaults) {
    await query(
      `INSERT INTO configuracion (clave, valor) VALUES ($1, $2::jsonb)
       ON CONFLICT (clave) DO NOTHING`,
      [clave, JSON.stringify(valor)],
    );
  }
  console.log('[seed] configuración por defecto cargada');
}

main()
  .catch((err) => {
    console.error('[seed] error:', err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
