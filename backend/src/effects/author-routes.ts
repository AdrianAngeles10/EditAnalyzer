import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors.ts';
import { limitPerUser } from '../rate-limit.ts';
import { currentUser, requireAdmin, requireUser } from '../users/session.ts';
import type { Author, AuthorRepository } from './author-repository.ts';
import { draftSchema, missingForReview, sourceSchema } from './draft.ts';
import { slugSchema } from './filters.ts';
import type { EffectRepository } from './repository.ts';

const notFound = () => new HttpError(404, 'This effect does not exist.');

function idOf(request: Request) {
  const id = String(request.params.id);
  if (!/^\d{1,18}$/.test(id)) throw notFound();
  return id;
}

const authorOf = (response: Response): Author => {
  const { id, role } = currentUser(response);
  return { id, isAdmin: role === 'ADMIN' };
};

export function authorRoutes(own: AuthorRepository, effects: EffectRepository, postsPerHour: number) {
  const router = Router();
  router.use(requireUser);

  const limitPosts = limitPerUser(postsPerHour, 'You have added a lot of effects.');

  const find = async (response: Response, id: string) => {
    const effect = await own.find(currentUser(response).id, id);
    if (!effect) throw notFound();
    return effect;
  };

  router.get('/', async (_request, response) => {
    response.json({ items: await own.list(currentUser(response).id) });
  });

  router.post('/', limitPosts, async (request, response) => {
    const { sourceAnswerId } = sourceSchema.parse(request.body);
    const id = await own.create(authorOf(response), draftSchema.parse(request.body), sourceAnswerId);
    response.status(201).json(await find(response, id));
  });

  router.post('/adopt', requireAdmin, async (request, response) => {
    const { slug } = z.object({ slug: slugSchema }).parse(request.body);
    response.json(await find(response, await own.adopt(currentUser(response).id, slug)));
  });

  router.get('/:id', async (request, response) => {
    response.json(await find(response, idOf(request)));
  });

  router.get('/:id/preview', async (request, response) => {
    const effect = await effects.preview(currentUser(response).id, idOf(request));
    if (!effect) throw notFound();
    response.json(effect);
  });

  router.put('/:id', async (request, response) => {
    const id = idOf(request);
    const draft = draftSchema.parse(request.body);
    await own.update(authorOf(response), id, draft, missingForReview(draft).length === 0);
    response.json(await find(response, id));
  });

  router.post('/:id/submit', async (request, response) => {
    const id = idOf(request);
    const missing = missingForReview(await find(response, id));
    if (missing.length) throw new HttpError(400, 'Some parts are still missing.', missing);
    await own.submit(authorOf(response), id);
    response.json(await find(response, id));
  });

  router.delete('/:id', async (request, response) => {
    await own.remove(authorOf(response), idOf(request));
    response.sendStatus(204);
  });

  return router;
}
