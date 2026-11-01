import dotenv from 'dotenv';
import { z } from 'zod';

// Load environment variables from .env file if present
dotenv.config();

const envSchema = z.object({
  PORT: z
    .string()
    .default('5000')
    .transform((val) => parseInt(val, 10))
    .refine((val) => !isNaN(val) && val > 0 && val < 65536, {
      message: 'PORT must be a valid port number between 1 and 65535',
    }),
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  SERVE_FRONTEND: z.string().optional().transform(value => value === undefined ? process.env.NODE_ENV === 'production' : value === 'true'),
  PUBLIC_ORIGIN: z.string().url().optional(),
  RENDER_EXTERNAL_URL: z.string().url().optional(),
  MONGODB_DB_NAME: z.string().min(1).optional(),
  SEED_DEMO_DATA: z.string().default('false').transform(value => value === 'true'),
  MONGODB_URI: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined)),
  CLIENT_ORIGINS: z
    .string()
    .default('http://localhost:5173')
    .transform((val) => val.split(',').map((origin) => origin.trim())),
  DEMO_MODE: z
    .string()
    .default('true')
    .transform((val) => val.toLowerCase() === 'true'),
  DEMO_CLINIC_ID: z
    .string()
    .default('demo-clinic'),
});

export type Env = z.infer<typeof envSchema>;

function parseEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    console.error('❌ Environment validation failed:');
    for (const issue of result.error.issues) {
      console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
    }
    process.exit(1);
  }
  return result.data;
}

export const env = parseEnv();

