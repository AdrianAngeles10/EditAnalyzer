import { promisify } from 'node:util';
import { Router, type Request } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import type { User } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';
import { hashPassword, verifyPassword } from './password.ts';
import type { Account, UserRepository } from './repository.ts';

const registerSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter an email address, such as sam@example.com.')),
  username: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{3,30}$/, 'Use 3 to 30 letters, numbers, dashes or underscores.'),
  password: z.string().min(10, 'Use at least 10 characters.').max(200, 'Use at most 200 characters.'),
});

const loginSchema = z.object({
  email: z.string().trim().max(254),
  password: z.string().max(200),
});

export interface AuthLimits {
  /** Failed logins per address in 15 minutes. */
  failedLogins: number;
  /** New accounts per address in an hour. */
  registrations: number;
}

const toUser = ({ username, role }: Account): User => ({ username, role });

/** A new session ID at login, so an ID someone knew from before is worthless. */
async function logIn(request: Request, account: Account) {
  await promisify(request.session.regenerate.bind(request.session))();
  request.session.userId = account.id;
  await promisify(request.session.save.bind(request.session))();
}

const limit = (minutes: number, max: number, onlyFailures: boolean) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit: max,
    skipSuccessfulRequests: onlyFailures,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: () => {
      throw new HttpError(429, `Too many attempts. Wait up to ${minutes} minutes and try again.`);
    },
  });

export function authRoutes(users: UserRepository, limits: AuthLimits) {
  const router = Router();
  // Checked when the email is unknown, so the answer takes as long as for a real account.
  const decoy = hashPassword('no account has this password');

  router.get('/me', (_request, response) => {
    const account = response.locals.user as Account | undefined;
    response.json({ user: account ? toUser(account) : null });
  });

  router.post('/register', limit(60, limits.registrations, false), async (request, response) => {
    const { email, username, password } = registerSchema.parse(request.body);
    const account = await users.create(email, username, await hashPassword(password));
    await logIn(request, account);
    response.status(201).json({ user: toUser(account) });
  });

  router.post('/login', limit(15, limits.failedLogins, true), async (request, response) => {
    const { email, password } = loginSchema.parse(request.body);
    const account = await users.findByEmail(email);
    const correct = await verifyPassword(password, account?.passwordHash ?? (await decoy));
    if (!account || !correct) throw new HttpError(401, 'The email or password is wrong.');
    if (account.blocked) throw new HttpError(403, 'This account is blocked.');
    await logIn(request, account);
    response.json({ user: toUser(account) });
  });

  router.post('/logout', async (request, response) => {
    await promisify(request.session.destroy.bind(request.session))();
    response.clearCookie('session').sendStatus(204);
  });

  return router;
}
