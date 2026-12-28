import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

/** An error whose message is safe to show to the visitor. */
export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Express recognizes an error handler by its four parameters, so all four must stay.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const handleErrors: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof ZodError) {
    const fields = error.issues.map(({ path, message }) => ({ field: path.join('.'), message }));
    response.status(400).json({ message: 'The request is not valid.', fields });
  } else if (error instanceof HttpError) {
    response.status(error.status).json({ message: error.message });
  } else if (error instanceof URIError) {
    response.status(400).json({ message: 'The address is not valid.' });
  } else {
    // The details go to the log, never to the visitor.
    console.error(error);
    response.status(500).json({ message: 'Something went wrong on the server.' });
  }
};
