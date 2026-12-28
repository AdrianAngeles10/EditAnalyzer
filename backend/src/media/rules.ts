export const MAX_CLIP_BYTES = 50 * 1024 * 1024;
export const MAX_CLIP_SECONDS = 15;
/** Editing programs often export a hair over the length that was asked for. */
export const CLIP_SECONDS_SLACK = 0.1;

/** Problems with the file itself. Trying again would end the same way. */
export const CLIP_PROBLEMS = ['NOT_A_VIDEO', 'UNSUPPORTED', 'TOO_LONG', 'TOO_BIG', 'UNREADABLE'] as const;
export type ClipProblem = (typeof CLIP_PROBLEMS)[number];

export class ClipError extends Error {
  readonly problem: ClipProblem;

  constructor(problem: ClipProblem, detail: string) {
    super(`${problem}: ${detail}`);
    this.problem = problem;
  }
}
