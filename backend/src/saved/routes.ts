import { Router, type Request } from 'express';
import { z } from 'zod';
import type { SavedState } from '../../../frontend/src/api/types.ts';
import { filtersSchema, slugSchema } from '../effects/filters.ts';
import { HttpError } from '../errors.ts';
import { currentUser, requireUser } from '../users/session.ts';
import type { SavedRepository } from './repository.ts';

const pageSchema = filtersSchema.pick({ page: true });
const changeSchema = z.object({ tried: z.boolean() });

const notFound = () => new HttpError(404, 'This effect does not exist.');

function slugOf(request: Request) {
  const slug = slugSchema.safeParse(request.params.slug);
  if (!slug.success) throw notFound();
  return slug.data;
}

export function savedRoutes(saved: SavedRepository) {
  const router = Router();
  router.use(requireUser);

  const state = async (userId: string, slug: string): Promise<SavedState> => {
    const found = await saved.state(userId, slug);
    if (!found) throw notFound();
    return found;
  };

  router.get('/', async (request, response) => {
    const { page } = pageSchema.parse(request.query);
    response.json(await saved.list(currentUser(response).id, page));
  });

  router.get('/:slug', async (request, response) => {
    response.json(await state(currentUser(response).id, slugOf(request)));
  });

  router.put('/:slug', async (request, response) => {
    const { id } = currentUser(response);
    const slug = slugOf(request);
    await saved.save(id, slug);
    response.json(await state(id, slug));
  });

  router.patch('/:slug', async (request, response) => {
    const { id } = currentUser(response);
    const slug = slugOf(request);
    const { tried } = changeSchema.parse(request.body);
    if (!(await state(id, slug)).saved) throw new HttpError(409, 'Save the effect first.');
    await saved.setTried(id, slug, tried);
    response.json(await state(id, slug));
  });

  router.delete('/:slug', async (request, response) => {
    const { id } = currentUser(response);
    const slug = slugOf(request);
    await saved.remove(id, slug);
    response.json(await state(id, slug));
  });

  return router;
}
