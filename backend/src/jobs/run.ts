import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Pool, PoolClient } from 'pg';
import type { ClipAnalyzer } from '../analysis/analyze-clip.ts';
import type { ClipProcessor } from '../media/process-clip.ts';
import type { ImageProcessor } from '../media/process-image.ts';
import { FileError, MAX_CLIP_BYTES, MAX_IMAGE_BYTES } from '../media/rules.ts';
import { clipFolder, imageFolder, uploadFolder, uploadKey, type Storage } from '../media/storage.ts';
import { addJob, createQueue, HOLD_SECONDS, MAX_ATTEMPTS, type Job } from './queue.ts';

export type WorkerStorage = Pick<Storage, 'downloadUpload' | 'downloadMedia' | 'publish' | 'deleteUploads' | 'deleteMedia'>;

export interface JobTools {
  pool: Pool;
  storage: WorkerStorage;
  processClip: ClipProcessor;
  processImage: ImageProcessor;
  analyzeClip: ClipAnalyzer;
  log?: (message: string) => void;
}

/** What processing one upload produced: files to publish, and how to record them. */
interface Product {
  files: { name: string; path: string; contentType: string }[];
  /** Runs once every file is published. Must only touch a record that is still being processed. */
  save: (client: PoolClient, keyOf: (name: string) => string) => Promise<{ rowCount: number | null }>;
}

/** Runs one job if there is one due. Returns false when there was nothing to do. */
export async function runNextJob({
  pool,
  storage,
  processClip,
  processImage,
  analyzeClip,
  log = () => undefined,
}: JobTools): Promise<boolean> {
  const queue = createQueue(pool);
  const job = await queue.take();
  if (!job) return false;

  // Counts attempts whose worker died without a word, so a file that crashes the worker cannot
  // come back forever.
  const crashedTooOften = job.attempts > MAX_ATTEMPTS;
  const heartbeat = setInterval(() => void queue.renew(job).catch(() => undefined), (HOLD_SECONDS * 1000) / 3);
  try {
    if (crashedTooOften) throw new Error('The worker stopped during every attempt.');
    if (job.type === 'PROCESS_CLIP') await processUpload(job, clipFolder(job.mediaId), MAX_CLIP_BYTES, makeClip);
    else if (job.type === 'PROCESS_IMAGE') await processUpload(job, imageFolder(job.mediaId), MAX_IMAGE_BYTES, makeImage);
    else if (job.type === 'ANALYZE_CLIP') await findEffects(job);
    else await deleteFiles(job);
    log(`${job.type} ${job.mediaId}: done`);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const problem = error instanceof FileError ? error.problem : null;
    if (problem || job.attempts >= MAX_ATTEMPTS) {
      log(`${job.type} ${job.mediaId}: gave up. ${reason}`);
      await queue.fail(job, reason, async (client) => {
        if (job.type === 'DELETE_FILES') return;
        if (job.type === 'ANALYZE_CLIP') {
          await client.query(`update media_assets set analysis_status = 'FAILED' where id = $1`, [job.mediaId]);
          return;
        }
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

  async function processUpload(
    { mediaId, lock }: Job,
    publicFolder: string,
    maxBytes: number,
    make: (mediaId: string, original: string, folder: string) => Promise<Product>,
  ) {
    const { rowCount } = await pool.query(
      `update media_assets set status = 'PROCESSING' where id = $1 and status in ('QUEUED', 'PROCESSING')`,
      [mediaId],
    );
    // The owner deleted the upload while the job was waiting.
    if (rowCount === 0) return void (await queue.finish(job!, async () => undefined));

    const folder = await mkdtemp(join(tmpdir(), 'upload-'));
    // Each attempt writes to its own place, so two workers can never mix their files.
    const attemptFolder = `${publicFolder}/${lock}`;
    const keyOf = (name: string) => `${attemptFolder}/${name}`;
    let kept = false;
    try {
      const original = join(folder, 'original');
      await storage.downloadUpload(uploadKey(mediaId), original, maxBytes);
      const product = await make(mediaId, original, folder);
      for (const { name, path, contentType } of product.files) await storage.publish(keyOf(name), path, contentType);
      await queue.finish(job!, async (client) => {
        kept = (await product.save(client, keyOf)).rowCount === 1;
      });
    } finally {
      await rm(folder, { recursive: true, force: true });
      if (!kept) {
        await storage.deleteMedia(attemptFolder).catch((error) => log(`Could not clean up ${attemptFolder}: ${error}`));
      }
    }
    // The original is no longer needed. If this fails, deleting the upload later removes it too.
    if (kept) await storage.deleteUploads(uploadFolder(mediaId)).catch((error) => log(`Original kept: ${error}`));
  }

  async function makeClip(mediaId: string, original: string, folder: string): Promise<Product> {
    const clip = await processClip(original, folder);
    return {
      files: [
        { name: 'playback.mp4', path: clip.playbackFile, contentType: 'video/mp4' },
        { name: 'preview.mp4', path: clip.previewFile, contentType: 'video/mp4' },
        { name: 'poster.jpg', path: clip.posterFile, contentType: 'image/jpeg' },
      ],
      save: async (client, keyOf) => {
        const saved = await client.query(
          `update media_assets
           set status = 'READY', analysis_status = 'WAITING', error_code = null, playback_key = $2, preview_key = $3, poster_key = $4,
               duration_ms = $5, fps_num = $6, fps_den = $7, width = $8, height = $9
           where id = $1 and status = 'PROCESSING'`,
          [mediaId, keyOf('playback.mp4'), keyOf('preview.mp4'), keyOf('poster.jpg'),
            clip.durationMs, clip.fpsNum, clip.fpsDen, clip.width, clip.height],
        );
        // The clip can be used right away. Looking for effects in it comes after.
        if (saved.rowCount === 1) await addJob(client, 'ANALYZE_CLIP', mediaId);
        return saved;
      },
    };
  }

  async function makeImage(mediaId: string, original: string, folder: string): Promise<Product> {
    const image = await processImage(original, folder);
    return {
      files: [{ name: 'picture.png', path: image.file, contentType: 'image/png' }],
      save: (client, keyOf) =>
        client.query(
          `update media_assets
           set status = 'READY', error_code = null, image_key = $2, width = $3, height = $4
           where id = $1 and status = 'PROCESSING'`,
          [mediaId, keyOf('picture.png'), image.width, image.height],
        ),
    };
  }

  async function findEffects({ mediaId }: Job) {
    const { rows } = await pool.query(
      `select playback_key, width, height, fps_num, fps_den from media_assets where id = $1 and status = 'READY'`,
      [mediaId],
    );
    const clip = rows[0];
    // The owner deleted the clip while the job was waiting.
    if (!clip) return void (await queue.finish(job!, async () => undefined));

    const folder = await mkdtemp(join(tmpdir(), 'analyze-'));
    try {
      const file = join(folder, 'clip.mp4');
      await storage.downloadMedia(clip.playback_key, file, MAX_CLIP_BYTES * 2);
      const { findings, track, cards } = await analyzeClip(
        { file, width: clip.width, height: clip.height, fps: clip.fps_num / clip.fps_den },
        folder,
      );
      await queue.finish(job!, async (client) => {
        await client.query('delete from clip_findings where media_id = $1', [mediaId]);
        await client.query(
          `insert into clip_findings (media_id, type, start_ms, end_ms)
           select $1, type, start_ms, end_ms
           from unnest($2::text[], $3::integer[], $4::integer[]) as f (type, start_ms, end_ms)`,
          [mediaId, findings.map(({ type }) => type), findings.map(({ startMs }) => startMs), findings.map(({ endMs }) => endMs)],
        );
        await client.query(
          `insert into clip_tracks (media_id, frames, cards) values ($1, $2, $3)
           on conflict (media_id) do update set frames = excluded.frames, cards = excluded.cards`,
          [mediaId, JSON.stringify(track), JSON.stringify(cards)],
        );
        await client.query(`update media_assets set analysis_status = 'DONE' where id = $1`, [mediaId]);
      });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  async function deleteFiles({ mediaId }: Job) {
    await storage.deleteUploads(uploadFolder(mediaId));
    await storage.deleteMedia(clipFolder(mediaId));
    await storage.deleteMedia(imageFolder(mediaId));
    // Deleting the record also deletes its jobs, this one included. When an admin deleted the files,
    // the removed post still points at the record, so then the record stays.
    await queue.finish(job!, async (client) => {
      await client.query(
        `delete from media_assets m
         where id = $1 and status = 'REMOVED'
           and not exists (select 1 from effects e where e.clip_id = m.id)
           and not exists (select 1 from questions q where q.clip_id = m.id)`,
        [mediaId],
      );
    });
  }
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
