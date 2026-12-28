import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const LOCAL_DATABASE = 'postgres://editoranalyzer:local-only@localhost:5432/editoranalyzer';

const schema = z
  .object({
    NODE_ENV: z.string().default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    DATABASE_URL: z.string().min(1).optional(),
    MEDIA_BASE_URL: z.string().default('/media'),
    SESSION_SECRET: z.string().min(32).optional(),
    PROXIES: z.coerce.number().int().min(0).max(5).default(0),
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.DATABASE_URL, {
    path: ['DATABASE_URL'],
    message: 'must be set in production',
  })
  .refine((env) => env.NODE_ENV !== 'production' || env.SESSION_SECRET, {
    path: ['SESSION_SECRET'],
    message: 'must be set in production',
  });

/** Reads backend/.env when there is one. Variables that are already set win. */
function localEnvironment() {
  const file = fileURLToPath(new URL('../.env', import.meta.url));
  if (existsSync(file)) process.loadEnvFile(file);
  return process.env;
}

export function loadConfig(env: NodeJS.ProcessEnv = localEnvironment()) {
  const result = schema.safeParse(env);
  if (!result.success) throw new Error(`Bad configuration\n${z.prettifyError(result.error)}`);
  return {
    production: result.data.NODE_ENV === 'production',
    port: result.data.PORT,
    databaseUrl: result.data.DATABASE_URL ?? LOCAL_DATABASE,
    sessionSecret: result.data.SESSION_SECRET ?? 'local-only-secret-not-for-production',
    proxies: result.data.PROXIES,
    mediaBaseUrl: result.data.MEDIA_BASE_URL.replace(/\/+$/, ''),
  };
}
