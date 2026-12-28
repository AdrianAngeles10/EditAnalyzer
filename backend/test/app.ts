import type { Pool } from 'pg';
import { createApp, type AppOptions } from '../src/app.ts';

export const testApp = (pool: Pool, options: Partial<AppOptions> = {}) =>
  createApp(pool, {
    mediaBaseUrl: 'https://media.test',
    sessionSecret: 'a secret that only the tests use',
    secureCookies: false,
    proxies: 0,
    limits: { failedLogins: 1000, registrations: 1000 },
    ...options,
  });
