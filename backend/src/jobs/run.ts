import type { Pool } from 'pg';
import { FileError } from '../media/rules.ts';
import type { JobHandler, JobTools } from './handler.ts';
import { deleteFilesJob } from './handlers/delete-files.ts';
import { findEffectsJob } from './handlers/find-effects.ts';
import { processClipJob } from './handlers/process-clip.ts';
import { processImageJob } from './handlers/process-image.ts';
import { createQueue, HOLD_SECONDS, MAX_ATTEMPTS, type JobType } from './queue.ts';

/** A new kind of job needs a handler and a line here. Taking, retrying and giving up stay the same. */
const HANDLERS: Record<JobType, JobHandler> = {
  PROCESS_CLIP: processClipJob,
  PROCESS_IMAGE: processImageJob,
  ANALYZE_CLIP: findEffectsJob,
  DELETE_FILES: deleteFilesJob,
};

/** Runs one job if there is one due. Returns false when there was nothing to do. */
export async function runNextJob({ log = () => undefined, ...tools }: JobTools): Promise<boolean> {
  const queue = createQueue(tools.pool);
  const job = await queue.take();
  if (!job) return false;
  const handler = HANDLERS[job.type];

  // Counts attempts whose worker died without a word, so a file that crashes the worker cannot
  // come back forever.
  const crashedTooOften = job.attempts > MAX_ATTEMPTS;
  const heartbeat = setInterval(() => void queue.renew(job).catch(() => undefined), (HOLD_SECONDS * 1000) / 3);
  try {
    if (crashedTooOften) throw new Error('The worker stopped during every attempt.');
    await handler.run({ ...tools, log, job, queue });
    log(`${job.type} ${job.mediaId}: done`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const problem = error instanceof FileError ? error.problem : null;
    if (problem || job.attempts >= MAX_ATTEMPTS) {
      log(`${job.type} ${job.mediaId}: gave up. ${reason}`);
      await queue.fail(job, reason, (client) => handler.giveUp(client, job.mediaId, problem));
    } else {
      log(`${job.type} ${job.mediaId}: will try again. ${reason}`);
      await queue.tryLater(job, reason);
    }
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}

/** Removes uploads that were never finished, and pictures that no effect uses, after a day. */
export async function removeAbandonedUploads(pool: Pool) {
  await pool.query(
    `with abandoned as (
       update media_assets m set status = 'REMOVED'
       where m.created_at < now() - interval '1 day' and m.owner_id is not null
         and (m.status = 'AWAITING_UPLOAD'
              or (m.kind = 'CURVE_IMAGE' and m.status in ('READY', 'FAILED')
                  and not exists (select 1 from breakdowns b where b.curve_image_id = m.id)))
       returning id
     )
     insert into jobs (type, media_id) select 'DELETE_FILES', id from abandoned on conflict do nothing`,
  );
}
