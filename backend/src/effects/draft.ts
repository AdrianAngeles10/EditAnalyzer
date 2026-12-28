import { z } from 'zod';
import type { EffectDraft } from '../../../frontend/src/api/types.ts';
import type { FieldError } from '../errors.ts';
import { difficulties, slugSchema, types } from './filters.ts';

// PostgreSQL cannot store the null character.
const text = (max: number, empty: string) =>
  z
    .string()
    .trim()
    .min(1, empty)
    .max(max, `Use at most ${max} characters.`)
    .refine((value) => !value.includes('\0'), 'Remove the invisible characters.');

const stepSchema = z
  .object({
    title: text(120, 'Give the step a title.'),
    body: text(2000, 'Say what to do in this step.'),
    startMs: z.int().min(0),
    endMs: z.int().min(0),
    settings: z
      .array(z.object({ name: text(80, 'Name the setting.'), value: text(200, 'Give the setting a value.') }))
      .max(15, 'Use at most 15 settings for a step.'),
  })
  .refine((step) => step.endMs > step.startMs, { path: ['endMs'], message: 'The step must end after it starts.' });

const unique = (values: string[]) => new Set(values.map((value) => value.toLowerCase())).size === values.length;

/** What must be right to save a draft. Sending it for review needs more, see missingForReview. */
export const draftSchema: z.ZodType<EffectDraft> = z.object({
  title: text(120, 'Give the effect a name.'),
  summary: text(500, 'Describe what you see on screen.'),
  type: z.enum(types),
  otherNames: z
    .array(text(80, 'Remove the empty name.'))
    .max(10, 'Use at most 10 other names.')
    .refine(unique, 'The same name is there twice.'),
  clipId: z.uuid().nullable(),
  breakdowns: z
    .array(
      z.object({
        software: slugSchema,
        difficulty: z.enum(difficulties),
        curveImageId: z.uuid().nullable(),
        steps: z.array(stepSchema).max(20, 'Use at most 20 steps.'),
      }),
    )
    .max(10)
    .refine((list) => unique(list.map(({ software }) => software)), 'The same software is there twice.'),
});

export function missingForReview(draft: EffectDraft): FieldError[] {
  const missing: FieldError[] = [];
  if (!draft.clipId) missing.push({ field: 'clipId', message: 'Choose a clip that shows the effect.' });
  if (draft.breakdowns.length === 0) missing.push({ field: 'breakdowns', message: 'Add at least one software.' });
  draft.breakdowns.forEach(({ steps }, index) => {
    if (steps.length === 0) missing.push({ field: `breakdowns.${index}.steps`, message: 'Add at least one step.' });
  });
  return missing;
}

export function toSlug(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '');
  // For titles without any Latin letters.
  return slug || 'effect';
}
