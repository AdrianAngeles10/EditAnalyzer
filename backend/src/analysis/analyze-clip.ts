import { Worker } from 'node:worker_threads';
import type { ClipAnalysis } from '../../../frontend/src/api/types.ts';

export type ClipAnalyzer = (
  clip: { file: string; width: number; height: number; fps: number },
  folder: string,
) => Promise<ClipAnalysis>;

const MAX_MINUTES = 15;

/**
 * Recognizes effects by measuring how the picture changes and moves from frame to frame.
 * It can say what happens and when, but not which software or settings were used.
 *
 * A long clip keeps the processor busy for a minute or more. In a thread of its own that does not keep
 * the worker from telling the queue that it is still at it.
 */
export const analyzeClip: ClipAnalyzer = (clip, folder) =>
  new Promise((resolve, reject) => {
    const thread = new Worker(new URL('./analyze-thread.ts', import.meta.url), { workerData: { clip, folder } });
    const timer = setTimeout(() => {
      reject(new Error(`Looking for effects took longer than ${MAX_MINUTES} minutes.`));
      void thread.terminate();
    }, MAX_MINUTES * 60_000);
    thread.once('message', resolve);
    thread.once('error', reject);
    thread.once('exit', (code) => {
      clearTimeout(timer);
      // Does nothing when there already was an answer.
      reject(new Error(`Looking for effects stopped with code ${code}.`));
    });
  });
