import type { Difficulty, EffectStatus, EffectType } from '../api/types';

export const TYPE_LABELS: Record<EffectType, string> = {
  TRANSITION: 'Transition',
  TEXT: 'Text',
  CAMERA_MOVE: 'Camera move',
  COLOR: 'Color',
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
