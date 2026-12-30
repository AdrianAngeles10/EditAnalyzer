import { setTimeout as sleep } from 'node:timers/promises';
import { analyzeClip } from './analysis/analyze-clip.ts';
import { loadConfig } from './config.ts';
import { createPool } from './db/pool.ts';
import { removeAbandonedUploads, runNextJob } from './jobs/run.ts';
import { processClip } from './media/process-clip.ts';
import { processImage } from './media/process-image.ts';
import { createStorage } from './media/storage.ts';

const IDLE_MS = 1000;
const AFTER_ERROR_MS = 5000;
const HOUR_MS = 60 * 60 * 1000;

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const storage = createStorage(config.storage);
const log = (message: string) => console.log(new Date().toISOString(), message);

const stopping = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stopping.abort());

let bucketsReady = !config.createBuckets;
let lastSweep = 0;
log('Worker started');

while (!stopping.signal.aborted) {
  let wait = 0;
  try {
    if (!bucketsReady) {
      await storage.createBuckets();
      bucketsReady = true;
      log('Storage is ready');
    }
    if (Date.now() - lastSweep > HOUR_MS) {
      await removeAbandonedUploads(pool);
      lastSweep = Date.now();
    }
    if (!(await runNextJob({ pool, storage, processClip, processImage, analyzeClip, log }))) wait = IDLE_MS;
  } catch (error) {
    // For example the database is restarting, or its tables do not exist yet.
    log(`Waiting: ${error instanceof Error ? error.message || error.name : error}`);
    wait = AFTER_ERROR_MS;
  }
  if (wait) await sleep(wait, undefined, { signal: stopping.signal }).catch(() => undefined);
}

log('Worker stopped');
await pool.end();
