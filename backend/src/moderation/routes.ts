import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { EffectRepository } from '../effects/repository.ts';
import { HttpError } from '../errors.ts';
import { text } from '../text.ts';
import type { Account } from '../users/repository.ts';
import { currentUser, requireAdmin } from '../users/session.ts';
import type { AdminRepository } from './admin.ts';
import type { ReportRepository } from './reports.ts';

const postType = z.enum(['EFFECT', 'QUESTION', 'ANSWER']);

const reportSchema = z.object({
  type: postType,
  post: z.string().min(1).max(120),
  reason: z.enum(['STOLEN', 'HARMFUL', 'SPAM', 'OTHER'], 'Choose a reason.'),
  details: text(1000),
  contactEmail: z.union([z.literal(''), z.email('Enter an email address, or leave this empty.').max(254)]),
});

export function reportRoutes(reports: ReportRepository, reportsPerHour: number) {
  const router = Router();

  // Open to visitors, so this counts per address.
  const limitReports = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: reportsPerHour,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => {
      throw new HttpError(429, 'You have sent a lot of reports. Wait up to an hour and try again.');
    },
  });

  router.post('/', limitReports, async (request, response) => {
    const reporter = response.locals.user as Account | undefined;
    await reports.add(reporter?.id ?? null, reportSchema.parse(request.body));
    response.sendStatus(204);
  });

  return router;
}

const idSchema = z.string().regex(/^\d{1,18}$/);
const removeSchema = z.object({ reason: text(1000, 'Say why, for your own records.'), deleteFiles: z.boolean() });

function idOf(request: Request) {
  const id = idSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(404, 'This post does not exist.');
  return id.data;
}

function postOf(request: Request) {
  const type = postType.safeParse(String(request.params.type).toUpperCase());
  if (!type.success) throw new HttpError(404, 'This post does not exist.');
  return { type: type.data, id: idOf(request) };
}

export function adminRoutes(admin: AdminRepository, effects: EffectRepository) {
  const router = Router();
  router.use(requireAdmin);

  router.get('/reports', async (_request, response) => {
    response.json({ items: await admin.reported() });
  });

  router.get('/removed', async (_request, response) => {
    response.json({ items: await admin.removed() });
  });

  router.post('/content/:type/:id/remove', async (request, response) => {
    const { type, id } = postOf(request);
    const { reason, deleteFiles } = removeSchema.parse(request.body);
    await admin.remove(currentUser(response).id, type, id, reason, deleteFiles);
    response.sendStatus(204);
  });

  router.post('/content/:type/:id/dismiss', async (request, response) => {
    const { type, id } = postOf(request);
    await admin.dismiss(currentUser(response).id, type, id);
    response.sendStatus(204);
  });

  router.post('/content/:type/:id/restore', async (request, response) => {
    const { type, id } = postOf(request);
    await admin.restore(currentUser(response).id, type, id);
    response.sendStatus(204);
  });

  router.get('/effects', async (_request, response) => {
    response.json({ items: await admin.pending() });
  });

  router.get('/effects/:id', async (request, response) => {
    const id = idOf(request);
    // Read first: if the author saves between the two, publishing this version is refused.
    const version = await admin.pendingVersion(id);
    const effect = version && (await effects.waiting(id));
    if (!effect) throw new HttpError(404, 'This effect is not waiting for review.');
    response.json({ effect, version });
  });

  router.post('/effects/:id/publish', async (request, response) => {
    const { version } = z.object({ version: z.iso.datetime() }).parse(request.body);
    await admin.publish(currentUser(response).id, idOf(request), version);
    response.sendStatus(204);
  });

  router.post('/effects/:id/send-back', async (request, response) => {
    const { note } = z.object({ note: text(1000, 'Tell the author what to change.') }).parse(request.body);
    await admin.sendBack(currentUser(response).id, idOf(request), note);
    response.sendStatus(204);
  });

  router.post('/users/:username/block', async (request, response) => {
    await admin.block(currentUser(response).id, String(request.params.username));
    response.sendStatus(204);
  });

  return router;
}
