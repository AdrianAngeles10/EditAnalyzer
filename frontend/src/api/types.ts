export const EFFECT_TYPES = ['TRANSITION', 'ONE_FRAMER', 'DISTORT', 'COLOR', 'CAMERA_MOVE', 'TEXT'] as const;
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

export type FindingType =
  | 'CUT'
  | 'ONE_FRAMER'
  | 'FLASH'
  | 'BLACK'
  // How the picture moves.
  | 'SHAKE'
  | 'ZOOM'
  | 'SLIDE'
  | 'SPIN'
  | 'TURN'
  | 'PAIR'
  // How it looks.
  | 'BLUR'
  | 'DIRECTIONAL_BLUR'
  | 'RADIAL_BLUR'
  | 'SPIN_BLUR'
  | 'WARP'
  | 'LUMA_KEY'
  | 'COLOR_KEY'
  | 'DISSOLVE'
  | 'DISPLACE'
  | 'RECOLOR'
  | 'BLACK_WHITE'
  | 'INVERT'
  | 'RGB_SPLIT'
  | 'MOSAIC'
  | 'BORDER';

/** Something that was recognized in a clip. */
export interface Finding {
  type: FindingType;
  startMs: number;
  endMs: number;
}

/**
 * Where the picture is in one frame, compared to where its shot rests: x and y as parts of the
 * picture's width, size (1 is unchanged), turn in radians, and 1 if this was measured or 0 if it was
 * filled in from the frames around it.
 */
export type TrackFrame = [x: number, y: number, scale: number, angle: number, measured: 0 | 1];

/** A picture that hangs in the dark like a card. */
export interface Card {
  /** x and y of the four corners from the middle, clockwise from the top left, as parts of the width. */
  corners: number[];
  /** How it is turned in 3D, or null when too little of it is in the frame to tell. */
  turn: CardTurn | null;
}

/** In the terms of After Effects: a layer at a depth of zero, seen by the standard camera. */
export interface CardTurn {
  /** From the middle, as parts of the frame's width. */
  x: number;
  y: number;
  /** The card's width as a part of the frame's width. */
  scale: number;
  /** The card's height divided by its width. */
  shape: number;
  /** Degrees. */
  rx: number;
  ry: number;
  rz: number;
}

/** How strong the effects in one frame are. What is not there was not measured. */
export interface FrameLook {
  /** From 0 for sharp to 1. */
  blur?: number;
  /** The direction of a directional blur, in degrees from the right, clockwise. */
  angle?: number;
  /** How much of a picture a key or dissolve has left, from 0 to 1. */
  left?: number;
  /** What shows where the picture is gone. */
  onto?: 'black' | 'next';
  /** How much further out the edges are than without a warp. Below 0 they are pulled in. */
  bend?: number;
  /** Sizes are parts of the frame's width for the sides and of its height for the top and bottom. */
  border?: { color: string; left: number; right: number; top: number; bottom: number };
}

/** Everything that was recognized in a clip, with one track entry for each frame. */
export interface ClipAnalysis {
  findings: Finding[];
  track: TrackFrame[];
  /** The cards in each frame. Empty where the picture fills the frame, and in black frames. */
  cards: Card[][];
  looks: FrameLook[];
}

/** NONE means that nobody has looked yet. */
export type AnalysisStatus = 'NONE' | 'WAITING' | 'DONE' | 'FAILED';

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
  /** Whether the worker has looked for effects in the clip. */
  analysis: AnalysisStatus;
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
  /** What an admin asked to change when sending the effect back. */
  reviewNote: string | null;
}

export interface OwnEffectSummary {
  id: string;
  slug: string;
  title: string;
  status: EffectStatus;
  posterUrl: string | null;
  updatedAt: string;
}

export interface QuestionCard {
  id: string;
  title: string;
  author: string;
  posterUrl: string;
  answerCount: number;
  solved: boolean;
  createdAt: string;
}

export type QuestionPage = Omit<EffectPage, 'items'> & { items: QuestionCard[] };

export interface Answer {
  id: string;
  body: string;
  author: string;
  /** Whether the logged-in person wrote it. */
  mine: boolean;
  /** Chosen as the best answer by the person who asked. */
  accepted: boolean;
  votes: number;
  /** Whether the logged-in person voted for it. */
  voted: boolean;
  createdAt: string;
  edited: boolean;
  /** The effect page that grew out of this answer, once it is published. */
  effectSlug: string | null;
  /** Whether the logged-in person may turn it into an effect page. */
  canPromote: boolean;
}

export interface QuestionDetail {
  id: string;
  title: string;
  body: string;
  author: string;
  mine: boolean;
  /** Only there for the person who asked, who needs it to edit the question. */
  clipId: string | null;
  clip: Clip;
  momentMs: number;
  createdAt: string;
  edited: boolean;
  /** The best answer comes first, then the most votes. */
  answers: Answer[];
}

export interface QuestionInput {
  title: string;
  body: string;
  clipId: string;
  momentMs: number;
}

export type PostType = 'EFFECT' | 'QUESTION' | 'ANSWER';

export type ReportReason = 'STOLEN' | 'HARMFUL' | 'SPAM' | 'OTHER';

export interface ReportInput {
  type: PostType;
  /** The address name of an effect, or the ID of a question or answer. */
  post: string;
  reason: ReportReason;
  details: string;
  /** Optional. Empty when the person does not want an answer. */
  contactEmail: string;
}

/** A post with open reports, as admins see it. */
export interface ReportedPost {
  type: PostType;
  id: string;
  text: string;
  /** Where the post can be seen on the site. */
  path: string;
  author: string | null;
  canBlockAuthor: boolean;
  posterUrl: string | null;
  reports: {
    id: string;
    reason: ReportReason;
    details: string;
    reporter: string | null;
    contactEmail: string | null;
    createdAt: string;
  }[];
}

export interface RemovedPost {
  type: PostType;
  id: string;
  text: string;
  author: string | null;
  admin: string | null;
  reason: string;
  removedAt: string | null;
  /** False once the clip was deleted for good. */
  canRestore: boolean;
}

export interface PendingEffect {
  id: string;
  title: string;
  author: string | null;
  posterUrl: string | null;
  /** Whether it was public before and is back because its author changed it. */
  wasPublic: boolean;
  updatedAt: string;
}

export interface ReviewedEffect {
  effect: EffectDetail;
  /** Sent back when publishing, to be sure that nothing changed since. */
  version: string;
}
