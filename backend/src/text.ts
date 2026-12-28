import { z } from 'zod';

/** Text typed by a person. Leave out the second message when the field may stay empty. */
export const text = (max: number, whenEmpty?: string) =>
  z
    .string()
    .trim()
    .min(whenEmpty ? 1 : 0, whenEmpty)
    .max(max, `Use at most ${max} characters.`)
    // PostgreSQL cannot store the null character.
    .refine((value) => !value.includes('\0'), 'Remove the invisible characters.');
