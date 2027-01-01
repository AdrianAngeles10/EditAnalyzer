import type { Difficulty, EffectStatus, EffectType, PostType, ReportReason } from '../api/types';

export const TYPE_LABELS: Record<EffectType, string> = {
  TRANSITION: 'Transition',
  TEXT: 'Text',
  CAMERA_MOVE: 'Camera move',
  COLOR: 'Color',
  DISTORT: 'Distortion',
  ONE_FRAMER: 'One-framer',
};

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  BEGINNER: 'Beginner',
  INTERMEDIATE: 'Intermediate',
  ADVANCED: 'Advanced',
};

export const EFFECT_STATUS_LABELS: Record<EffectStatus, string> = {
  DRAFT: 'Draft',
  IN_REVIEW: 'Waiting for review',
  PUBLISHED: 'Published',
  REMOVED: 'Removed by an admin',
};

export const REASON_LABELS: Record<ReportReason, string> = {
  STOLEN: 'It is my work, shared without permission',
  HARMFUL: 'It is harmful or offensive',
  SPAM: 'It is spam',
  OTHER: 'Something else',
};

export const POST_LABELS: Record<PostType, string> = {
  EFFECT: 'Effect',
  QUESTION: 'Question',
  ANSWER: 'Answer',
};
