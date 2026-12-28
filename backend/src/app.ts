import express, { type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { createEffectRepository } from './effects/repository.ts';
import { effectRoutes } from './effects/routes.ts';
import { handleErrors, HttpError } from './errors.ts';
import { createSavedRepository } from './saved/repository.ts';
import { savedRoutes } from './saved/routes.ts';
import { createUserRepository } from './users/repository.ts';
import { authRoutes, type AuthLimits } from './users/routes.ts';
import { loadUser, sameSiteOnly, sessions } from './users/session.ts';

export interface AppOptions {
  mediaBaseUrl: string;
  sessionSecret: string;
  secureCookies: boolean;
  /** How many proxies stand in front of the API. Needed to see the visitor's real address. */
  proxies: number;
  limits: AuthLimits;
}

/** Personal answers must not be kept by browsers or proxies. */
const neverCache: RequestHandler = (_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
};

export function createApp(pool: Pool, options: AppOptions) {
  const users = createUserRepository(pool);

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', options.proxies);

  app.get('/api/health', async (_request, response) => {
    await pool.query('select 1');
    response.json({ status: 'ok' });
  });

  app.use('/api', effectRoutes(createEffectRepository(pool, options.mediaBaseUrl)));

  app.use(
    ['/api/auth', '/api/me'],
    neverCache,
    sameSiteOnly,
    express.json({ limit: '20kb' }),
    sessions(pool, options.sessionSecret, options.secureCookies),
    loadUser(users),
  );
  app.use('/api/auth', authRoutes(users, options.limits));
  app.use('/api/me/saved', savedRoutes(createSavedRepository(pool, options.mediaBaseUrl)));

  app.use(() => {
    throw new HttpError(404, 'This address does not exist.');
  });
  app.use(handleErrors);

  return app;
}
