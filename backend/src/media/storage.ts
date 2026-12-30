import { createReadStream, createWriteStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  NotFound,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { FileError } from './rules.ts';

export interface StorageConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Private. Holds the files exactly as they were uploaded. */
  uploadBucket: string;
  /** Public. Only holds files that we encoded ourselves. */
  mediaBucket: string;
}

const UPLOAD_LINK_SECONDS = 10 * 60;

export function createStorage(config: StorageConfig) {
  const client = new S3Client({
    endpoint: config.endpoint,
    region: config.region,
    credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    forcePathStyle: true,
    // The newer checksums are an Amazon extra that other S3-compatible stores may not know.
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });

  async function deleteFolder(bucket: string, prefix: string) {
    for (;;) {
      const { Contents = [] } = await client.send(
        new ListObjectsV2Command({ Bucket: bucket, Prefix: `${prefix}/` }),
      );
      if (Contents.length === 0) return;
      const { Errors = [] } = await client.send(
        new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: Contents.map(({ Key }) => ({ Key })) } }),
      );
      if (Errors.length) throw new Error(`Could not delete ${Errors[0]!.Key}: ${Errors[0]!.Message}`);
    }
  }

  async function download(bucket: string, key: string, file: string, maxBytes: number) {
    const { Body } = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    let received = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        received += chunk.length;
        if (received > maxBytes) done(new FileError('TOO_BIG', `more than ${maxBytes} bytes`));
        else done(null, chunk);
      },
    });
    await pipeline(Body as Readable, limit, createWriteStream(file));
  }

  return {
    /** A link that accepts one file of exactly this size, straight from the browser. */
    uploadLink: (key: string, sizeBytes: number) =>
      getSignedUrl(
        client,
        new PutObjectCommand({ Bucket: config.uploadBucket, Key: key, ContentLength: sizeBytes }),
        { expiresIn: UPLOAD_LINK_SECONDS },
      ),

    /** The size of an uploaded file, or null when it never arrived. */
    async uploadSize(key: string): Promise<number | null> {
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: config.uploadBucket, Key: key }));
        return head.ContentLength ?? null;
      } catch (error) {
        if (error instanceof NotFound) return null;
        throw error;
      }
    },

    downloadUpload: (key: string, file: string, maxBytes: number) =>
      download(config.uploadBucket, key, file, maxBytes),

    downloadMedia: (key: string, file: string, maxBytes: number) => download(config.mediaBucket, key, file, maxBytes),

    async publish(key: string, file: string, contentType: string) {
      await client.send(
        new PutObjectCommand({
          Bucket: config.mediaBucket,
          Key: key,
          Body: createReadStream(file),
          ContentLength: (await stat(file)).size,
          ContentType: contentType,
          // Every version gets its own address, so browsers may keep it.
          CacheControl: 'public, max-age=86400',
        }),
      );
    },

    deleteUploads: (prefix: string) => deleteFolder(config.uploadBucket, prefix),
    deleteMedia: (prefix: string) => deleteFolder(config.mediaBucket, prefix),

    /** For local development. In production the buckets are made by hand, with their access rules. */
    async createBuckets() {
      for (const Bucket of [config.uploadBucket, config.mediaBucket]) {
        try {
          await client.send(new CreateBucketCommand({ Bucket }));
        } catch (error) {
          const name = error instanceof Error ? error.name : '';
          if (name !== 'BucketAlreadyExists' && name !== 'BucketAlreadyOwnedByYou') throw error;
        }
      }
    },
  };
}

export type Storage = ReturnType<typeof createStorage>;

/** Everything of one upload sits under its ID, so it can be found and deleted as a whole. */
export const uploadFolder = (mediaId: string) => mediaId;
export const uploadKey = (mediaId: string) => `${uploadFolder(mediaId)}/original`;
export const clipFolder = (mediaId: string) => `clips/${mediaId}`;
export const imageFolder = (mediaId: string) => `images/${mediaId}`;
