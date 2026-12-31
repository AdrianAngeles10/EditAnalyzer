import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PoolClient } from 'pg';
import { uploadFolder, uploadKey } from '../../media/storage.ts';
import type { JobContext, JobHandler } from '../handler.ts';

/** What processing one upload produced: files to publish, and how to record them. */
export interface Product {
  files: { name: string; path: string; contentType: string }[];
  /** Runs once every file is published. Must only touch a record that is still being processed. */
  save: (client: PoolClient, keyOf: (name: string) => string) => Promise<{ rowCount: number | null }>;
}

interface Recipe {
  publicFolder: string;
  maxBytes: number;
  make: (mediaId: string, original: string, folder: string) => Promise<Product>;
}

/** Turns an uploaded original into files that anyone may see. Clips and pictures only differ in the recipe. */
export async function processUpload(
  { job, queue, pool, storage, log }: JobContext,
  { publicFolder, maxBytes, make }: Recipe,
) {
  const { mediaId, lock } = job;
  const { rowCount } = await pool.query(
    `update media_assets set status = 'PROCESSING' where id = $1 and status in ('QUEUED', 'PROCESSING')`,
    [mediaId],
  );
  // The owner deleted the upload while the job was waiting.
  if (rowCount === 0) return void (await queue.finish(job, async () => undefined));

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
    await queue.finish(job, async (client) => {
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

export const uploadFailed: JobHandler['giveUp'] = async (client, mediaId, problem) => {
  await client.query(
    `update media_assets set status = 'FAILED', error_code = $2 where id = $1 and status <> 'REMOVED'`,
    [mediaId, problem ?? 'TEMPORARY'],
  );
};
