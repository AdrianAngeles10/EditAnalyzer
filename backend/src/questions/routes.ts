import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { HttpError } from '../errors.ts';
import { limitPerUser } from '../rate-limit.ts';
import { text } from '../text.ts';
import type { Account } from '../users/repository.ts';
import { currentUser, requireUser } from '../users/session.ts';
import type { QuestionRepository } from './repository.ts';

const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  show: z.enum(['all', 'open']).default('all'),
});

const questionSchema = z.object({
  title: text(150, 'Ask your question in one sentence.'),
  body: text(2000),
  clipId: z.uuid('Choose the clip you are asking about.'),
  momentMs: z.int().min(0),
});

const answerSchema = z.object({ body: text(2000, 'Write your answer first.') });
const idSchema = z.string().regex(/^\d{1,18}$/);
const acceptSchema = z.object({ answerId: idSchema.nullable() });

export interface PostLimits {
  postsPerHour: number;
  answersPerHour: number;
  votesPerHour: number;
}

function idOf(request: Request) {
  const id = idSchema.safeParse(request.params.id);
  if (!id.success) throw new HttpError(404, 'This post does not exist.');
  return id.data;
}

const viewerId = (response: Response) => (response.locals.user as Account | undefined)?.id ?? null;

export function questionRoutes(questions: QuestionRepository, limits: PostLimits) {
  const router = Router();

  const sendQuestion = async (response: Response, id: string, status = 200) => {
    const question = await questions.find(id, viewerId(response));
    if (!question) throw new HttpError(404, 'This question does not exist.');
    response.status(status).json(question);
  };

  router.get('/', async (request, response) => {
    const { page, show } = listSchema.parse(request.query);
    response.json(await questions.list(page, show === 'open'));
  });

  router.get('/:id', (request, response) => sendQuestion(response, idOf(request)));

  // Everything below changes something, so it needs a login.
  router.use(requireUser);

  router.post('/', limitPerUser(limits.postsPerHour, 'You have asked a lot of questions.'), async (request, response) => {
    const id = await questions.ask(currentUser(response).id, questionSchema.parse(request.body));
    await sendQuestion(response, id, 201);
  });

  router.put('/:id', async (request, response) => {
    const id = idOf(request);
    await questions.update(currentUser(response).id, id, questionSchema.parse(request.body));
    await sendQuestion(response, id);
  });

  router.delete('/:id', async (request, response) => {
    await questions.remove(currentUser(response).id, idOf(request));
    response.sendStatus(204);
  });

  router.put('/:id/accepted-answer', async (request, response) => {
    const id = idOf(request);
    await questions.accept(currentUser(response).id, id, acceptSchema.parse(request.body).answerId);
    await sendQuestion(response, id);
  });

  router.post(
    '/:id/answers',
    limitPerUser(limits.answersPerHour, 'You have written a lot of answers.'),
    async (request, response) => {
      const id = idOf(request);
      await questions.answer(currentUser(response).id, id, answerSchema.parse(request.body).body);
      await sendQuestion(response, id, 201);
    },
  );

  return router;
}

export function answerRoutes(questions: QuestionRepository, limits: PostLimits) {
  const router = Router();
  router.use(requireUser);

  router.put('/:id', async (request, response) => {
    await questions.updateAnswer(currentUser(response).id, idOf(request), answerSchema.parse(request.body).body);
    response.sendStatus(204);
  });

  router.delete('/:id', async (request, response) => {
    await questions.removeAnswer(currentUser(response).id, idOf(request));
    response.sendStatus(204);
  });

  const limitVotes = limitPerUser(limits.votesPerHour, 'You have voted a lot.');

  router.put('/:id/vote', limitVotes, async (request, response) => {
    response.json(await questions.vote(currentUser(response).id, idOf(request), true));
  });

  router.delete('/:id/vote', limitVotes, async (request, response) => {
    response.json(await questions.vote(currentUser(response).id, idOf(request), false));
  });

  return router;
}
