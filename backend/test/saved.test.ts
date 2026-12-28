import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import type { SavedPage } from '../../frontend/src/api/types.ts';
import { createPool } from '../src/db/pool.ts';
import { testApp } from './app.ts';

type Agent = ReturnType<typeof request.agent>;

let pool: Pool;
let app: ReturnType<typeof testApp>;
let sam: Agent;
let kim: Agent;

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
  app = testApp(pool);
});

afterAll(() => pool.end());

beforeEach(async () => {
  await pool.query('truncate users, sessions, effects, media_assets restart identity cascade');
  await pool.query(
    `with clip as (
       insert into media_assets (kind, playback_key, preview_key, poster_key, duration_ms, fps_num, fps_den, width, height)
       values ('CLIP', 'c.mp4', 'p.mp4', 'p.jpg', 1000, 30, 1, 10, 10) returning id
     )
     insert into effects (slug, title, summary, type, status, clip_id, published_at)
     select slug, slug, 'Summary', 'TEXT', status, clip.id, now()
     from clip, (values ('one', 'PUBLISHED'), ('two', 'PUBLISHED'), ('hidden', 'DRAFT')) as e (slug, status)`,
  );
  [sam, kim] = await Promise.all(
    ['sam', 'kim'].map(async (username) => {
      const agent = request.agent(app);
      await agent
        .post('/api/auth/register')
        .send({ username, email: `${username}@example.com`, password: 'a long password' })
        .expect(201);
      return agent;
    }),
  ) as [Agent, Agent];
});

const list = async (agent: Agent) =>
  ((await agent.get('/api/me/saved').expect(200)).body as SavedPage).items.map(({ slug, tried }) => ({ slug, tried }));

describe('saved effects', () => {
  it('saves, marks as tried, and removes', async () => {
    await sam.put('/api/me/saved/one').expect(200, { saved: true, tried: false });
    await sam.patch('/api/me/saved/one').send({ tried: true }).expect(200, { saved: true, tried: true });
    expect(await list(sam)).toEqual([{ slug: 'one', tried: true }]);
    await sam.patch('/api/me/saved/one').send({ tried: false }).expect(200, { saved: true, tried: false });
    await sam.delete('/api/me/saved/one').expect(200, { saved: false, tried: false });
    expect(await list(sam)).toEqual([]);
  });

  it('keeps the tried mark when an effect is saved twice', async () => {
    await sam.put('/api/me/saved/one');
    await sam.patch('/api/me/saved/one').send({ tried: true });
    await sam.put('/api/me/saved/one').expect(200, { saved: true, tried: true });
    expect(await list(sam)).toHaveLength(1);
  });

  it('lists the newest first', async () => {
    await sam.put('/api/me/saved/one');
    await sam.put('/api/me/saved/two');
    expect((await list(sam)).map(({ slug }) => slug)).toEqual(['two', 'one']);
  });

  it("does not show or change another person's list", async () => {
    await sam.put('/api/me/saved/one');
    expect(await list(kim)).toEqual([]);
    await kim.get('/api/me/saved/one').expect(200, { saved: false, tried: false });
    await kim.patch('/api/me/saved/one').send({ tried: true }).expect(409);
    await kim.delete('/api/me/saved/one').expect(200);
    expect(await list(sam)).toEqual([{ slug: 'one', tried: false }]);
  });

  it('needs an account', async () => {
    await request(app).get('/api/me/saved').expect(401);
    await request(app).get('/api/me/saved/one').expect(401);
    await request(app).put('/api/me/saved/one').expect(401);
    await request(app).patch('/api/me/saved/one').send({ tried: true }).expect(401);
    await request(app).delete('/api/me/saved/one').expect(401);
  });

  it.each(['hidden', 'missing', 'NOT%20A%20SLUG'])('cannot save %s', async (slug) => {
    await sam.put(`/api/me/saved/${slug}`).expect(404);
  });

  it('drops an effect from the list while it is not published', async () => {
    await sam.put('/api/me/saved/one');
    await pool.query(`update effects set status = 'REMOVED' where slug = 'one'`);
    expect(await list(sam)).toEqual([]);
  });

  it('is never cached', async () => {
    const response = await sam.get('/api/me/saved');
    expect(response.get('Cache-Control')).toBe('no-store');
  });
});
