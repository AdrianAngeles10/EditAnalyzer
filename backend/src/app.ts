import express from 'express';
import type { Pool } from 'pg';
import { createEffectRepository } from './effects/repository.ts';
import { effectRoutes } from './effects/routes.ts';
import { handleErrors, HttpError } from './errors.ts';

export function createApp(pool: Pool, mediaBaseUrl: string) {
  const app = express();
  app.disable('x-powered-by');

  app.get('/api/health', async (_request, response) => {
    await pool.query('select 1');
    response.json({ status: 'ok' });
  });

  app.use('/api', effectRoutes(createEffectRepository(pool, mediaBaseUrl)));

  app.use(() => {
    throw new HttpError(404, 'This address does not exist.');
  });
  app.use(handleErrors);

  return app;
}
