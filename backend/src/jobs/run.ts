import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool } from 'pg';
import type { ClipProcessor } from '../media/process-clip.ts';
import { ClipError, MAX_CLIP_BYTES } from '../media/rules.ts';
import { mediaFolder, uploadFolder, uploadKey, type Storage } from '../media/storage.ts';
import { createQueue, HOLD_SECONDS, MAX_ATTEMPTS, type Job } from './queue.ts';

export type WorkerStorage = Pick<Storage, 'downloadUpload' | 'publish' | 'deleteUploads' | 'deleteMedia'>;

export interface JobTools {
  pool: Pool;
  storage: WorkerStorage;
  process: ClipProcessor;
  log?: (message: string) => void;
}

/** Runs one job if there is one due. Returns false when there was nothing to do. */
export async function runNextJob({ pool, storage, process, log = () => undefined }: JobTools): Promise<boolean> {
  const queue = createQueue(pool);
  const job = await queue.take();
  if (!job) return false;

  // Counts attempts whose worker died without a word, so a file that crashes the worker cannot
  // come back forever.
  const crashedTooOften = job.attempts > MAX_ATTEMPTS;
  const heartbeat = setInterval(() => void queue.renew(job).catch(() => undefined), (HOLD_SECONDS * 1000) / 3);
  try {
    if (crashedTooOften) throw new Error('The worker stopped during every attempt.');
    if (job.type === 'PROCESS_CLIP') await makeClip(job);
    else await deleteFiles(job);
    log(`${job.type} ${job.mediaId}: done`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const problem = error instanceof ClipError ? error.problem : null;
    if (problem || job.attempts >= MAX_ATTEMPTS) {
      log(`${job.type} ${job.mediaId}: gave up. ${reason}`);
      await queue.fail(job, reason, async (client) => {
        if (job.type !== 'PROCESS_CLIP') return;
        await client.query(
          `update media_assets set status = 'FAILED', error_code = $2 where id = $1 and status <> 'REMOVED'`,
          [job.mediaId, problem ?? 'TEMPORARY'],
        );
      });
    } else {
      log(`${job.type} ${job.mediaId}: will try again. ${reason}`);
      await queue.tryLater(job, reason);
    }
  } finally {
    clearInterval(heartbeat);
  }
  return true;

  async function makeClip({ mediaId, lock }: Job) {
    const { rowCount } = await pool.query(
      `update media_assets set status = 'PROCESSING' where id = $1 and status in ('QUEUED', 'PROCESSING')`,
      [mediaId],
    );
    // The owner deleted the clip while the job was waiting.
    if (rowCount === 0) return void (await queue.finish(job!, async () => undefined));

    const folder = await mkdtemp(join(tmpdir(), 'clip-'));
    // Each attempt writes to its own place, so two workers can never mix their files.
    const keys = `${mediaFolder(mediaId)}/${lock}`;
    let kept = false;
    try {
      const original = join(folder, 'original');
      await storage.downloadUpload(uploadKey(mediaId), original, MAX_CLIP_BYTES);
      const clip = await process(original, folder);
      await storage.publish(`${keys}/playback.mp4`, clip.playbackFile, 'video/mp4');
      await storage.publish(`${keys}/preview.mp4`, clip.previewFile, 'video/mp4');
      await storage.publish(`${keys}/poster.jpg`, clip.posterFile, 'image/jpeg');

      await queue.finish(job!, async (client) => {
        const saved = await client.query(
          `update media_assets
           set status = 'READY', error_code = null, playback_key = $2, preview_key = $3, poster_key = $4,
               duration_ms = $5, fps_num = $6, fps_den = $7, width = $8, height = $9
           where id = $1 and status = 'PROCESSING'`,
          [mediaId, `${keys}/playback.mp4`, `${keys}/preview.mp4`, `${keys}/poster.jpg`,
            clip.durationMs, clip.fpsNum, clip.fpsDen, clip.width, clip.height],
        );
        kept = saved.rowCount === 1;
      });
    } finally {
      await rm(folder, { recursive: true, force: true });
      if (!kept) await storage.deleteMedia(keys).catch((error) => log(`Could not clean up ${keys}: ${error}`));
    }
    // The original is no longer needed. If this fails, deleting the clip later removes it too.
    if (kept) await storage.deleteUploads(uploadFolder(mediaId)).catch((error) => log(`Original kept: ${error}`));
  }

  async function deleteFiles({ mediaId }: Job) {
    await storage.deleteUploads(uploadFolder(mediaId));
    await storage.deleteMedia(mediaFolder(mediaId));
    // Deleting the record also deletes its jobs, this one included.
    await queue.finish(job!, async (client) => {
      await client.query(`delete from media_assets where id = $1 and status = 'REMOVED'`, [mediaId]);
    });
  }
}

/** Removes uploads that were started a day ago and never finished. */
export async function removeAbandonedUploads(pool: Pool) {
  await pool.query(
    `with abandoned as (
       update media_assets set status = 'REMOVED'
       where status = 'AWAITING_UPLOAD' and created_at < now() - interval '1 day'
       returning id
     )
     insert into jobs (type, media_id) select 'DELETE_FILES', id from abandoned on conflict do nothing`,
  );
}
