import { rateLimit } from 'express-rate-limit';
import { HttpError } from './errors.ts';
import { currentUser } from './users/session.ts';

/**
 * Counts per person, not per address, so people who share a connection do not block each other.
 * Only use it behind requireUser.
 */
export const limitPerUser = (perHour: number, message: string) =>
  rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: perHour,
    keyGenerator: (_request, response) => currentUser(response).id,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => {
      throw new HttpError(429, `${message} Wait up to an hour and try again.`);
    },
  });
