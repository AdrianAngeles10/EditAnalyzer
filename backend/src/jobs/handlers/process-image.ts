import type { ImageProcessor } from '../../media/process-image.ts';
import { MAX_IMAGE_BYTES } from '../../media/rules.ts';
import { imageFolder } from '../../media/storage.ts';
import type { JobHandler } from '../handler.ts';
import { processUpload, uploadFailed, type Product } from './process-upload.ts';

export const processImageJob: JobHandler = {
  run: (context) =>
    processUpload(context, {
      publicFolder: imageFolder(context.job.mediaId),
      maxBytes: MAX_IMAGE_BYTES,
      make: (...files) => makeImage(context.processImage, ...files),
    }),
  giveUp: uploadFailed,
};

async function makeImage(
  processImage: ImageProcessor,
  mediaId: string,
  original: string,
  folder: string,
): Promise<Product> {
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
