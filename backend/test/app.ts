import type { Pool } from 'pg';
import { createApp, type AppOptions } from '../src/app.ts';

export const noLimits = {
  failedLogins: 1000,
  registrations: 1000,
  uploadsPerHour: 1000,
  postsPerHour: 1000,
  answersPerHour: 1000,
  votesPerHour: 1000,
  reportsPerHour: 1000,
};

export const testApp = (pool: Pool, options: Partial<AppOptions> = {}) =>
  createApp(pool, {
    mediaBaseUrl: 'https://media.test',
    sessionSecret: 'a secret that only the tests use',
    secureCookies: false,
    proxies: 0,
    limits: noLimits,
    storage: {
      uploadLink: async (key, sizeBytes) => `https://storage.test/${key}?size=${sizeBytes}`,
      uploadSize: async () => null,
    },
    ...options,
  });
