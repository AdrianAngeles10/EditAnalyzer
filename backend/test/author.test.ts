import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { EffectDraft, OwnEffect } from '../../frontend/src/api/types.ts';
import { createPool } from '../src/db/pool.ts';
import { toSlug } from '../src/effects/draft.ts';
import { noLimits, testApp } from './app.ts';

type Agent = ReturnType<typeof request.agent>;

let pool: Pool;
let app: ReturnType<typeof testApp>;
let sam: Agent;
let kim: Agent;

async function signUp(username: string, on = app) {
  const agent = request.agent(on);
  await agent
    .post('/api/auth/register')
    .send({ username, email: `${username}@example.com`, password: 'a long password' })
    .expect(201);
  return agent;
}

/** Adds an upload that has been processed already. */
async function addUpload(username: string, kind: 'CLIP' | 'CURVE_IMAGE' = 'CLIP') {
  const { rows } = await pool.query(
    kind === 'CLIP'
      ? `insert into media_assets (kind, owner_id, rights_confirmed_at, file_name, playback_key, preview_key, poster_key,
           duration_ms, fps_num, fps_den, width, height)
         select 'CLIP', id, now(), 'c.mp4', 'c.mp4', 'p.mp4', 'p.jpg', 3000, 30, 1, 10, 10 from users where username = $1
         returning id`
      : `insert into media_assets (kind, owner_id, rights_confirmed_at, file_name, image_key, width, height)
         select 'CURVE_IMAGE', id, now(), 'curve.png', 'curve.png', 10, 10 from users where username = $1
         returning id`,
    [username],
  );
  return rows[0].id as string;
}

const step = { title: 'Add blur', body: 'Raise the blur.', startMs: 0, endMs: 1000, settings: [{ name: 'Blur', value: '40' }] };

const draft = (change: Partial<EffectDraft> = {}): EffectDraft => ({
  title: 'Whip pan',
  summary: 'The frame slides sideways.',
  type: 'TRANSITION',
  otherNames: ['swish pan'],
  clipId: null,
  breakdowns: [{ software: 'capcut', difficulty: 'BEGINNER', curveImageId: null, steps: [step] }],
  ...change,
});

const create = async (agent: Agent, content = draft()) =>
  (await agent.post('/api/me/effects').send(content).expect(201)).body as OwnEffect;

/** Creates an effect and approves it, the way an admin would. */
async function publish(agent: Agent, username: string) {
  const effect = await create(agent, draft({ clipId: await addUpload(username) }));
  await agent.post(`/api/me/effects/${effect.id}/submit`).expect(200);
  await pool.query(`update effects set status = 'PUBLISHED', published_at = now() where id = $1`, [effect.id]);
  return effect;
}

const fieldsOf = (body: { fields: { field: string }[] }) => body.fields.map(({ field }) => field);
const deletedUploads = async () =>
  (await pool.query(`select media_id from jobs where type = 'DELETE_FILES'`)).rows.map((row) => row.media_id);

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
  app = testApp(pool);
});

afterAll(() => pool.end());

beforeEach(async () => {
  await pool.query('truncate users, sessions, effects, media_assets restart identity cascade');
  sam = await signUp('sam');
  kim = await signUp('kim');
});

describe('writing an effect', () => {
  it('gives back exactly what was saved', async () => {
    const content = draft({
      clipId: await addUpload('sam'),
      otherNames: ['second', 'first'],
      breakdowns: [
        {
          software: 'premiere-pro',
          difficulty: 'ADVANCED',
          curveImageId: await addUpload('sam', 'CURVE_IMAGE'),
          steps: [step, { ...step, title: 'Second', startMs: 1000, endMs: 3000, settings: [] }],
        },
        { software: 'capcut', difficulty: 'BEGINNER', curveImageId: null, steps: [] },
      ],
    });
    const effect = await create(sam, content);
    expect(effect).toEqual({ ...content, id: effect.id, slug: 'whip-pan', status: 'DRAFT', reviewNote: null });

    const changed = draft({ title: 'New name', otherNames: [], breakdowns: [] });
    const { body } = await sam.put(`/api/me/effects/${effect.id}`).send(changed).expect(200);
    expect(body).toEqual({ ...changed, id: effect.id, slug: 'new-name', status: 'DRAFT', reviewNote: null });
  });

  it('keeps drafts private, but shows the author how they will look', async () => {
    const effect = await create(sam, draft({ clipId: await addUpload('sam') }));
    await request(app).get(`/api/effects/${effect.slug}`).expect(404);
    const { body } = await sam.get(`/api/me/effects/${effect.id}/preview`).expect(200);
    expect(body).toMatchObject({ title: 'Whip pan', author: 'sam', clip: { durationMs: 3000 } });
  });

  it('gives effects with the same name different addresses', async () => {
    expect((await create(sam)).slug).toBe('whip-pan');
    expect((await create(kim)).slug).toBe('whip-pan-2');
    expect((await create(kim)).slug).toBe('whip-pan-3');
  });

  it('copes with two effects of the same name at the same moment', async () => {
    const effects = await Promise.all([create(sam), create(kim), create(sam), create(kim)]);
    expect(new Set(effects.map(({ slug }) => slug)).size).toBe(4);
  });

  it.each([
    ['title', draft({ title: ' ' })],
    ['type', draft({ type: 'NOPE' as 'TEXT' })],
    ['otherNames', draft({ otherNames: ['Swish', 'swish'] })],
    ['breakdowns', draft({ breakdowns: [draft().breakdowns[0]!, draft().breakdowns[0]!] })],
    ['breakdowns.0.software', draft({ breakdowns: [{ ...draft().breakdowns[0]!, software: 'paint' }] })],
    ['breakdowns.0.steps.0.endMs', draft({ breakdowns: [{ ...draft().breakdowns[0]!, steps: [{ ...step, endMs: 0 }] }] })],
  ])('names the field when %s is wrong', async (field, content) => {
    const { body } = await sam.post('/api/me/effects').send(content).expect(400);
    expect(fieldsOf(body)).toEqual([field]);
    expect((await sam.get('/api/me/effects')).body.items).toEqual([]);
  });

  it('refuses steps that end after the clip', async () => {
    const content = draft({ clipId: await addUpload('sam') });
    content.breakdowns[0]!.steps = [{ ...step, endMs: 3001 }];
    const { body } = await sam.post('/api/me/effects').send(content).expect(400);
    expect(fieldsOf(body)).toEqual(['breakdowns.0.steps.0.endMs']);
  });

  it('limits new effects per person', async () => {
    const limited = testApp(pool, { limits: { ...noLimits, postsPerHour: 1 } });
    const ann = await signUp('ann', limited);
    await create(ann);
    await ann.post('/api/me/effects').send(draft()).expect(429);
  });
});

describe('permissions', () => {
  it("hides and protects another person's effect", async () => {
    const { id } = await create(sam);
    expect((await kim.get('/api/me/effects').expect(200)).body.items).toEqual([]);
    await kim.get(`/api/me/effects/${id}`).expect(404);
    await kim.get(`/api/me/effects/${id}/preview`).expect(404);
    await kim.put(`/api/me/effects/${id}`).send(draft({ title: 'Mine now' })).expect(404);
    await kim.post(`/api/me/effects/${id}/submit`).expect(404);
    await kim.delete(`/api/me/effects/${id}`).expect(404);
    expect((await sam.get(`/api/me/effects/${id}`).expect(200)).body.title).toBe('Whip pan');
  });

  it('needs an account', async () => {
    await request(app).get('/api/me/effects').expect(401);
    await request(app).post('/api/me/effects').send(draft()).expect(401);
  });

  it("refuses another person's clip or picture", async () => {
    const clip = await sam.post('/api/me/effects').send(draft({ clipId: await addUpload('kim') })).expect(400);
    expect(fieldsOf(clip.body)).toEqual(['clipId']);
    const content = draft();
    content.breakdowns[0]!.curveImageId = await addUpload('kim', 'CURVE_IMAGE');
    const picture = await sam.post('/api/me/effects').send(content).expect(400);
    expect(fieldsOf(picture.body)).toEqual(['breakdowns.0.curveImageId']);
  });

  it('ignores a status or author sent by the visitor', async () => {
    const { body } = await sam
      .post('/api/me/effects')
      .send({ ...draft(), status: 'PUBLISHED', authorId: '2', is_placeholder: true })
      .expect(201);
    expect(body.status).toBe('DRAFT');
    expect((await kim.get('/api/me/effects')).body.items).toEqual([]);
  });
});

describe('review', () => {
  it('lists everything that is missing before a review', async () => {
    const { id } = await create(sam, draft({ breakdowns: [{ ...draft().breakdowns[0]!, steps: [] }] }));
    const { body } = await sam.post(`/api/me/effects/${id}/submit`).expect(400);
    expect(fieldsOf(body)).toEqual(['clipId', 'breakdowns.0.steps']);
  });

  it('stays hidden while it waits for a review', async () => {
    const effect = await create(sam, draft({ clipId: await addUpload('sam') }));
    const { body } = await sam.post(`/api/me/effects/${effect.id}/submit`).expect(200);
    expect(body.status).toBe('IN_REVIEW');
    await request(app).get(`/api/effects/${effect.slug}`).expect(404);
  });

  it('sends a published effect back to review when it changes, at the same address', async () => {
    const { id, slug, clipId } = await publish(sam, 'sam');
    await request(app).get(`/api/effects/${slug}`).expect(200);
    const { body } = await sam.put(`/api/me/effects/${id}`).send(draft({ clipId, title: 'Other name' })).expect(200);
    expect(body).toMatchObject({ status: 'IN_REVIEW', slug });
    await request(app).get(`/api/effects/${slug}`).expect(404);
  });

  it("publishes an admin's own changes right away", async () => {
    const { id, slug, clipId } = await publish(sam, 'sam');
    await pool.query(`update users set role = 'ADMIN' where username = 'sam'`);
    await sam.put(`/api/me/effects/${id}`).send(draft({ clipId, title: 'Better name' })).expect(200);
    expect((await request(app).get(`/api/effects/${slug}`).expect(200)).body.title).toBe('Better name');
  });

  it('cannot lose its clip or steps after it was sent', async () => {
    const { id } = await publish(sam, 'sam');
    await sam.put(`/api/me/effects/${id}`).send(draft({ clipId: null })).expect(409);
  });

  it('cannot bring back an effect that an admin removed', async () => {
    const { id, clipId } = await publish(sam, 'sam');
    await pool.query(`update effects set status = 'REMOVED' where id = $1`, [id]);
    await sam.put(`/api/me/effects/${id}`).send(draft({ clipId })).expect(409);
    await sam.post(`/api/me/effects/${id}/submit`).expect(409);
    await sam.delete(`/api/me/effects/${id}`).expect(409);
  });
});

describe('effects without an author', () => {
  const adopt = (agent: Agent) => agent.post('/api/me/effects/adopt').send({ slug: 'swirl' });

  beforeEach(async () => {
    await pool.query(
      `with clip as (
         insert into media_assets (kind, playback_key, preview_key, poster_key, duration_ms, fps_num, fps_den, width, height)
         values ('CLIP', 'c.mp4', 'c.mp4', 'c.jpg', 3000, 30, 1, 10, 10) returning id
       )
       insert into effects (slug, title, summary, type, status, published_at, clip_id)
       select 'swirl', 'Swirl', 'It twists.', 'TRANSITION', 'PUBLISHED', now(), id from clip`,
    );
  });

  it('lets an admin take one over and write its steps', async () => {
    await pool.query(`update users set role = 'ADMIN' where username = 'sam'`);
    const { body } = await adopt(sam).expect(200);
    await sam.put(`/api/me/effects/${body.id}`).send(draft({ title: 'Swirl', clipId: body.clipId })).expect(200);

    const shown = await request(app).get('/api/effects/swirl').expect(200);
    expect(shown.body).toMatchObject({ author: 'sam', breakdowns: [{ steps: [{ title: 'Add blur' }] }] });
  });

  it('refuses everyone else, and a second admin', async () => {
    await adopt(sam).expect(403);
    await pool.query(`update users set role = 'ADMIN'`);
    await adopt(sam).expect(200);
    await adopt(kim).expect(409);
  });
});

describe('uploads', () => {
  it('protects a clip and a picture while an effect uses them', async () => {
    const clipId = await addUpload('sam');
    const curveImageId = await addUpload('sam', 'CURVE_IMAGE');
    const { id } = await create(sam, draft({ clipId, breakdowns: [{ ...draft().breakdowns[0]!, curveImageId }] }));
    await sam.delete(`/api/media/${clipId}`).expect(409);
    await sam.delete(`/api/media/${curveImageId}`).expect(409);
    await sam.delete(`/api/me/effects/${id}`).expect(204);
    // The picture belonged to the effect. The clip is still in "My clips".
    expect(await deletedUploads()).toEqual([curveImageId]);
    await sam.delete(`/api/media/${clipId}`).expect(204);
  });

  it('deletes a picture once it is replaced, but not when it stays', async () => {
    const [first, second] = [await addUpload('sam', 'CURVE_IMAGE'), await addUpload('sam', 'CURVE_IMAGE')];
    const withPicture = (curveImageId: string) => draft({ breakdowns: [{ ...draft().breakdowns[0]!, curveImageId }] });
    const { id } = await create(sam, withPicture(first));
    await sam.put(`/api/me/effects/${id}`).send(withPicture(first)).expect(200);
    expect(await deletedUploads()).toEqual([]);
    await sam.put(`/api/me/effects/${id}`).send(withPicture(second)).expect(200);
    expect(await deletedUploads()).toEqual([first]);
  });

  it('never leaves an effect with a clip that was deleted at the same moment', async () => {
    for (let round = 0; round < 10; round++) {
      const clipId = await addUpload('sam');
      await Promise.all([
        sam.post('/api/me/effects').send(draft({ clipId })),
        sam.delete(`/api/media/${clipId}`),
      ]);
    }
    const { rows } = await pool.query(
      `select count(*)::int as broken from effects e join media_assets m on m.id = e.clip_id where m.status = 'REMOVED'`,
    );
    expect(rows[0].broken).toBe(0);
  });
});

it.each([
  ['Whip Pan!', 'whip-pan'],
  ['  Déjà vu / 2.0 ', 'deja-vu-2-0'],
  ['ホイップパン', 'effect'],
  ['a'.repeat(200), 'a'.repeat(80)],
])('turns the title %s into the address %s', (title, slug) => {
  expect(toSlug(title)).toBe(slug);
});
