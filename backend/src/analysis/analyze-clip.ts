import type { ClipAnalysis } from '../../../frontend/src/api/types.ts';
import { analyze } from './detect.ts';
import { readFrames } from './frames.ts';

export type ClipAnalyzer = (
  clip: { file: string; width: number; height: number; fps: number },
  folder: string,
) => Promise<ClipAnalysis>;

/**
 * Recognizes effects by measuring how the picture changes and moves from frame to frame.
 * It can say what happens and when, but not which software or settings were used.
 */
export const analyzeClip: ClipAnalyzer = async (clip, folder) => analyze(await readFrames(clip, folder));
