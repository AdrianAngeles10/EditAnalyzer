import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { PostType, RemovedPost, ReportedPost } from '../../frontend/src/api/types.ts';
import { createPool } from '../src/db/pool.ts';
import { noLimits, testApp } from './app.ts';

type Agent = ReturnType<typeof request.agent>;

let pool: Pool;
let app: ReturnType<typeof testApp>;
let admin: Agent;
let sam: Agent;
let kim: Agent;

async function signUp(username: string) {
  const agent = request.agent(app);
  await agent
    .post('/api/auth/register')
    .send({ username, email: `${username}@example.com`, password: 'a long password' })
    .expect(201);
  return agent;
}

async function addUpload(username: string, kind = 'CLIP') {
  const { rows } = await pool.query(
    kind === 'CLIP'
      ? `insert into media_assets (kind, owner_id, rights_confirmed_at, file_name, playback_key, preview_key, poster_key,
           duration_ms, fps_num, fps_den, width, height)
         select 'CLIP', id, now(), 'c.mp4', 'c.mp4', 'p.mp4', 'p.jpg', 3000, 30, 1, 10, 10 from users where username = $1
         returning id`
      : `insert into media_assets (kind, owner_id, rights_confirmed_at, file_name, image_key, width, height)
         select 'CURVE_IMAGE', id, now(), 'i.png', 'i.png', 10, 10 from users where username = $1 returning id`,
    [username],
  );
  return rows[0].id as string;
}

const effectContent = (clipId: string | null, curveImageId: string | null = null) => ({
  title: 'Whip pan',
  summary: 'It slides.',
  type: 'TRANSITION',
  otherNames: [],
  clipId,
  breakdowns: [
    {
      software: 'capcut',
      difficulty: 'BEGINNER',
      curveImageId,
      steps: [{ title: 'Blur', body: 'Add blur.', startMs: 0, endMs: 1000, settings: [] }],
    },
  ],
});

/** Sam's effect, sent for review. */
async function submitEffect(clipId: string | null = null, curveImageId: string | null = null) {
  const content = effectContent(clipId ?? (await addUpload('sam')), curveImageId);
  const { body } = await sam.post('/api/me/effects').send(content).expect(201);
  await sam.post(`/api/me/effects/${body.id}/submit`).expect(200);
  return { id: body.id as string, slug: body.slug as string, content };
}

async function approve(id: string) {
  const { body } = await admin.get(`/api/admin/effects/${id}`).expect(200);
  await admin.post(`/api/admin/effects/${id}/publish`).send({ version: body.version }).expect(204);
}

async function publishEffect(clipId: string | null = null, curveImageId: string | null = null) {
  const effect = await submitEffect(clipId, curveImageId);
  await approve(effect.id);
  return effect;
}

async function ask(clipId: string | null = null) {
  const question = { title: 'How?', body: '', clipId: clipId ?? (await addUpload('sam')), momentMs: 0 };
  return (await sam.post('/api/questions').send(question).expect(201)).body.id as string;
}

async function answer(questionId: string) {
  const { body } = await kim.post(`/api/questions/${questionId}/answers`).send({ body: 'Like this.' }).expect(201);
  return body.answers[0].id as string;
}

const report = (agent: Agent | ReturnType<typeof request>, type: PostType, post: string, change = {}) =>
  agent.post('/api/reports').send({ type, post, reason: 'STOLEN', details: 'My clip', contactEmail: '', ...change });

const reported = async () => (await admin.get('/api/admin/reports').expect(200)).body.items as ReportedPost[];
const removed = async () => (await admin.get('/api/admin/removed').expect(200)).body.items as RemovedPost[];
const remove = (type: PostType, id: string, deleteFiles = false) =>
  admin.post(`/api/admin/content/${type.toLowerCase()}/${id}/remove`).send({ reason: 'Not theirs', deleteFiles });
const restore = (type: PostType, id: string) => admin.post(`/api/admin/content/${type.toLowerCase()}/${id}/restore`);
const filesToDelete = async () =>
  (await pool.query(`select media_id from jobs where type = 'DELETE_FILES'`)).rows.map((row) => row.media_id).sort();
const actions = async () => (await pool.query('select action from moderation_actions order by id')).rows.map((row) => row.action);

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
  app = testApp(pool);
});

afterAll(() => pool.end());

beforeEach(async () => {
  await pool.query('truncate users, sessions, effects, media_assets restart identity cascade');
  admin = await signUp('boss');
  sam = await signUp('sam');
  kim = await signUp('kim');
  await pool.query(`update users set role = 'ADMIN' where username = 'boss'`);
});

describe('who may do what', () => {
  const paths = [
    ['get', '/api/admin/reports'],
    ['get', '/api/admin/removed'],
    ['get', '/api/admin/effects'],
    ['get', '/api/admin/effects/1'],
    ['post', '/api/admin/effects/1/publish'],
    ['post', '/api/admin/effects/1/send-back'],
    ['post', '/api/admin/content/effect/1/remove'],
    ['post', '/api/admin/content/effect/1/dismiss'],
    ['post', '/api/admin/content/effect/1/restore'],
    ['post', '/api/admin/users/kim/block'],
  ] as const;

  it.each(paths)('keeps everyone but admins from %s %s', async (method, path) => {
    await request(app)[method](path).expect(401);
    await sam[method](path).expect(403);
  });

  it('takes the rights away at once when someone stops being an admin', async () => {
    await pool.query(`update users set role = 'USER' where username = 'boss'`);
    await admin.get('/api/admin/reports').expect(403);
  });
});

describe('reporting', () => {
  it('works without an account and gathers reports by post', async () => {
    const { id, slug } = await publishEffect();
    const questionId = await ask();
    const answerId = await answer(questionId);
    await report(request(app), 'EFFECT', slug, { contactEmail: 'owner@example.com' }).expect(204);
    await report(kim, 'EFFECT', slug, { reason: 'SPAM', details: '' }).expect(204);
    await report(sam, 'ANSWER', answerId).expect(204);

    expect(await reported()).toMatchObject([
      {
        type: 'EFFECT',
        id,
        text: 'Whip pan',
        path: `/effects/${slug}`,
        author: 'sam',
        canBlockAuthor: true,
        reports: [
          { reason: 'STOLEN', details: 'My clip', reporter: null, contactEmail: 'owner@example.com' },
          { reason: 'SPAM', reporter: 'kim', contactEmail: null },
        ],
      },
      { type: 'ANSWER', id: answerId, text: 'Like this.', path: `/questions/${questionId}`, author: 'kim' },
    ]);
  });

  it('counts one open report per person and post', async () => {
    const { slug } = await publishEffect();
    await report(kim, 'EFFECT', slug).expect(204);
    await report(kim, 'EFFECT', slug).expect(204);
    expect((await reported())[0]!.reports).toHaveLength(1);
  });

  it('only accepts posts that everyone can see', async () => {
    const waiting = await submitEffect();
    await report(kim, 'EFFECT', waiting.slug).expect(404);
    await report(kim, 'QUESTION', '999').expect(404);
    await report(kim, 'ANSWER', "1' or '1'='1").expect(404);
  });

  it.each([
    ['reason', { reason: 'BORED' }],
    ['contactEmail', { contactEmail: 'not an email' }],
  ])('names the field when %s is wrong', async (field, change) => {
    const { slug } = await publishEffect();
    const { body } = await report(kim, 'EFFECT', slug, change).expect(400);
    expect(body.fields[0].field).toBe(field);
  });

  it('limits reports', async () => {
    const { slug } = await publishEffect();
    const limited = testApp(pool, { limits: { ...noLimits, reportsPerHour: 1 } });
    await report(request(limited), 'EFFECT', slug).expect(204);
    await report(request(limited), 'EFFECT', slug).expect(429);
  });

  it('can be dismissed, and then opened again by a new report', async () => {
    const { id, slug } = await publishEffect();
    await report(kim, 'EFFECT', slug);
    await admin.post(`/api/admin/content/effect/${id}/dismiss`).expect(204);
    expect(await reported()).toEqual([]);
    await request(app).get(`/api/effects/${slug}`).expect(200);
    await report(kim, 'EFFECT', slug).expect(204);
    expect(await reported()).toHaveLength(1);
  });
});

describe('removing and restoring', () => {
  it('hides an effect at once, closes its reports and can bring it back', async () => {
    const { id, slug } = await publishEffect();
    await report(kim, 'EFFECT', slug);
    await remove('EFFECT', id).expect(204);
    await request(app).get(`/api/effects/${slug}`).expect(404);
    expect((await request(app).get('/api/effects?q=slides')).body.items).toEqual([]);
    expect(await reported()).toEqual([]);
    expect(await removed()).toMatchObject([{ type: 'EFFECT', id, admin: 'boss', reason: 'Not theirs', canRestore: true }]);
    expect(await filesToDelete()).toEqual([]);

    await restore('EFFECT', id).expect(204);
    await request(app).get(`/api/effects/${slug}`).expect(200);
    expect(await removed()).toEqual([]);
    expect(await actions()).toEqual(['PUBLISH', 'REMOVE', 'RESTORE']);
  });

  it('works for questions and answers', async () => {
    const questionId = await ask();
    const answerId = await answer(questionId);
    await remove('ANSWER', answerId).expect(204);
    expect((await request(app).get(`/api/questions/${questionId}`)).body.answers).toEqual([]);
    await restore('ANSWER', answerId).expect(204);
    await remove('QUESTION', questionId).expect(204);
    await request(app).get(`/api/questions/${questionId}`).expect(404);
    await restore('QUESTION', questionId).expect(204);
    expect((await request(app).get(`/api/questions/${questionId}`)).body.answers).toHaveLength(1);
  });

  it('opens a question again when its best answer is removed', async () => {
    const questionId = await ask();
    const answerId = await answer(questionId);
    await sam.put(`/api/questions/${questionId}/accepted-answer`).send({ answerId }).expect(200);
    await remove('ANSWER', answerId).expect(204);
    expect((await request(app).get('/api/questions?show=open')).body.items).toHaveLength(1);
  });

  it('needs a reason, and cannot remove a post twice', async () => {
    const { id } = await publishEffect();
    await admin.post(`/api/admin/content/effect/${id}/remove`).send({ reason: ' ', deleteFiles: false }).expect(400);
    await remove('EFFECT', id).expect(204);
    await remove('EFFECT', id).expect(404);
  });

  it('does not make an effect public that never was', async () => {
    const { id, slug } = await submitEffect();
    await remove('EFFECT', id).expect(204);
    await restore('EFFECT', id).expect(204);
    await request(app).get(`/api/effects/${slug}`).expect(404);
    expect((await admin.get('/api/admin/effects')).body.items).toHaveLength(1);
  });

  it('can delete a stolen clip for good, everywhere it is used', async () => {
    const [clipId, pictureId] = [await addUpload('sam'), await addUpload('sam', 'CURVE_IMAGE')];
    const effect = await publishEffect(clipId, pictureId);
    const second = await submitEffect(clipId);
    const questionId = await ask(clipId);
    const draft = await sam.post('/api/me/effects').send(effectContent(clipId)).expect(201);
    const unrelated = await publishEffect();

    await remove('EFFECT', effect.id, true).expect(204);
    expect(await filesToDelete()).toEqual([clipId, pictureId].sort());
    await request(app).get(`/api/questions/${questionId}`).expect(404);
    expect((await admin.get('/api/admin/effects')).body.items).toEqual([]);
    expect((await sam.get(`/api/me/effects/${draft.body.id}`)).body).toMatchObject({ status: 'DRAFT', clipId: null });
    await request(app).get(`/api/effects/${unrelated.slug}`).expect(200);

    expect((await removed()).every(({ canRestore }) => !canRestore)).toBe(true);
    await restore('EFFECT', effect.id).expect(409);
    await restore('EFFECT', second.id).expect(409);
    await restore('QUESTION', questionId).expect(409);
    expect((await sam.get('/api/media')).body.items.map(({ id }: { id: string }) => id)).not.toContain(clipId);
  });
});

describe('approving effects', () => {
  it('shows a waiting effect in full and publishes it', async () => {
    const { id, slug } = await submitEffect();
    expect((await admin.get('/api/admin/effects')).body.items).toMatchObject([{ id, author: 'sam', wasPublic: false }]);
    const { body } = await admin.get(`/api/admin/effects/${id}`).expect(200);
    expect(body.effect.breakdowns[0].steps[0].body).toBe('Add blur.');
    await approve(id);
    await request(app).get(`/api/effects/${slug}`).expect(200);
    await admin.get(`/api/admin/effects/${id}`).expect(404);
  });

  it('does not publish a change that the admin has not seen', async () => {
    const { id, slug, content } = await submitEffect();
    const { body } = await admin.get(`/api/admin/effects/${id}`).expect(200);
    await sam.put(`/api/me/effects/${id}`).send({ ...content, summary: 'Something bad' }).expect(200);
    await admin.post(`/api/admin/effects/${id}/publish`).send({ version: body.version }).expect(409);
    await request(app).get(`/api/effects/${slug}`).expect(404);
  });

  it('sends an effect back with a note, which goes away when it is sent again', async () => {
    const { id } = await submitEffect();
    await admin.post(`/api/admin/effects/${id}/send-back`).send({ note: '' }).expect(400);
    await admin.post(`/api/admin/effects/${id}/send-back`).send({ note: 'Name the font.' }).expect(204);
    const own = async () => (await sam.get(`/api/me/effects/${id}`).expect(200)).body;
    expect(await own()).toMatchObject({ status: 'DRAFT', reviewNote: 'Name the font.' });
    await sam.post(`/api/me/effects/${id}/submit`).expect(200);
    expect(await own()).toMatchObject({ status: 'IN_REVIEW', reviewNote: null });
  });
});

describe('blocking an account', () => {
  it('locks the person out at once', async () => {
    await admin.post('/api/admin/users/sam/block').expect(204);
    await sam.get('/api/me/effects').expect(401);
    await sam.post('/api/auth/login').send({ email: 'sam@example.com', password: 'a long password' }).expect(403);
    await kim.get('/api/me/effects').expect(200);
  });

  it('does not work on admins', async () => {
    await admin.post('/api/admin/users/boss/block').expect(409);
    await admin.get('/api/admin/reports').expect(200);
  });
});
