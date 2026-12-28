import { z } from 'zod';
import type { Difficulty, EffectType } from '../../../frontend/src/api/types.ts';

const types = ['TRANSITION', 'TEXT', 'CAMERA_MOVE', 'COLOR'] as const satisfies EffectType[];
const difficulties = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const satisfies Difficulty[];

export const slugSchema = z.string().max(120).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const filtersSchema = z.object({
  type: z.enum(types).optional(),
  software: slugSchema.optional(),
  difficulty: z.enum(difficulties).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export type EffectFilters = z.infer<typeof filtersSchema>;
