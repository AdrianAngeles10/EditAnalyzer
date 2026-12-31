import type { ClipProcessor } from '../../media/process-clip.ts';
import { MAX_CLIP_BYTES } from '../../media/rules.ts';
import { clipFolder } from '../../media/storage.ts';
import type { JobHandler } from '../handler.ts';
import { addJob } from '../queue.ts';
import { processUpload, uploadFailed, type Product } from './process-upload.ts';

export const processClipJob: JobHandler = {
  run: (context) =>
    processUpload(context, {
      publicFolder: clipFolder(context.job.mediaId),
      maxBytes: MAX_CLIP_BYTES,
      make: (...files) => makeClip(context.processClip, ...files),
    }),
  giveUp: uploadFailed,
};

async function makeClip(
  processClip: ClipProcessor,
  mediaId: string,
  original: string,
  folder: string,
): Promise<Product> {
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
