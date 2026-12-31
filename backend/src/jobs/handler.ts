import type { Pool, PoolClient } from 'pg';
import type { ClipAnalyzer } from '../analysis/analyze-clip.ts';
import type { ClipProcessor } from '../media/process-clip.ts';
import type { ImageProcessor } from '../media/process-image.ts';
import type { FileProblem } from '../media/rules.ts';
import type { Storage } from '../media/storage.ts';
import type { createQueue, Job } from './queue.ts';

export type WorkerStorage = Pick<Storage, 'downloadUpload' | 'downloadMedia' | 'publish' | 'deleteUploads' | 'deleteMedia'>;

export interface JobTools {
  pool: Pool;
  storage: WorkerStorage;
  processClip: ClipProcessor;
  processImage: ImageProcessor;
  analyzeClip: ClipAnalyzer;
  log?: (message: string) => void;
}

/** What a job gets to work with. */
export interface JobContext extends Required<JobTools> {
  job: Job;
  queue: ReturnType<typeof createQueue>;
}

/** One kind of job. The queue runs any of them the same way, see run.ts. */
export interface JobHandler {
  /** Does the work and ends the job through the queue. Throwing means it did not work this time. */
  run: (context: JobContext) => Promise<void>;
  /** Records in the database that nobody will try again. */
  giveUp: (client: PoolClient, mediaId: string, problem: FileProblem | null) => Promise<void>;
}
