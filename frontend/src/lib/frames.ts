import type { Clip, Step } from '../api/types';

type Timing = Pick<Clip, 'durationMs' | 'fpsNum' | 'fpsDen'>;

// Browsers report times that can sit a hair before the frame they belong to.
const ROUNDING_SLACK = 0.01;

const framesPerSecond = (clip: Timing) => clip.fpsNum / clip.fpsDen;

export function frameCount(clip: Timing): number {
  return Math.max(1, Math.round((clip.durationMs / 1000) * framesPerSecond(clip)));
}

export function clampFrame(clip: Timing, frame: number): number {
  return Math.min(Math.max(frame, 0), frameCount(clip) - 1);
}

export function frameAt(clip: Timing, seconds: number): number {
  return clampFrame(clip, Math.floor(seconds * framesPerSecond(clip) + ROUNDING_SLACK));
}

/**
 * The time to seek to in order to show a frame. It aims for the middle of the frame, because
 * a time exactly on the boundary may show either neighbor depending on rounding.
 */
export function seekTime(clip: Timing, frame: number): number {
  return (clampFrame(clip, frame) + 0.5) / framesPerSecond(clip);
}

/** First and last frame of a step. The end time itself belongs to the next step. */
export function stepFrames(clip: Timing, step: Pick<Step, 'startMs' | 'endMs'>) {
  const fps = framesPerSecond(clip);
  const first = clampFrame(clip, Math.ceil((step.startMs / 1000) * fps - ROUNDING_SLACK));
  const last = clampFrame(clip, Math.ceil((step.endMs / 1000) * fps - ROUNDING_SLACK) - 1);
  return { first, last: Math.max(first, last) };
}

/**
 * The time where a frame begins, as whole milliseconds for storing. Rounded down, because rounding
 * up could land behind the frame and push a step to the next one.
 */
export function frameStartMs(clip: Timing, frame: number): number {
  return Math.min(Math.floor((frame * 1000) / framesPerSecond(clip)), clip.durationMs);
}

/** The frame that a time stored by frameStartMs stands for. */
export const frameOfMs = (clip: Timing, ms: number) => stepFrames(clip, { startMs: ms, endMs: ms + 1 }).first;

export function formatTime(ms: number): string {
  return `${(ms / 1000).toFixed(2)}s`;
}
