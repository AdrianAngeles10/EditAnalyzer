import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

export type JobType = 'PROCESS_CLIP' | 'PROCESS_IMAGE' | 'ANALYZE_CLIP' | 'DELETE_FILES';

export interface Job {
  id: string;
  type: JobType;
  mediaId: string;
  attempts: number;
  /** Proves that this worker still holds the job. Every attempt gets a new one. */
  lock: string;
}

export const MAX_ATTEMPTS = 3;
export const HOLD_SECONDS = 60;
const WAIT_SECONDS = [10, 60];

export async function inTransaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    client.release();
  }
}

/** Takes part in the caller's transaction, so the change and its job are saved together or not at all. */
export async function addJob(client: Pool | PoolClient, type: JobType, mediaId: string) {
  await client.query('insert into jobs (type, media_id) values ($1, $2) on conflict do nothing', [type, mediaId]);
}

export function createQueue(pool: Pool) {
  return {
    /**
     * Takes the next job that is due, including jobs whose worker went silent.
     * SKIP LOCKED lets several workers ask at once without getting the same job.
     */
    async take(): Promise<Job | null> {
      const lock = randomUUID();
      const { rows } = await pool.query<Job>(
        `update jobs
         set status = 'RUNNING', attempts = attempts + 1, locked_by = $1,
             locked_until = now() + make_interval(secs => $2), updated_at = now()
         where id = (
           select j.id
           from jobs j
           where ((j.status = 'QUEUED' and j.run_after <= now()) or (j.status = 'RUNNING' and j.locked_until < now()))
             -- Never delete the files of a clip while another worker is still making them.
             and not exists (
               select 1 from jobs other
               where other.media_id = j.media_id and other.id <> j.id
                 and other.status = 'RUNNING' and other.locked_until >= now())
           order by j.priority, j.run_after, j.id
           limit 1
           for update skip locked
         )
         returning id, type, media_id as "mediaId", attempts, locked_by as lock`,
        [lock, HOLD_SECONDS],
      );
      return rows[0] ?? null;
    },

    /** False when the hold ran out and someone else took the job. */
    async renew(job: Job): Promise<boolean> {
      const { rowCount } = await pool.query(
        `update jobs set locked_until = now() + make_interval(secs => $3)
         where id = $1 and locked_by = $2`,
        [job.id, job.lock, HOLD_SECONDS],
      );
      return rowCount === 1;
    },

    /**
     * Ends the job together with its result. Does nothing and returns false when another worker
     * has taken over, so a slow worker cannot overwrite newer work.
     */
    finish: (job: Job, saveResult: (client: PoolClient) => Promise<void>) =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update jobs set status = 'DONE', locked_by = null, locked_until = null, updated_at = now()
           where id = $1 and locked_by = $2`,
          [job.id, job.lock],
        );
        if (rowCount !== 1) return false;
        await saveResult(client);
        return true;
      }),

    /** Puts the job back for later. */
    async tryLater(job: Job, reason: string) {
      const wait = WAIT_SECONDS[job.attempts - 1] ?? WAIT_SECONDS.at(-1)!;
      await pool.query(
        `update jobs
         set status = 'QUEUED', locked_by = null, locked_until = null, last_error = $3,
             run_after = now() + make_interval(secs => $4), updated_at = now()
         where id = $1 and locked_by = $2`,
        [job.id, job.lock, reason.slice(0, 2000), wait],
      );
    },

    /** Gives up on the job. */
    fail: (job: Job, reason: string, saveResult: (client: PoolClient) => Promise<void>) =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update jobs
           set status = 'FAILED', locked_by = null, locked_until = null, last_error = $3, updated_at = now()
           where id = $1 and locked_by = $2`,
          [job.id, job.lock, reason.slice(0, 2000)],
        );
        if (rowCount === 1) await saveResult(client);
      }),
  };
}

export type Queue = ReturnType<typeof createQueue>;
