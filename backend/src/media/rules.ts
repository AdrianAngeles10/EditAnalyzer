export const MAX_CLIP_BYTES = 200 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_CLIP_SECONDS = 60;
/** Editing programs often export a hair over the length that was asked for. */
export const CLIP_SECONDS_SLACK = 0.1;

/** Problems with the file itself. Trying again would end the same way. */
export type FileProblem = 'NOT_A_VIDEO' | 'NOT_A_PICTURE' | 'UNSUPPORTED' | 'TOO_LONG' | 'TOO_BIG' | 'UNREADABLE';

export class FileError extends Error {
  readonly problem: FileProblem;

  constructor(problem: FileProblem, detail: string) {
    super(`${problem}: ${detail}`);
    this.problem = problem;
  }
}
