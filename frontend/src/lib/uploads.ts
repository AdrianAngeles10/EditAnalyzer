import type { Upload, UploadKind, UploadProblem, UploadStatus } from '../api/types';

export const MAX_SECONDS = 60;
export const MAX_MB: Record<UploadKind, number> = { CLIP: 200, CURVE_IMAGE: 5 };

export const STATUS_LABELS: Record<UploadStatus, string> = {
  AWAITING_UPLOAD: 'Uploading',
  QUEUED: 'Waiting to be processed',
  PROCESSING: 'Making the preview',
  READY: 'Ready',
  FAILED: 'Failed',
};

const PROBLEMS: Record<UploadProblem, string> = {
  NOT_A_VIDEO: 'This file is not a video. Export the clip as MP4, MOV or WebM.',
  NOT_A_PICTURE: 'This file is not a picture. Use a PNG, JPEG or WebP.',
  UNSUPPORTED: 'This kind of file is not supported. Export videos as H.264 in 4K or smaller.',
  TOO_LONG: 'The clip is longer than 60 seconds. Cut it down to the part you want to show.',
  TOO_BIG: 'The file is too big.',
  UNREADABLE: 'The file is damaged. Export it again.',
  TEMPORARY: 'Something went wrong on our side. The file itself may be fine.',
};

export const problemText = (problem: UploadProblem) => PROBLEMS[problem];

export const tooBig = (kind: UploadKind, file: File) =>
  file.size > MAX_MB[kind] * 1024 * 1024 ? `This file is bigger than ${MAX_MB[kind]} MB.` : null;

export const inProgress = ({ status }: Upload) => status === 'QUEUED' || status === 'PROCESSING';

export const CLIPS_KEY = ['saved', 'clips'];
