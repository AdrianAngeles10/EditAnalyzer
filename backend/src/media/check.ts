import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadConfig } from '../config.ts';
import { createPool } from '../db/pool.ts';
import { createMediaRepository } from './repository.ts';
import { createStorage, uploadKey } from './storage.ts';

// Sends one placeholder clip through the real storage, queue and worker, then cleans up.
// Usage: npm run upload:check

const WAIT_SECONDS = 90;

const config = loadConfig();
if (config.production) throw new Error('This check is for development only.');
const pool = createPool(config.databaseUrl);
const media = createMediaRepository(pool, `${config.storage.endpoint}/${config.storage.mediaBucket}`);
const storage = createStorage(config.storage);

const { rows } = await pool.query<{ id: string }>(
  `insert into users (email, username, password_hash) values ('upload-check@example.com', 'upload-check', 'none')
   on conflict (lower(email)) do update set username = excluded.username
   returning id`,
);
const ownerId = rows[0]!.id;

try {
  const file = await readFile(
    new URL('../../../frontend/public/media/placeholder/pixel-block-transition.mp4', import.meta.url),
  );
  const { id } = await media.start(ownerId, 'check.mp4', file.length);
  const link = await storage.uploadLink(uploadKey(id), file.length);
  const sent = await fetch(link, { method: 'PUT', body: file });
  if (!sent.ok) throw new Error(`Storage refused the upload with status ${sent.status}`);
  await media.queue(ownerId, id, 'AWAITING_UPLOAD');

  let clip = await media.find(ownerId, id);
  for (let waited = 0; clip && !['READY', 'FAILED'].includes(clip.status); waited++) {
    if (waited === WAIT_SECONDS) throw new Error(`Still ${clip.status} after ${WAIT_SECONDS} seconds. Is the worker running?`);
    await sleep(1000);
    clip = await media.find(ownerId, id);
  }
  if (!clip?.preview) throw new Error(`The clip failed: ${clip?.problem}`);

  for (const url of Object.values(clip.preview)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} answered with status ${response.status}`);
  }
  await media.remove(ownerId, id);
  console.log('Uploading, processing and viewing a clip all work.');
} finally {
  await pool.end();
}
