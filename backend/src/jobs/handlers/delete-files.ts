import { clipFolder, imageFolder, uploadFolder } from '../../media/storage.ts';
import type { JobContext, JobHandler } from '../handler.ts';

export const deleteFilesJob: JobHandler = {
  run: deleteFiles,
  // Nothing to tell anyone. The post is hidden either way.
  giveUp: async () => undefined,
};

async function deleteFiles({ job, queue, storage }: JobContext) {
  const { mediaId } = job;
  await storage.deleteUploads(uploadFolder(mediaId));
  await storage.deleteMedia(clipFolder(mediaId));
  await storage.deleteMedia(imageFolder(mediaId));
  // Deleting the record also deletes its jobs, this one included. When an admin deleted the files,
  // the removed post still points at the record, so then the record stays.
  await queue.finish(job, async (client) => {
    await client.query(
      `delete from media_assets m
       where id = $1 and status = 'REMOVED'
         and not exists (select 1 from effects e where e.clip_id = m.id)
         and not exists (select 1 from questions q where q.clip_id = m.id)`,
      [mediaId],
    );
  });
}
