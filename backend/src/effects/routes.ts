import { Router } from 'express';
import { HttpError } from '../errors.ts';
import { filtersSchema, slugSchema } from './filters.ts';
import type { EffectRepository } from './repository.ts';

export function effectRoutes(effects: EffectRepository) {
  const router = Router();

  router.get('/effects', async (request, response) => {
    response.json(await effects.list(filtersSchema.parse(request.query)));
  });

  router.get('/effects/:slug', async (request, response) => {
    const slug = slugSchema.safeParse(request.params.slug);
    const effect = slug.success ? await effects.find(slug.data) : null;
    if (!effect) throw new HttpError(404, 'This effect does not exist.');
    response.json(effect);
  });

  router.get('/software', async (_request, response) => {
    response.json(await effects.listSoftware());
  });

  return router;
}
