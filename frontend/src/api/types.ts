export const EFFECT_TYPES = ['TRANSITION', 'TEXT', 'CAMERA_MOVE', 'COLOR'] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

export const DIFFICULTIES = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export interface Software {
  slug: string;
  name: string;
}

export interface EffectCard {
  slug: string;
  title: string;
  type: EffectType;
  placeholder: boolean;
  previewUrl: string;
  posterUrl: string;
  software: (Software & { difficulty: Difficulty })[];
}

export interface EffectPage {
  items: EffectCard[];
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface User {
  username: string;
  role: 'USER' | 'ADMIN';
}

/** Whether the logged-in person saved an effect and marked it as tried. */
export interface SavedState {
  saved: boolean;
  tried: boolean;
}

export type SavedPage = Omit<EffectPage, 'items'> & {
  items: (EffectCard & { tried: boolean })[];
};

export type UploadStatus = 'AWAITING_UPLOAD' | 'QUEUED' | 'PROCESSING' | 'READY' | 'FAILED';

export type UploadProblem =
  | 'NOT_A_VIDEO'
  | 'NOT_A_PICTURE'
  | 'UNSUPPORTED'
  | 'TOO_LONG'
  | 'TOO_BIG'
  | 'UNREADABLE'
  /** Something on our side went wrong. The only problem where trying again can help. */
  | 'TEMPORARY';

export type UploadKind = 'CLIP' | 'CURVE_IMAGE';

export interface Upload {
  id: string;
  kind: UploadKind;
  status: UploadStatus;
  fileName: string;
  problem: UploadProblem | null;
  createdAt: string;
  /** Only there once a clip is ready. */
  clip: (Clip & { previewUrl: string }) | null;
  /** Only there once a picture is ready. */
  imageUrl: string | null;
}

export interface StartedUpload {
  upload: Upload;
  /** Accepts one PUT of the file, for ten minutes. */
  uploadUrl: string;
}

export interface Clip {
  playbackUrl: string;
  posterUrl: string;
  durationMs: number;
  fpsNum: number;
  fpsDen: number;
  width: number;
  height: number;
}

export interface Step {
  position: number;
  title: string;
  body: string;
  startMs: number;
  endMs: number;
  settings: { name: string; value: string }[];
}

export interface Breakdown {
  software: Software;
  difficulty: Difficulty;
  curveImageUrl: string | null;
  steps: Step[];
}

export interface EffectDetail {
  slug: string;
  title: string;
  summary: string;
  type: EffectType;
  placeholder: boolean;
  /** Username of the person who wrote it. Null for placeholders. */
  author: string | null;
  otherNames: string[];
  clip: Clip;
  breakdowns: Breakdown[];
}

export type EffectStatus = 'DRAFT' | 'IN_REVIEW' | 'PUBLISHED' | 'REMOVED';

export interface DraftStep {
  title: string;
  body: string;
  startMs: number;
  endMs: number;
  settings: { name: string; value: string }[];
}

export interface DraftBreakdown {
  /** Slug of the software. */
  software: string;
  difficulty: Difficulty;
  curveImageId: string | null;
  steps: DraftStep[];
}

/** What an author fills in. Saving always sends the whole effect. */
export interface EffectDraft {
  title: string;
  summary: string;
  type: EffectType;
  otherNames: string[];
  clipId: string | null;
  breakdowns: DraftBreakdown[];
}

/** One of the author's own effects, as opened in the form. */
export interface OwnEffect extends EffectDraft {
  id: string;
  slug: string;
  status: EffectStatus;
}

export interface OwnEffectSummary {
  id: string;
  slug: string;
  title: string;
  status: EffectStatus;
  posterUrl: string | null;
  updatedAt: string;
}
