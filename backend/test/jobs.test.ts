import type { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { addJob, createQueue } from '../src/jobs/queue.ts';
import type { WorkerStorage } from '../src/jobs/handler.ts';
import { removeAbandonedUploads, runNextJob } from '../src/jobs/run.ts';
import type { ClipAnalyzer } from '../src/analysis/analyze-clip.ts';
import type { ClipProcessor } from '../src/media/process-clip.ts';
import type { ImageProcessor } from '../src/media/process-image.ts';
import { FileError } from '../src/media/rules.ts';

let pool: Pool;
let ownerId: string;

const storage = {
  downloadUpload: vi.fn<WorkerStorage['downloadUpload']>(),
  downloadMedia: vi.fn<WorkerStorage['downloadMedia']>(),
  publish: vi.fn<WorkerStorage['publish']>(),
  deleteUploads: vi.fn<WorkerStorage['deleteUploads']>(),
  deleteMedia: vi.fn<WorkerStorage['deleteMedia']>(),
};
const process = vi.fn<ClipProcessor>();
const processImage = vi.fn<ImageProcessor>();
const analyzeClip = vi.fn<ClipAnalyzer>();

const run = () => runNextJob({ pool, storage, processClip: process, processImage, analyzeClip });

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
});

afterAll(() => pool.end());

beforeEach(async () => {
  await pool.query('truncate users, media_assets restart identity cascade');
  await pool.query('truncate effects restart identity cascade');
  const { rows } = await pool.query(
    `insert into users (email, username, password_hash) values ('sam@example.com', 'sam', 'x') returning id`,
  );
  ownerId = rows[0].id;
  for (const mock of [...Object.values(storage), process, processImage, analyzeClip]) mock.mockReset();
  for (const mock of Object.values(storage)) mock.mockResolvedValue(undefined);
  analyzeClip.mockResolvedValue({ findings: [], track: [], cards: [], looks: [] });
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
    process.mockRejectedValue(new FileError('TOO_LONG', '20 seconds'));
    await run();
    expect(await clip(id)).toMatchObject({ status: 'FAILED', error_code: 'TOO_LONG' });
    expect(await jobs()).toMatchObject([{ status: 'FAILED', attempts: 1 }]);
  });
});

it('processes a speed curve picture', async () => {
  processImage.mockResolvedValue({ file: 'p', width: 640, height: 400 });
  const { rows } = await pool.query(
    `insert into media_assets (kind, owner_id, status, file_name, size_bytes, rights_confirmed_at)
     values ('CURVE_IMAGE', $1, 'QUEUED', 'curve.png', 100, now()) returning id`,
    [ownerId],
  );
  await addJob(pool, 'PROCESS_IMAGE', rows[0].id);
  await run();
  expect(await clip(rows[0].id)).toMatchObject({ status: 'READY', width: 640 });
  expect((await clip(rows[0].id)).image_key).toMatch(/^images\/.+\/picture\.png$/);
});

describe('looking for effects', () => {
  const findings = async (id: string) =>
    (await pool.query('select type, start_ms, end_ms from clip_findings where media_id = $1 order by start_ms', [id])).rows;

  it('comes after processing and saves what was found', async () => {
    const id = await addClip();
    analyzeClip.mockResolvedValue({ findings: [
      { type: 'CUT', startMs: 500, endMs: 533 },
      { type: 'SHAKE', startMs: 900, endMs: 1300 },
    ], track: [[0.1, 0, 1, 0, 1]], cards: [[]], looks: [{ blur: 0.5 }] });
    await run();
    expect(await clip(id)).toMatchObject({ status: 'READY', analysis_status: 'WAITING' });
    await run();
    expect(analyzeClip.mock.calls[0]![0]).toMatchObject({ width: 720, height: 1280, fps: 30 });
    expect((await clip(id)).analysis_status).toBe('DONE');
    expect((await pool.query('select frames, cards, looks from clip_tracks where media_id = $1', [id])).rows).toEqual([
      { frames: [[0.1, 0, 1, 0, 1]], cards: [[]], looks: [{ blur: 0.5 }] },
    ]);
    expect(await findings(id)).toEqual([
      { type: 'CUT', start_ms: 500, end_ms: 533 },
      { type: 'SHAKE', start_ms: 900, end_ms: 1300 },
    ]);
    expect(await run()).toBe(false);
  });

  it('leaves the clip usable when it fails', async () => {
    const id = await addClip();
    await run();
    analyzeClip.mockRejectedValue(new Error('out of memory'));
    for (let attempt = 1; attempt <= 3; attempt++) {
      expect(await run()).toBe(true);
      await makeDue();
    }
    expect(await run()).toBe(false);
    expect(await clip(id)).toMatchObject({ status: 'READY', error_code: null, analysis_status: 'FAILED' });
  });

  it('skips a clip that was deleted meanwhile', async () => {
    const id = await addClip();
    await run();
    await pool.query(`update media_assets set status = 'REMOVED' where id = $1`, [id]);
    expect(await run()).toBe(true);
    expect(analyzeClip).not.toHaveBeenCalled();
  });
});

describe('when workers stop or compete', () => {
  it('lets a new upload go before a second look at old clips', async () => {
    const old = await addClip('FAILED');
    await pool.query(`insert into jobs (type, media_id, priority) values ('ANALYZE_CLIP', $1, 1)`, [old]);
    const fresh = await addClip();
    const queue = createQueue(pool);
    expect((await queue.take())?.mediaId).toBe(fresh);
    expect((await queue.take())?.mediaId).toBe(old);
  });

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

  it('keeps the record of a clip whose removed post still points at it', async () => {
    const id = await addClip('REMOVED');
    await pool.query(
      `insert into questions (author_id, title, clip_id, moment_ms, status) values ($1, 'Q', $2, 0, 'REMOVED')`,
      [ownerId, id],
    );
    await addJob(pool, 'DELETE_FILES', id);
    await run();
    expect(storage.deleteMedia).toHaveBeenCalledWith(`clips/${id}`);
    expect(await jobs()).toMatchObject([{ status: 'DONE' }]);
    expect((await clip(id)).status).toBe('REMOVED');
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

  it('removes old pictures that no effect uses', async () => {
    await pool.query(
      `insert into media_assets (kind, owner_id, file_name, rights_confirmed_at, image_key, width, height, created_at)
       values ('CURVE_IMAGE', $1, 'unused', now(), 'a', 1, 1, now() - interval '2 days'),
              ('CURVE_IMAGE', $1, 'used', now(), 'b', 1, 1, now() - interval '2 days'),
              ('CURVE_IMAGE', $1, 'recent', now(), 'c', 1, 1, now())`,
      [ownerId],
    );
    await pool.query(
      `with e as (insert into effects (slug, title, summary, type) values ('e', 'E', 'E', 'TEXT') returning id)
       insert into breakdowns (effect_id, software_id, difficulty, curve_image_id)
       select e.id, (select min(id) from software), 'BEGINNER', m.id from e, media_assets m where m.file_name = 'used'`,
    );
    await removeAbandonedUploads(pool);
    const { rows } = await pool.query(`select file_name from media_assets where status = 'REMOVED'`);
    expect(rows).toEqual([{ file_name: 'unused' }]);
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
