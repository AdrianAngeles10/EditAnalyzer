import express, { type RequestHandler } from 'express';
import type { Pool } from 'pg';
import { createAuthorRepository } from './effects/author-repository.ts';
import { authorRoutes } from './effects/author-routes.ts';
import { createEffectRepository } from './effects/repository.ts';
import { effectRoutes } from './effects/routes.ts';
import { handleErrors, HttpError } from './errors.ts';
import { createMediaRepository } from './media/repository.ts';
import { mediaRoutes, type UploadStorage } from './media/routes.ts';
import { createAdminRepository } from './moderation/admin.ts';
import { createReportRepository } from './moderation/reports.ts';
import { adminRoutes, reportRoutes } from './moderation/routes.ts';
import { createQuestionRepository } from './questions/repository.ts';
import { answerRoutes, questionRoutes, type PostLimits } from './questions/routes.ts';
import { createSavedRepository } from './saved/repository.ts';
import { savedRoutes } from './saved/routes.ts';
import { createUserRepository } from './users/repository.ts';
import { authRoutes, type AuthLimits } from './users/routes.ts';
import { loadUser, requireUser, sameSiteOnly, sessions } from './users/session.ts';

export interface AppOptions {
  mediaBaseUrl: string;
  sessionSecret: string;
  secureCookies: boolean;
  /** How many proxies stand in front of the API. Needed to see the visitor's real address. */
  proxies: number;
  limits: AuthLimits & PostLimits & { uploadsPerHour: number; reportsPerHour: number };
  storage: UploadStorage;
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

  const effects = createEffectRepository(pool, options.mediaBaseUrl);
  app.use('/api', effectRoutes(effects));

  app.use(
    ['/api/auth', '/api/me', '/api/media', '/api/questions', '/api/answers', '/api/reports', '/api/admin'],
    neverCache,
    sameSiteOnly,
    sessions(pool, options.sessionSecret, options.secureCookies),
    loadUser(users),
  );
  // A long effect is bigger than any other request, so only this address allows it, after a login.
  app.use('/api/me/effects', requireUser, express.json({ limit: '500kb' }));
  app.use('/api', express.json({ limit: '20kb' }));
  app.use('/api/auth', authRoutes(users, options.limits));
  app.use(
    '/api/me/effects',
    authorRoutes(createAuthorRepository(pool, options.mediaBaseUrl), effects, options.limits.postsPerHour),
  );
  app.use('/api/me/saved', savedRoutes(createSavedRepository(pool, options.mediaBaseUrl)));
  app.use(
    '/api/media',
    mediaRoutes(createMediaRepository(pool, options.mediaBaseUrl), options.storage, options.limits.uploadsPerHour),
  );

  const questions = createQuestionRepository(pool, options.mediaBaseUrl);
  app.use('/api/questions', questionRoutes(questions, options.limits));
  app.use('/api/answers', answerRoutes(questions, options.limits));
  app.use('/api/reports', reportRoutes(createReportRepository(pool), options.limits.reportsPerHour));
  app.use('/api/admin', adminRoutes(createAdminRepository(pool, options.mediaBaseUrl), effects));

  app.use(() => {
    throw new HttpError(404, 'This address does not exist.');
  });
  app.use(handleErrors);

  return app;
}
