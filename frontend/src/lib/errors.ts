import { ApiError } from '../api/client';

/** The server's own message where there is one, and otherwise the most likely reason. */
export const errorText = (error: unknown) =>
  error instanceof ApiError ? error.message : 'The server could not be reached. Check your connection and try again.';
