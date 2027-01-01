import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import type { StartedUpload, Upload } from '../../frontend/src/api/types.ts';
import { createPool } from '../src/db/pool.ts';
import { noLimits, testApp } from './app.ts';

type Agent = ReturnType<typeof request.agent>;

let pool: Pool;
let sam: Agent;
let kim: Agent;

const uploadSize = vi.fn<(key: string) => Promise<number | null>>();
const storage = { uploadLink: async (key: string) => `https://storage.test/${key}`, uploadSize };
const details = { fileName: 'edit.mp4', sizeBytes: 1000, rightsConfirmed: true };

async function signUp(app: ReturnType<typeof testApp>, username: string) {
  const agent = request.agent(app);
  await agent
    .post('/api/auth/register')
    .send({ username, email: `${username}@example.com`, password: 'a long password' })
    .expect(201);
  return agent;
}

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
});

afterAll(() => pool.end());

beforeEach(async () => {
  await pool.query('truncate users, sessions, effects, media_assets restart identity cascade');
  uploadSize.mockReset().mockResolvedValue(1000);
  const app = testApp(pool, { storage });
  sam = await signUp(app, 'sam');
  kim = await signUp(app, 'kim');
});

async function start(agent = sam) {
  const response = await agent.post('/api/media').send(details).expect(201);
  return response.body as StartedUpload;
}

async function upload(agent = sam) {
  const { upload: clip } = await start(agent);
  await agent.post(`/api/media/${clip.id}/complete`).expect(200);
  return clip.id;
}

const setStatus = (id: string, status: string, problem: string | null = null) =>
  pool.query('update media_assets set status = $2, error_code = $3 where id = $1', [id, status, problem]);
const jobTypes = async () => (await pool.query('select type from jobs order by id')).rows.map(({ type }) => type);
const list = async (agent: Agent) => (await agent.get('/api/media').expect(200)).body.items as Upload[];

describe('uploading', () => {
  it('hands out a link, then queues the clip once the file has arrived', async () => {
    const { upload: clip, uploadUrl } = await start();
    expect(uploadUrl).toBe(`https://storage.test/${clip.id}/original`);
    expect(clip.status).toBe('AWAITING_UPLOAD');
    expect(await jobTypes()).toEqual([]);

    const { body } = await sam.post(`/api/media/${clip.id}/complete`).expect(200);
    expect(body.status).toBe('QUEUED');
    await sam.post(`/api/media/${clip.id}/complete`).expect(200);
    expect(await jobTypes()).toEqual(['PROCESS_CLIP']);
  });

  it.each([null, 999])('does not queue a file whose arrived size is %s', async (size) => {
    uploadSize.mockResolvedValue(size);
    const { upload: clip } = await start();
    await sam.post(`/api/media/${clip.id}/complete`).expect(409);
    expect(await jobTypes()).toEqual([]);
  });

  it.each([
    ['a clip over 200 MB', { sizeBytes: 200 * 1024 * 1024 + 1 }, 'sizeBytes'],
    ['an empty clip', { sizeBytes: 0 }, 'sizeBytes'],
    ['a missing promise about rights', { rightsConfirmed: false }, 'rightsConfirmed'],
    ['a picture over 5 MB', { kind: 'CURVE_IMAGE', sizeBytes: 5 * 1024 * 1024 + 1 }, 'sizeBytes'],
    ['no name', { fileName: ' ' }, 'fileName'],
  ])('refuses %s', async (_name, change, field) => {
    const { body } = await sam
      .post('/api/media')
      .send({ ...details, ...change })
      .expect(400);
    expect(body.fields[0].field).toBe(field);
  });

  it('queues a picture for its own kind of processing, and keeps it out of the clip list', async () => {
    const { body } = await sam.post('/api/media').send({ ...details, kind: 'CURVE_IMAGE' }).expect(201);
    await sam.post(`/api/media/${body.upload.id}/complete`).expect(200);
    expect(await jobTypes()).toEqual(['PROCESS_IMAGE']);
    expect(await list(sam)).toEqual([]);
  });

  it('records when the rights were confirmed', async () => {
    await start();
    const { rows } = await pool.query('select rights_confirmed_at from media_assets');
    expect(rows[0].rights_confirmed_at).toBeInstanceOf(Date);
  });

  it('limits uploads per person, not per address', async () => {
    const app = testApp(pool, { storage, limits: { ...noLimits, uploadsPerHour: 1 } });
    const [ann, bob] = [await signUp(app, 'ann'), await signUp(app, 'bob')];
    await start(ann);
    await ann.post('/api/media').send(details).expect(429);
    await start(bob);
  });
});

describe('permissions', () => {
  it('needs an account', async () => {
    const visitor = request(testApp(pool, { storage }));
    await visitor.get('/api/media').expect(401);
    await visitor.post('/api/media').send(details).expect(401);
  });

  it("hides another person's clip completely", async () => {
    const id = await upload(sam);
    await setStatus(id, 'FAILED', 'TEMPORARY');
    expect(await list(kim)).toEqual([]);
    await kim.get(`/api/media/${id}`).expect(404);
    await kim.post(`/api/media/${id}/complete`).expect(404);
    await kim.post(`/api/media/${id}/retry`).expect(404);
    await kim.delete(`/api/media/${id}`).expect(404);
    expect(await list(sam)).toHaveLength(1);
  });

  it.each(['nope', '00000000-0000-4000-8000-000000000000'])('answers 404 for %s', async (id) => {
    await sam.get(`/api/media/${id}`).expect(404);
  });
});

describe('managing clips', () => {
  it('retries a temporary failure', async () => {
    const id = await upload();
    await setStatus(id, 'FAILED', 'TEMPORARY');
    await pool.query(`update jobs set status = 'FAILED'`);
    const { body } = await sam.post(`/api/media/${id}/retry`).expect(200);
    expect(body).toMatchObject({ status: 'QUEUED', problem: null });
    expect(await jobTypes()).toEqual(['PROCESS_CLIP', 'PROCESS_CLIP']);
  });

  it.each([
    ['FAILED', 'TOO_LONG'],
    ['READY', null],
    ['PROCESSING', null],
  ])('does not retry a clip that is %s with problem %s', async (status, problem) => {
    const id = await upload();
    if (status === 'READY') {
      await pool.query(
        `update media_assets set playback_key = 'a', preview_key = 'b', poster_key = 'c', duration_ms = 1,
           fps_num = 30, fps_den = 1, width = 1, height = 1`,
      );
    }
    await setStatus(id, status, problem);
    await sam.post(`/api/media/${id}/retry`).expect(409);
  });

  it("shows what was found in one's own clip only, and looks again after a failure", async () => {
    const id = await upload();
    await pool.query(
      `update media_assets set status = 'READY', playback_key = 'a', preview_key = 'b', poster_key = 'c',
         duration_ms = 1000, fps_num = 30, fps_den = 1, width = 1, height = 1, analysis_status = 'DONE'`,
    );
    await pool.query(`insert into clip_findings (media_id, type, start_ms, end_ms) values ($1, 'SHAKE', 100, 400)`, [id]);
    await pool.query(`insert into clip_tracks (media_id, frames) values ($1, '[[0.1, 0, 1, 0, 1]]')`, [id]);
    const { body } = await sam.get(`/api/media/${id}/analysis`).expect(200);
    expect(body).toEqual({
      findings: [{ type: 'SHAKE', startMs: 100, endMs: 400 }],
      track: [[0.1, 0, 1, 0, 1]],
      cards: [],
      looks: [],
    });
    await kim.get(`/api/media/${id}/analysis`).expect(404);
    await kim.post(`/api/media/${id}/analyze`).expect(404);
    await sam.post(`/api/media/${id}/analyze`).expect(409);

    await pool.query(`update media_assets set analysis_status = 'FAILED'; delete from jobs`);
    expect((await sam.post(`/api/media/${id}/analyze`).expect(200)).body.analysis).toBe('WAITING');
    expect(await jobTypes()).toEqual(['ANALYZE_CLIP']);
  });

  it('hides a deleted clip at once and queues deleting its files', async () => {
    const id = await upload();
    await sam.delete(`/api/media/${id}`).expect(204);
    await sam.get(`/api/media/${id}`).expect(404);
    expect(await list(sam)).toEqual([]);
    expect(await jobTypes()).toEqual(['PROCESS_CLIP', 'DELETE_FILES']);
  });

  it('keeps a clip that an effect page uses', async () => {
    const id = await upload();
    await pool.query(`insert into effects (slug, title, summary, type, clip_id) values ('e', 'E', 'E', 'TEXT', $1)`, [id]);
    await sam.delete(`/api/media/${id}`).expect(409);
    expect(await list(sam)).toHaveLength(1);
  });
});
