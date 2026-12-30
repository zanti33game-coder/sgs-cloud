import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

// .env vive en la raíz del monorepo (un nivel arriba de apps/api)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
config({ path: path.join(root, '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_PORT: z.coerce.number().int().positive().default(4000),
  APP_URL: z.string().url().default('http://localhost:5173'),
  JWT_SECRET: z.string().min(16, 'JWT_SECRET debe tener al menos 16 caracteres'),
  JWT_EXPIRES_IN: z.string().default('8h'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL es obligatorio'),

  SOFTSEGUROS_BASE_URL: z.string().url().default('https://app.softseguros.com/api/'),
  SOFTSEGUROS_AUTH_TYPE: z.enum(['token', 'basic']).default('token'),
  SOFTSEGUROS_TOKEN: z.string().default(''),
  SOFTSEGUROS_USERNAME: z.string().default(''),
  SOFTSEGUROS_PASSWORD: z.string().default(''),
  SOFTSEGUROS_PAGE_SIZE: z.coerce.number().int().min(1).max(10).default(10),
  SOFTSEGUROS_RATE_LIMIT_MS: z.coerce.number().int().min(0).default(500),
  SOFTSEGUROS_RETRY_MAX: z.coerce.number().int().min(0).default(5),
  SOFTSEGUROS_RETRY_BACKOFF_MS: z.coerce.number().int().min(0).default(1000),
  SOFTSEGUROS_MOCK: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),

  ETL_ENABLED: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  ETL_SYNC_CRON: z.string().default('0 2 * * *'),

  SIIGO_BASE_URL: z.string().url().default('https://api.siigo.com/v1/'),
  SIIGO_USERNAME: z.string().default(''),
  SIIGO_ACCESS_KEY: z.string().default(''),
  SIIGO_MOCK: z
    .string()
    .default('true')
    .transform((v) => v === 'true'),
});

export const env = envSchema.parse(process.env);
export type Env = z.infer<typeof envSchema>;
