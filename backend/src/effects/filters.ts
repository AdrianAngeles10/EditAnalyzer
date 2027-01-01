import { z } from 'zod';
import type { Difficulty, EffectType } from '../../../frontend/src/api/types.ts';

export const types = ['TRANSITION', 'ONE_FRAMER', 'DISTORT', 'COLOR', 'CAMERA_MOVE', 'TEXT'] as const satisfies EffectType[];
export const difficulties = ['BEGINNER', 'INTERMEDIATE', 'ADVANCED'] as const satisfies Difficulty[];

export const slugSchema = z.string().max(120).regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const filtersSchema = z.object({
  /** What the visitor saw, in their own words. */
  q: z
    .string()
    .trim()
    .max(300)
    .refine((text) => !text.includes('\0'), 'Remove the invisible characters.') // PostgreSQL cannot store them.
    .optional(),
  type: z.enum(types).optional(),
  software: slugSchema.optional(),
  difficulty: z.enum(difficulties).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export type EffectFilters = z.infer<typeof filtersSchema>;
