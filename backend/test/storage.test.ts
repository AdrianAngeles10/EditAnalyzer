import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { createStorage, type Storage } from '../src/media/storage.ts';

let storage: Storage;
let folder: string;

beforeAll(async () => {
  storage = createStorage({
    endpoint: inject('storageEndpoint'),
    region: 'auto',
    accessKeyId: 'local',
    secretAccessKey: 'local-only-secret',
    uploadBucket: 'uploads',
    mediaBucket: 'media',
  });
  await storage.createBuckets();
  folder = await mkdtemp(join(tmpdir(), 'storage-test-'));
});

afterAll(() => rm(folder, { recursive: true }));

const address = (path: string) => `${inject('storageEndpoint')}/${path}`;

it('accepts an upload of exactly the promised size', async () => {
  await storage.deleteUploads('size'); // In case your own storage still has it from an earlier run.
  const link = await storage.uploadLink('size/original', 5);
  expect((await fetch(link, { method: 'PUT', body: 'too long' })).status).toBe(403);
  expect(await storage.uploadSize('size/original')).toBeNull();
  expect((await fetch(link, { method: 'PUT', body: 'right' })).status).toBe(200);
  expect(await storage.uploadSize('size/original')).toBe(5);
});

it('refuses a link that was changed to point somewhere else', async () => {
  const link = await storage.uploadLink('mine/original', 5);
  const response = await fetch(link.replace('mine/', 'yours/'), { method: 'PUT', body: 'right' });
  expect(response.status).toBe(403);
});

it('keeps originals private and makes published files public but read-only', async () => {
  await fetch(await storage.uploadLink('private/original', 6), { method: 'PUT', body: 'secret' });
  expect((await fetch(address('uploads/private/original'))).status).toBe(403);

  const file = join(folder, 'preview.mp4');
  await writeFile(file, 'preview');
  await storage.publish('clips/public/preview.mp4', file, 'video/mp4');
  const response = await fetch(address('media/clips/public/preview.mp4'));
  expect(await response.text()).toBe('preview');
  expect(response.headers.get('content-type')).toBe('video/mp4');
  expect((await fetch(address('media/clips/public/preview.mp4'), { method: 'PUT', body: 'x' })).status).toBe(403);
});

it('downloads an original, but stops when it is bigger than allowed', async () => {
  await fetch(await storage.uploadLink('down/original', 10), { method: 'PUT', body: '0123456789' });
  const file = join(folder, 'original');
  await storage.downloadUpload('down/original', file, 10);
  expect(await readFile(file, 'utf8')).toBe('0123456789');
  await expect(storage.downloadUpload('down/original', file, 9)).rejects.toMatchObject({ problem: 'TOO_BIG' });
});

it('deletes one folder and leaves its neighbors', async () => {
  for (const key of ['a/original', 'ab/original']) {
    await fetch(await storage.uploadLink(key, 1), { method: 'PUT', body: 'x' });
  }
  await storage.deleteUploads('a');
  expect(await storage.uploadSize('a/original')).toBeNull();
  expect(await storage.uploadSize('ab/original')).toBe(1);
  await storage.deleteUploads('a');
});
