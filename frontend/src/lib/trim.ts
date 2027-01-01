import { MAX_SECONDS } from './uploads';

/** The part of a clip to keep, in seconds. */
export interface Range {
  start: number;
  end: number;
}

export const SHORTEST_SECONDS = 0.1;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);
const round = (seconds: number) => Math.round(seconds * 100) / 100;
const shortest = (seconds: number) => Math.min(SHORTEST_SECONDS, seconds);

/** As much as may be uploaded, from the beginning. */
export const firstRange = (seconds: number): Range => ({ start: 0, end: Math.min(seconds, MAX_SECONDS) });

/** Moves the start. The end follows when the part would get too long. */
export function moveStart({ end }: Range, to: number, seconds: number): Range {
  const start = clamp(round(to), 0, end - shortest(seconds));
  return { start, end: Math.min(end, start + MAX_SECONDS) };
}

/** Moves the end. The start follows when the part would get too long. */
export function moveEnd({ start }: Range, to: number, seconds: number): Range {
  // Not rounded at the very end, so that the last frame can always be reached.
  const end = clamp(to >= seconds - 0.005 ? seconds : round(to), start + shortest(seconds), seconds);
  return { start: Math.max(start, end - MAX_SECONDS), end };
}

/** Moves the whole part and keeps its length. */
export function shift({ start, end }: Range, by: number, seconds: number): Range {
  const moved = clamp(by, -start, seconds - end);
  return { start: start + moved, end: end + moved };
}

/** Whether nothing is cut off, so the file can go out as it is. */
export const isWhole = ({ start, end }: Range, seconds: number) => start < 0.005 && end > seconds - 0.005;
