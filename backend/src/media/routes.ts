import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { StartedUpload } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';
import { currentUser, requireUser } from '../users/session.ts';
import type { MediaRepository } from './repository.ts';
import { MAX_CLIP_BYTES } from './rules.ts';
import { uploadKey, type Storage } from './storage.ts';

const startSchema = z.object({
  // Only shown back to the owner. The name never decides how the file is treated.
  fileName: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .refine((name) => !name.includes('\0')),
  sizeBytes: z.int().min(1, 'This file is empty.').max(MAX_CLIP_BYTES, 'The clip must be 50 MB or smaller.'),
  rightsConfirmed: z.literal(true, 'Confirm that you may share this clip.'),
});

export type UploadStorage = Pick<Storage, 'uploadLink' | 'uploadSize'>;

const notFound = () => new HttpError(404, 'This clip does not exist.');

function idOf(request: Request) {
  const id = z.uuid().safeParse(request.params.id);
  if (!id.success) throw notFound();
  return id.data;
}

export function mediaRoutes(media: MediaRepository, storage: UploadStorage, uploadsPerHour: number) {
  const router = Router();
  router.use(requireUser);

  const limitUploads = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: uploadsPerHour,
    keyGenerator: (_request, response) => currentUser(response).id,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => {
      throw new HttpError(429, 'You have uploaded a lot of clips. Wait up to an hour and try again.');
    },
  });

  const find = async (ownerId: string, id: string) => {
    const clip = await media.find(ownerId, id);
    if (!clip) throw notFound();
    const { sizeBytes, ...visible } = clip;
    return { sizeBytes, clip: visible };
  };

  router.get('/', async (_request, response) => {
    response.json({ items: await media.list(currentUser(response).id) });
  });

  router.post('/', limitUploads, async (request, response) => {
    const { fileName, sizeBytes } = startSchema.parse(request.body);
    const clip = await media.start(currentUser(response).id, fileName, sizeBytes);
    const uploadUrl = await storage.uploadLink(uploadKey(clip.id), sizeBytes);
    response.status(201).json({ clip, uploadUrl } satisfies StartedUpload);
  });

  router.get('/:id', async (request, response) => {
    response.json((await find(currentUser(response).id, idOf(request))).clip);
  });

  router.post('/:id/complete', async (request, response) => {
    const { id: ownerId } = currentUser(response);
    const id = idOf(request);
    const { clip, sizeBytes } = await find(ownerId, id);
    // Asking twice is fine, for example after a lost connection.
    if (clip.status === 'AWAITING_UPLOAD') {
      if ((await storage.uploadSize(uploadKey(id))) !== sizeBytes) {
        throw new HttpError(409, 'The file did not arrive completely. Upload it again.');
      }
      await media.queue(ownerId, id, 'AWAITING_UPLOAD');
    }
    response.json((await find(ownerId, id)).clip);
  });

  router.post('/:id/retry', async (request, response) => {
    const { id: ownerId } = currentUser(response);
    const id = idOf(request);
    await find(ownerId, id);
    if (!(await media.queue(ownerId, id, 'FAILED'))) {
      throw new HttpError(409, 'Trying again will not help with this clip.');
    }
    response.json((await find(ownerId, id)).clip);
  });

  router.delete('/:id', async (request, response) => {
    const { id: ownerId } = currentUser(response);
    const id = idOf(request);
    await find(ownerId, id);
    if (!(await media.remove(ownerId, id))) throw new HttpError(409, 'An effect page uses this clip.');
    response.sendStatus(204);
  });

  return router;
}
