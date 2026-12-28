import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';

export interface FieldError {
  field: string;
  message: string;
}

/** An error whose message is safe to show to the visitor. */
export class HttpError extends Error {
  readonly status: number;
  readonly fields: FieldError[] | undefined;

  constructor(status: number, message: string, fields?: FieldError[]) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

// Express recognizes an error handler by its four parameters, so all four must stay.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export const handleErrors: ErrorRequestHandler = (error, _request, response, _next) => {
  if (error instanceof ZodError) {
    const fields = error.issues.map(({ path, message }) => ({ field: path.join('.'), message }));
    response.status(400).json({ message: 'The request is not valid.', fields });
  } else if (error instanceof HttpError) {
    response.status(error.status).json({ message: error.message, fields: error.fields });
  } else if (error?.type === 'entity.too.large') {
    response.status(413).json({ message: 'The request is too big.' });
  } else if (error instanceof SyntaxError && 'body' in error) {
    response.status(400).json({ message: 'The request is not valid JSON.' });
  } else if (error instanceof URIError) {
    response.status(400).json({ message: 'The address is not valid.' });
  } else {
    // The details go to the log, never to the visitor.
    console.error(error);
    response.status(500).json({ message: 'Something went wrong on the server.' });
  }
};
