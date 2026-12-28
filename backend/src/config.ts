import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const LOCAL_DATABASE = 'postgres://editoranalyzer:local-only@localhost:5432/editoranalyzer';

const REQUIRED_IN_PRODUCTION = [
  'DATABASE_URL',
  'SESSION_SECRET',
  'S3_ENDPOINT',
  'S3_ACCESS_KEY_ID',
  'S3_SECRET_ACCESS_KEY',
] as const;

const schema = z
  .object({
    NODE_ENV: z.string().default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(8080),
    DATABASE_URL: z.string().min(1).optional(),
    MEDIA_BASE_URL: z.string().default('/media'),
    SESSION_SECRET: z.string().min(32).optional(),
    S3_ENDPOINT: z.url().optional(),
    S3_REGION: z.string().default('auto'),
    S3_ACCESS_KEY_ID: z.string().min(1).optional(),
    S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    S3_UPLOAD_BUCKET: z.string().default('uploads'),
    S3_MEDIA_BUCKET: z.string().default('media'),
    S3_CREATE_BUCKETS: z.stringbool().default(false),
    PROXIES: z.coerce.number().int().min(0).max(5).default(0),
  })
  .superRefine((env, context) => {
    if (env.NODE_ENV !== 'production') return;
    for (const name of REQUIRED_IN_PRODUCTION) {
      if (!env[name]) context.addIssue({ code: 'custom', path: [name], message: 'must be set in production' });
    }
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
    storage: {
      endpoint: result.data.S3_ENDPOINT ?? 'http://localhost:8333',
      region: result.data.S3_REGION,
      accessKeyId: result.data.S3_ACCESS_KEY_ID ?? 'local',
      secretAccessKey: result.data.S3_SECRET_ACCESS_KEY ?? 'local-only-secret',
      uploadBucket: result.data.S3_UPLOAD_BUCKET,
      mediaBucket: result.data.S3_MEDIA_BUCKET,
    },
    createBuckets: result.data.S3_CREATE_BUCKETS,
    proxies: result.data.PROXIES,
    mediaBaseUrl: result.data.MEDIA_BASE_URL.replace(/\/+$/, ''),
  };
}
