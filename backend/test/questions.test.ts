import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { Answer, QuestionDetail } from '../../frontend/src/api/types.ts';
import { createPool } from '../src/db/pool.ts';
import { noLimits, testApp } from './app.ts';

type Agent = ReturnType<typeof request.agent>;

let pool: Pool;
let app: ReturnType<typeof testApp>;
let sam: Agent;
let kim: Agent;
let lee: Agent;

async function signUp(username: string, on = app) {
  const agent = request.agent(on);
  await agent
    .post('/api/auth/register')
    .send({ username, email: `${username}@example.com`, password: 'a long password' })
    .expect(201);
  return agent;
}

async function addClip(username: string) {
  const { rows } = await pool.query(
    `insert into media_assets (kind, owner_id, rights_confirmed_at, file_name, playback_key, preview_key, poster_key,
       duration_ms, fps_num, fps_den, width, height)
     select 'CLIP', id, now(), 'c.mp4', 'c.mp4', 'p.mp4', 'p.jpg', 3000, 30, 1, 10, 10 from users where username = $1
     returning id`,
    [username],
  );
  return rows[0].id as string;
}

const details = async (username = 'sam', change = {}) => ({
  title: 'How does the picture break up here?',
  body: 'It happens on the beat.',
  clipId: await addClip(username),
  momentMs: 1500,
  ...change,
});

const ask = async (agent = sam, username = 'sam') =>
  (await agent.post('/api/questions').send(await details(username)).expect(201)).body as QuestionDetail;

/** Adds an answer and returns it. */
async function answer(agent: Agent, questionId: string, body = 'Use a mosaic.') {
  const response = await agent.post(`/api/questions/${questionId}/answers`).send({ body }).expect(201);
  return (response.body as QuestionDetail).answers.findLast((item) => item.mine && item.body === body)!;
}

const read = async (id: string, agent: Agent | null = null) =>
  (await (agent ?? request(app)).get(`/api/questions/${id}`).expect(200)).body as QuestionDetail;

const accept = (agent: Agent, questionId: string, answerId: string | null) =>
  agent.put(`/api/questions/${questionId}/accepted-answer`).send({ answerId });

const fieldsOf = (body: { fields: { field: string }[] }) => body.fields.map(({ field }) => field);

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
  app = testApp(pool);
});

afterAll(() => pool.end());

beforeEach(async () => {
  await pool.query('truncate users, sessions, effects, media_assets restart identity cascade');
  sam = await signUp('sam');
  kim = await signUp('kim');
  lee = await signUp('lee');
});

describe('asking', () => {
  it('shows a question with its moment to everyone', async () => {
    const { id } = await ask();
    expect(await read(id)).toMatchObject({
      title: 'How does the picture break up here?',
      author: 'sam',
      mine: false,
      clipId: null,
      momentMs: 1500,
      clip: { playbackUrl: 'https://media.test/c.mp4', durationMs: 3000 },
      edited: false,
      answers: [],
    });
    expect((await read(id, sam)).mine).toBe(true);
  });

  it('lists questions newest first, and can leave out solved ones', async () => {
    const first = await ask();
    const second = await ask();
    const reply = await answer(kim, first.id);
    await accept(sam, first.id, reply.id).expect(200);

    const all = await request(app).get('/api/questions').expect(200);
    expect(all.body.items).toMatchObject([
      { id: second.id, answerCount: 0, solved: false },
      { id: first.id, answerCount: 1, solved: true },
    ]);
    const open = await request(app).get('/api/questions?show=open').expect(200);
    expect(open.body.items.map(({ id }: { id: string }) => id)).toEqual([second.id]);
    expect(open.body.totalItems).toBe(1);
  });

  it.each([
    ['title', { title: ' ' }],
    ['clipId', { clipId: '' }],
    ['momentMs', { momentMs: 3000 }],
    ['momentMs', { momentMs: -1 }],
  ])('names the field when %s is wrong', async (field, change) => {
    const { body } = await sam.post('/api/questions').send(await details('sam', change)).expect(400);
    expect(fieldsOf(body)).toEqual([field]);
  });

  it("refuses another person's clip", async () => {
    const { body } = await sam.post('/api/questions').send(await details('kim')).expect(400);
    expect(fieldsOf(body)).toEqual(['clipId']);
  });

  it('protects the clip while the question is there', async () => {
    const { id, clipId } = await ask();
    await sam.delete(`/api/media/${clipId}`).expect(409);
    await sam.delete(`/api/questions/${id}`).expect(204);
    await sam.delete(`/api/media/${clipId}`).expect(204);
  });
});

describe('permissions', () => {
  it('lets visitors read but not write', async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    const visitor = request(app);
    await visitor.post('/api/questions').send(await details()).expect(401);
    await visitor.put(`/api/questions/${id}`).send(await details()).expect(401);
    await visitor.delete(`/api/questions/${id}`).expect(401);
    await visitor.post(`/api/questions/${id}/answers`).send({ body: 'x' }).expect(401);
    await visitor.put(`/api/answers/${answerId}`).send({ body: 'x' }).expect(401);
    await visitor.delete(`/api/answers/${answerId}`).expect(401);
    await visitor.put(`/api/answers/${answerId}/vote`).expect(401);
  });

  it("does not let anyone change another person's question", async () => {
    const { id } = await ask();
    await kim.put(`/api/questions/${id}`).send(await details('kim')).expect(403);
    await kim.delete(`/api/questions/${id}`).expect(403);
    expect(await read(id)).toMatchObject({ author: 'sam', edited: false });
  });

  it("does not let anyone change another person's answer, not even the person who asked", async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    for (const other of [sam, lee]) {
      await other.put(`/api/answers/${answerId}`).send({ body: 'changed' }).expect(403);
      await other.delete(`/api/answers/${answerId}`).expect(403);
    }
    expect((await read(id)).answers).toMatchObject([{ body: 'Use a mosaic.', author: 'kim' }]);
  });

  it('lets authors edit and delete their own posts, and marks edits', async () => {
    const question = await ask();
    const reply = await answer(kim, question.id);
    const change = { title: 'New title', body: '', clipId: question.clipId, momentMs: 0 };
    const { body } = await sam.put(`/api/questions/${question.id}`).send(change).expect(200);
    expect(body).toMatchObject({ title: 'New title', body: '', momentMs: 0, edited: true });
    await kim.put(`/api/answers/${reply.id}`).send({ body: 'Better answer' }).expect(204);
    expect((await read(question.id)).answers[0]).toMatchObject({ body: 'Better answer', edited: true });
    await kim.delete(`/api/answers/${reply.id}`).expect(204);
    expect((await read(question.id)).answers).toEqual([]);
  });

  it('hides everything about a removed question', async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    await pool.query(`update questions set status = 'REMOVED'`);
    expect((await request(app).get('/api/questions')).body.items).toEqual([]);
    await sam.get(`/api/questions/${id}`).expect(404);
    await sam.delete(`/api/questions/${id}`).expect(404);
    await lee.post(`/api/questions/${id}/answers`).send({ body: 'x' }).expect(404);
    await lee.put(`/api/answers/${answerId}/vote`).expect(404);
    await kim.put(`/api/answers/${answerId}`).send({ body: 'x' }).expect(404);
  });

  it.each(['999', 'abc', '1e3', '99999999999999999999'])('answers 404 for question %s', async (id) => {
    await request(app).get(`/api/questions/${id}`).expect(404);
  });
});

describe('voting', () => {
  it('counts one vote per person', async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    await sam.put(`/api/answers/${answerId}/vote`).expect(200, { votes: 1, voted: true });
    await sam.put(`/api/answers/${answerId}/vote`).expect(200, { votes: 1, voted: true });
    await lee.put(`/api/answers/${answerId}/vote`).expect(200, { votes: 2, voted: true });
    await sam.delete(`/api/answers/${answerId}/vote`).expect(200, { votes: 1, voted: false });
    await sam.delete(`/api/answers/${answerId}/vote`).expect(200, { votes: 1, voted: false });
    expect((await read(id, lee)).answers[0]).toMatchObject({ votes: 1, voted: true });
    expect((await read(id)).answers[0]).toMatchObject({ votes: 1, voted: false });
  });

  it('counts one vote even when the same person sends many at once', async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    await Promise.all(Array.from({ length: 10 }, () => sam.put(`/api/answers/${answerId}/vote`).expect(200)));
    expect((await read(id)).answers[0]!.votes).toBe(1);
  });

  it('does not let people vote for themselves', async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    await kim.put(`/api/answers/${answerId}/vote`).expect(403);
    expect((await read(id)).answers[0]!.votes).toBe(0);
  });

  it('puts the best answer first, then the most votes, then the oldest', async () => {
    const { id } = await ask();
    const [first, popular, best] = [await answer(kim, id, 'first'), await answer(kim, id, 'popular'), await answer(kim, id, 'best')];
    await lee.put(`/api/answers/${popular.id}/vote`).expect(200);
    const order = async () => (await read(id)).answers.map((item: Answer) => item.id);
    expect(await order()).toEqual([popular.id, first.id, best.id]);
    await accept(sam, id, best.id).expect(200);
    expect(await order()).toEqual([best.id, popular.id, first.id]);
  });

  it('limits votes, answers and questions per person', async () => {
    const limited = testApp(pool, { limits: { ...noLimits, votesPerHour: 1, answersPerHour: 1, postsPerHour: 1 } });
    const ann = await signUp('ann', limited);
    const { id } = await ask(ann, 'ann');
    await ann.post('/api/questions').send(await details('ann')).expect(429);
    await answer(ann, id);
    await ann.post(`/api/questions/${id}/answers`).send({ body: 'x' }).expect(429);
    const other = await answer(kim, id);
    await ann.put(`/api/answers/${other.id}/vote`).expect(200);
    await ann.delete(`/api/answers/${other.id}/vote`).expect(429);
  });
});

describe('the best answer', () => {
  it('is chosen only by the person who asked, and can be changed or taken back', async () => {
    const { id } = await ask();
    const [one, two] = [await answer(kim, id, 'one'), await answer(lee, id, 'two')];
    await accept(kim, id, one.id).expect(403);
    const accepted = async () => (await read(id)).answers.filter((item) => item.accepted).map((item) => item.body);
    await accept(sam, id, one.id).expect(200);
    await accept(sam, id, two.id).expect(200);
    expect(await accepted()).toEqual(['two']);
    await accept(sam, id, null).expect(200);
    expect(await accepted()).toEqual([]);
  });

  it('must belong to the question', async () => {
    const [question, other] = [await ask(), await ask()];
    const elsewhere = await answer(kim, other.id);
    await accept(sam, question.id, elsewhere.id).expect(404);
  });

  it('opens the question again when it is deleted', async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    await accept(sam, id, answerId).expect(200);
    await kim.delete(`/api/answers/${answerId}`).expect(204);
    expect((await request(app).get('/api/questions?show=open')).body.items).toHaveLength(1);
  });
});

describe('turning the best answer into an effect page', () => {
  const effect = (sourceAnswerId: string) => ({
    title: 'Mosaic',
    summary: 'The picture breaks up.',
    type: 'TRANSITION',
    otherNames: [],
    clipId: null,
    breakdowns: [],
    sourceAnswerId,
  });

  it('is only offered to its author, once, and links back when it is published', async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    expect((await read(id, kim)).answers[0]!.canPromote).toBe(false);
    await kim.post('/api/me/effects').send(effect(answerId)).expect(403);

    await accept(sam, id, answerId).expect(200);
    expect((await read(id, kim)).answers[0]!.canPromote).toBe(true);
    expect((await read(id, sam)).answers[0]!.canPromote).toBe(false);
    await sam.post('/api/me/effects').send(effect(answerId)).expect(403);

    const sent = await Promise.all([1, 2].map(() => kim.post('/api/me/effects').send(effect(answerId))));
    expect(sent.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await read(id, kim)).answers[0]).toMatchObject({ canPromote: false, effectSlug: null });

    await pool.query(`update effects set status = 'PUBLISHED', published_at = now(), clip_id = $1`, [await addClip('kim')]);
    expect((await read(id)).answers[0]!.effectSlug).toBe('mosaic');
  });

  it('keeps the effect when the answer or question is deleted', async () => {
    const { id } = await ask();
    const { id: answerId } = await answer(kim, id);
    await accept(sam, id, answerId).expect(200);
    await kim.post('/api/me/effects').send(effect(answerId)).expect(201);
    await sam.delete(`/api/questions/${id}`).expect(204);
    expect((await kim.get('/api/me/effects').expect(200)).body.items).toHaveLength(1);
  });
});
