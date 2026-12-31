import { MAX_MB, MAX_SECONDS } from './uploads';

/** What the browser can tell about a file before sending it. */
export interface ChosenClip {
  name: string;
  bytes: number;
  type: string;
  /** Null when the browser cannot read the file. The server checks it anyway. */
  seconds: number | null;
}

/** Says what is wrong with a clip, or null when this rule has nothing against it. */
export type ClipRule = (clip: ChosenClip) => string | null;

const isVideo: ClipRule = ({ type, name }) =>
  type && !type.startsWith('video/') ? `${name} is not a video. Export the clip as MP4, MOV or WebM.` : null;

const isSmallEnough: ClipRule = ({ bytes }) =>
  bytes > MAX_MB.CLIP * 1024 * 1024
    ? `This file is bigger than ${MAX_MB.CLIP} MB. Export it with a lower bitrate or cut it shorter.`
    : null;

const isShortEnough: ClipRule = ({ seconds }) =>
  // A little more is fine, because editing programs often export a hair over the length.
  seconds !== null && seconds > MAX_SECONDS + 0.1
    ? `This clip is ${Math.round(seconds)} seconds long. Cut it down to ${MAX_SECONDS} seconds or less.`
    : null;

/** A new check only has to be added here. */
const RULES: ClipRule[] = [isVideo, isSmallEnough, isShortEnough];

export function checkClip(clip: ChosenClip, rules: ClipRule[] = RULES): string | null {
  for (const rule of rules) {
    const problem = rule(clip);
    if (problem) return problem;
  }
  return null;
}

const PATIENCE_MS = 4000;

/** Reads the length without uploading anything. */
export function readSeconds(file: File): Promise<number | null> {
  // Missing in browsers without a screen, such as the one the tests use.
  if (typeof URL.createObjectURL !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    const address = URL.createObjectURL(file);
    const done = (seconds: number | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(address);
      resolve(seconds !== null && Number.isFinite(seconds) ? seconds : null);
    };
    const timer = setTimeout(() => done(null), PATIENCE_MS);
    video.preload = 'metadata';
    video.onloadedmetadata = () => done(video.duration);
    video.onerror = () => done(null);
    video.src = address;
  });
}
