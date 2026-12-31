import { parentPort, workerData } from 'node:worker_threads';
import { analyze } from './detect.ts';
import { readFrames } from './frames.ts';

// Runs in a thread of its own, see analyze-clip.ts.
const { clip, folder } = workerData as { clip: Parameters<typeof readFrames>[0]; folder: string };
parentPort!.postMessage(analyze(await readFrames(clip, folder)));
