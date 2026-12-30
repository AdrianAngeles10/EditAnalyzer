import { Router, type Request } from 'express';
import { z } from 'zod';
import type { StartedUpload } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';
import { limitPerUser } from '../rate-limit.ts';
import { currentUser, requireUser } from '../users/session.ts';
import type { MediaRepository } from './repository.ts';
import { MAX_CLIP_BYTES, MAX_IMAGE_BYTES } from './rules.ts';
import { uploadKey, type Storage } from './storage.ts';

const sizeSchemas = {
  CLIP: z.int().min(1, 'This file is empty.').max(MAX_CLIP_BYTES, 'The clip must be 50 MB or smaller.'),
  CURVE_IMAGE: z.int().min(1, 'This file is empty.').max(MAX_IMAGE_BYTES, 'The picture must be 5 MB or smaller.'),
};

const startSchema = z
  .object({
    kind: z.enum(['CLIP', 'CURVE_IMAGE']).default('CLIP'),
    // Only shown back to the owner. The name never decides how the file is treated.
    fileName: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((name) => !name.includes('\0')),
    sizeBytes: z.number(),
    rightsConfirmed: z.literal(true, 'Confirm that you may share this file.'),
  })
  .superRefine(({ kind, sizeBytes }, context) => {
    const size = sizeSchemas[kind].safeParse(sizeBytes);
    if (!size.success) {
      context.addIssue({ code: 'custom', path: ['sizeBytes'], message: size.error.issues[0]!.message });
    }
  });

export type UploadStorage = Pick<Storage, 'uploadLink' | 'uploadSize'>;

const notFound = () => new HttpError(404, 'This upload does not exist.');

function idOf(request: Request) {
  const id = z.uuid().safeParse(request.params.id);
  if (!id.success) throw notFound();
  return id.data;
}

export function mediaRoutes(media: MediaRepository, storage: UploadStorage, uploadsPerHour: number) {
  const router = Router();
  router.use(requireUser);

  const limitUploads = limitPerUser(uploadsPerHour, 'You have uploaded a lot of files.');

  const find = async (ownerId: string, id: string) => {
    const found = await media.find(ownerId, id);
    if (!found) throw notFound();
    return found;
  };

  router.get('/', async (_request, response) => {
    response.json({ items: await media.listClips(currentUser(response).id) });
  });

  router.post('/', limitUploads, async (request, response) => {
    const { kind, fileName, sizeBytes } = startSchema.parse(request.body);
    const upload = await media.start(currentUser(response).id, kind, fileName, sizeBytes);
    const uploadUrl = await storage.uploadLink(uploadKey(upload.id), sizeBytes);
    response.status(201).json({ upload, uploadUrl } satisfies StartedUpload);
  });

  router.get('/:id', async (request, response) => {
    response.json((await find(currentUser(response).id, idOf(request))).upload);
  });

  router.post('/:id/complete', async (request, response) => {
    const { id: ownerId } = currentUser(response);
    const id = idOf(request);
    const { upload, sizeBytes } = await find(ownerId, id);
    // Asking twice is fine, for example after a lost connection.
    if (upload.status === 'AWAITING_UPLOAD') {
      if ((await storage.uploadSize(uploadKey(id))) !== sizeBytes) {
        throw new HttpError(409, 'The file did not arrive completely. Upload it again.');
      }
      await media.queue(ownerId, id, 'AWAITING_UPLOAD');
    }
    response.json((await find(ownerId, id)).upload);
  });

  router.post('/:id/retry', async (request, response) => {
    const { id: ownerId } = currentUser(response);
    const id = idOf(request);
    await find(ownerId, id);
    if (!(await media.queue(ownerId, id, 'FAILED'))) {
      throw new HttpError(409, 'Trying again will not help with this file.');
    }
    response.json((await find(ownerId, id)).upload);
  });

  router.get('/:id/findings', async (request, response) => {
    const { id: ownerId } = currentUser(response);
    const id = idOf(request);
    await find(ownerId, id);
    response.json({ items: await media.findings(ownerId, id) });
  });

  router.post('/:id/analyze', async (request, response) => {
    const { id: ownerId } = currentUser(response);
    const id = idOf(request);
    await find(ownerId, id);
    if (!(await media.analyze(ownerId, id))) throw new HttpError(409, 'This clip was already looked at.');
    response.json((await find(ownerId, id)).upload);
  });

  router.delete('/:id', async (request, response) => {
    const { id: ownerId } = currentUser(response);
    const id = idOf(request);
    await find(ownerId, id);
    if (!(await media.remove(ownerId, id))) throw new HttpError(409, 'One of your effects or questions uses this clip. Change or delete that first.');
    response.sendStatus(204);
  });

  return router;
}
