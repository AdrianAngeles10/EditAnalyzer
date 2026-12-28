import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { addJob, createQueue } from '../src/jobs/queue.ts';
import { removeAbandonedUploads, runNextJob, type WorkerStorage } from '../src/jobs/run.ts';
import type { ClipProcessor } from '../src/media/process-clip.ts';
import { ClipError } from '../src/media/rules.ts';

let pool: Pool;
let ownerId: string;

const storage = {
  downloadUpload: vi.fn<WorkerStorage['downloadUpload']>(),
  publish: vi.fn<WorkerStorage['publish']>(),
  deleteUploads: vi.fn<WorkerStorage['deleteUploads']>(),
  deleteMedia: vi.fn<WorkerStorage['deleteMedia']>(),
};
const process = vi.fn<ClipProcessor>();

const run = () => runNextJob({ pool, storage, process });

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
});

afterAll(() => pool.end());

beforeEach(async () => {
  await pool.query('truncate users, media_assets restart identity cascade');
  const { rows } = await pool.query(
    `insert into users (email, username, password_hash) values ('sam@example.com', 'sam', 'x') returning id`,
  );
  ownerId = rows[0].id;
  for (const mock of [...Object.values(storage), process]) mock.mockReset();
  for (const mock of Object.values(storage)) mock.mockResolvedValue(undefined);
  process.mockResolvedValue({
    playbackFile: 'a', previewFile: 'b', posterFile: 'c',
    durationMs: 3000, fpsNum: 30, fpsDen: 1, width: 720, height: 1280,
  });
});

async function addClip(status = 'QUEUED') {
  const { rows } = await pool.query(
    `insert into media_assets (kind, owner_id, status, file_name, size_bytes, rights_confirmed_at)
     values ('CLIP', $1, $2, 'clip.mp4', 100, now()) returning id`,
    [ownerId, status],
  );
  const id = rows[0].id as string;
  if (status === 'QUEUED') await addJob(pool, 'PROCESS_CLIP', id);
  return id;
}

const clip = async (id: string) => (await pool.query('select * from media_assets where id = $1', [id])).rows[0];
const jobs = async () => (await pool.query('select * from jobs order by id')).rows;
const makeDue = () => pool.query(`update jobs set run_after = now() where status = 'QUEUED'`);
/** What the database looks like some time after a worker died in the middle of a job. */
const loseWorker = () => pool.query(`update jobs set locked_until = now() - interval '1 second' where status = 'RUNNING'`);

describe('processing a clip', () => {
  it('saves the result and deletes the original', async () => {
    const id = await addClip();
    expect(await run()).toBe(true);
    expect(await clip(id)).toMatchObject({ status: 'READY', duration_ms: 3000, fps_num: 30, width: 720 });
    expect((await clip(id)).preview_key).toMatch(new RegExp(`^clips/${id}/.+/preview\\.mp4$`));
    expect(storage.deleteUploads).toHaveBeenCalledWith(id);
    expect(storage.deleteMedia).not.toHaveBeenCalled();
    expect(await run()).toBe(false);
  });

  it('tries again after a temporary failure, waiting longer each time', async () => {
    const id = await addClip();
    storage.downloadUpload.mockRejectedValue(new Error('storage is down'));

    await run();
    expect((await jobs())[0]).toMatchObject({ status: 'QUEUED', attempts: 1, last_error: 'storage is down' });
    expect(await run()).toBe(false); // Not due yet.
    const firstWait = (await jobs())[0].run_after - Date.now();

    await makeDue();
    await run();
    expect((await jobs())[0].run_after - Date.now()).toBeGreaterThan(firstWait);

    storage.downloadUpload.mockResolvedValue(undefined);
    await makeDue();
    await run();
    expect((await clip(id)).status).toBe('READY');
  });

  it('gives up after three attempts and says it was not the file', async () => {
    const id = await addClip();
    storage.publish.mockRejectedValue(new Error('storage is down'));
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect(await run()).toBe(true);
      await makeDue();
    }
    expect(await run()).toBe(false);
    expect(await clip(id)).toMatchObject({ status: 'FAILED', error_code: 'TEMPORARY' });
    expect(storage.deleteMedia).toHaveBeenCalledTimes(3); // No half-finished files stay behind.
  });

  it('does not try again when the file itself is the problem', async () => {
    const id = await addClip();
    process.mockRejectedValue(new ClipError('TOO_LONG', '20 seconds'));
    await run();
    expect(await clip(id)).toMatchObject({ status: 'FAILED', error_code: 'TOO_LONG' });
    expect(await jobs()).toMatchObject([{ status: 'FAILED', attempts: 1 }]);
  });
});

describe('when workers stop or compete', () => {
  it('picks up a job whose worker died', async () => {
    const id = await addClip();
    await createQueue(pool).take(); // This worker takes the job and is never heard from again.
    expect(await run()).toBe(false);
    await loseWorker();
    expect(await run()).toBe(true);
    expect((await clip(id)).status).toBe('READY');
  });

  it('gives up on a clip that kills the worker every time', async () => {
    const id = await addClip();
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect(await createQueue(pool).take()).not.toBeNull();
      await loseWorker();
    }
    await run();
    expect(process).not.toHaveBeenCalled();
    expect(await clip(id)).toMatchObject({ status: 'FAILED', error_code: 'TEMPORARY' });
  });

  it('never gives one job to two workers', async () => {
    for (let n = 0; n < 5; n++) await addClip();
    const queue = createQueue(pool);
    const taken = (await Promise.all(Array.from({ length: 10 }, () => queue.take()))).filter((job) => job !== null);
    // Workers may skip a job that is being taken at that moment, and get it on the next try.
    for (let job = await queue.take(); job; job = await queue.take()) taken.push(job);
    expect(taken).toHaveLength(5);
    expect(new Set(taken.map((job) => job.id)).size).toBe(5);
  });

  it('ignores a slow worker once another one has taken over', async () => {
    const id = await addClip();
    const slow = await createQueue(pool).take();
    await loseWorker();
    await run();
    const saved = await clip(id);

    const queue = createQueue(pool);
    expect(await queue.renew(slow!)).toBe(false);
    const save = vi.fn();
    expect(await queue.finish(slow!, save)).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(await clip(id)).toEqual(saved);
  });

  it('keeps the job when saving the result fails', async () => {
    await addClip();
    const queue = createQueue(pool);
    const job = await queue.take();
    await expect(queue.finish(job!, () => Promise.reject(new Error('database went away')))).rejects.toThrow();
    expect((await jobs())[0].status).toBe('RUNNING');
  });
});

describe('deleting', () => {
  it('deletes the files and then the record', async () => {
    const id = await addClip('REMOVED');
    await addJob(pool, 'DELETE_FILES', id);
    await run();
    expect(storage.deleteUploads).toHaveBeenCalledWith(id);
    expect(storage.deleteMedia).toHaveBeenCalledWith(`clips/${id}`);
    expect(await clip(id)).toBeUndefined();
    expect(await jobs()).toEqual([]);
  });

  it('waits until the clip is no longer being processed', async () => {
    const id = await addClip();
    await createQueue(pool).take();
    await pool.query(`update media_assets set status = 'REMOVED' where id = $1`, [id]);
    await addJob(pool, 'DELETE_FILES', id);
    expect(await run()).toBe(false);
  });

  it('cleans up when the clip is deleted while it is processed', async () => {
    const id = await addClip();
    process.mockImplementation(async () => {
      await pool.query(`update media_assets set status = 'REMOVED' where id = $1`, [id]);
      return { playbackFile: 'a', previewFile: 'b', posterFile: 'c', durationMs: 1, fpsNum: 30, fpsDen: 1, width: 2, height: 2 };
    });
    await run();
    expect((await clip(id)).status).toBe('REMOVED');
    expect(storage.deleteMedia).toHaveBeenCalledOnce();
  });

  it('removes uploads that were never finished, but only old ones', async () => {
    const old = await addClip('AWAITING_UPLOAD');
    const recent = await addClip('AWAITING_UPLOAD');
    await pool.query(`update media_assets set created_at = now() - interval '2 days' where id = $1`, [old]);
    await removeAbandonedUploads(pool);
    await run();
    expect(await clip(old)).toBeUndefined();
    expect((await clip(recent)).status).toBe('AWAITING_UPLOAD');
  });
});
