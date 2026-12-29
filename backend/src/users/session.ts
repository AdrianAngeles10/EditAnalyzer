import connectPgSimple from 'connect-pg-simple';
import type { RequestHandler, Response } from 'express';
import session from 'express-session';
import type { Pool } from 'pg';
import { HttpError } from '../errors.ts';
import type { Account, UserRepository } from './repository.ts';

declare module 'express-session' {
  interface SessionData {
    userId: string;
  }
}

const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;

export function sessions(pool: Pool, secret: string, secureCookies: boolean): RequestHandler {
  const Store = connectPgSimple(session);
  return session({
    name: 'session',
    secret,
    store: new Store({ pool, tableName: 'sessions' }),
    resave: false,
    // Visitors who only browse never get a cookie.
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: THIRTY_DAYS },
  });
}

/**
 * Refuses changes sent from other websites, which would carry the visitor's cookie with them.
 * Browsers set this header themselves and pages cannot fake it. The SameSite cookie is the backup.
 */
export const sameSiteOnly: RequestHandler = (request, _response, next) => {
  const reading = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  const from = request.get('sec-fetch-site');
  if (!reading && from && from !== 'same-origin' && from !== 'none') {
    throw new HttpError(403, 'This request came from another website.');
  }
  next();
};

/** Loads the account on every request, so blocking someone or changing a role works at once. */
export function loadUser(users: UserRepository): RequestHandler {
  return async (request, response, next) => {
    const id = request.session.userId;
    const account = id ? await users.findById(id) : null;
    if (account && !account.blocked) response.locals.user = account;
    next();
  };
}

export const requireUser: RequestHandler = (_request, response, next) => {
  if (!response.locals.user) throw new HttpError(401, 'Log in to do this.');
  next();
};

export const requireAdmin: RequestHandler = (request, response, next) => {
  requireUser(request, response, (error) => {
    if (error) return next(error);
    if (currentUser(response).role !== 'ADMIN') throw new HttpError(403, 'Only admins can do this.');
    next();
  });
};

/** The logged-in account. Only use it behind requireUser. */
export const currentUser = (response: Response) => response.locals.user as Account;
