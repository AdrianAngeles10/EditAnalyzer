import type { Pool } from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';
import { createPool } from '../src/db/pool.ts';
import { hashPassword, verifyPassword } from '../src/users/password.ts';
import { createUserRepository } from '../src/users/repository.ts';
import { testApp } from './app.ts';

let pool: Pool;
let app: ReturnType<typeof testApp>;

const sam = { email: 'sam@example.com', username: 'Sam', password: 'correct horse battery' };

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
  app = testApp(pool);
});

afterAll(() => pool.end());

beforeEach(() => pool.query('truncate users, sessions restart identity cascade'));

async function register(details = sam) {
  const agent = request.agent(app);
  await agent.post('/api/auth/register').send(details).expect(201);
  return agent;
}

const whoIs = async (agent: ReturnType<typeof request.agent>) => (await agent.get('/api/auth/me').expect(200)).body.user;

describe('sign up', () => {
  it('creates an account and logs in', async () => {
    const agent = await register();
    expect(await whoIs(agent)).toEqual({ username: 'Sam', role: 'USER' });
  });

  it('never stores the password itself', async () => {
    await register();
    const { rows } = await pool.query('select row_to_json(users)::text as row from users');
    expect(rows[0].row).not.toContain(sam.password);
  });

  it('ignores a role sent by the visitor', async () => {
    const agent = await register({ ...sam, role: 'ADMIN' } as typeof sam);
    expect((await whoIs(agent)).role).toBe('USER');
  });

  it.each([
    ['email', { email: 'SAM@example.com', username: 'Other' }],
    ['username', { email: 'other@example.com', username: 'sAM' }],
  ])('refuses a taken %s, whatever the capitals', async (field, change) => {
    await register();
    const { body } = await request(app)
      .post('/api/auth/register')
      .send({ ...sam, ...change })
      .expect(409);
    expect(body.fields).toEqual([{ field, message: `This ${field} is already in use.` }]);
  });

  it.each([
    ['email', { email: 'not an email' }],
    ['username', { username: 'a b' }],
    ['password', { password: 'too short' }],
  ])('refuses a bad %s', async (field, change) => {
    const { body } = await request(app)
      .post('/api/auth/register')
      .send({ ...sam, ...change })
      .expect(400);
    expect(body.fields.map((error: { field: string }) => error.field)).toEqual([field]);
  });
});

describe('log in and out', () => {
  it('accepts the right password and refuses a wrong one', async () => {
    await register();
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ ...sam, password: 'wrong password' }).expect(401);
    expect(await whoIs(agent)).toBeNull();
    await agent.post('/api/auth/login').send(sam).expect(200);
    expect(await whoIs(agent)).toEqual({ username: 'Sam', role: 'USER' });
  });

  it('answers the same for a wrong password and an unknown email', async () => {
    await register();
    const wrong = await request(app).post('/api/auth/login').send({ ...sam, password: 'nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'x@example.com', password: 'nope' });
    expect([unknown.status, unknown.body]).toEqual([wrong.status, wrong.body]);
  });

  it('ends the session on the server, so an old cookie stops working', async () => {
    const response = await request(app).post('/api/auth/register').send(sam).expect(201);
    const cookie = response.get('Set-Cookie')![0]!;
    await request(app).post('/api/auth/logout').set('Cookie', cookie).expect(204);
    const { body } = await request(app).get('/api/auth/me').set('Cookie', cookie);
    expect(body.user).toBeNull();
  });

  it('gives a new session ID at each login', async () => {
    const agent = await register();
    const before = await pool.query('select sid from sessions');
    await agent.post('/api/auth/login').send(sam).expect(200);
    const after = await pool.query('select sid from sessions');
    expect(after.rows).toHaveLength(1);
    expect(after.rows[0].sid).not.toBe(before.rows[0].sid);
  });

  it('hides the cookie from page code and from other sites', async () => {
    const response = await request(app).post('/api/auth/register').send(sam);
    expect(response.get('Set-Cookie')![0]).toMatch(/HttpOnly; SameSite=Lax/);
  });

  it('gives people who only browse no cookie', async () => {
    const response = await request(app).get('/api/auth/me').expect(200);
    expect(response.get('Set-Cookie')).toBeUndefined();
  });

  it('locks out a blocked account at once', async () => {
    const agent = await register();
    await pool.query(`update users set status = 'BLOCKED'`);
    expect(await whoIs(agent)).toBeNull();
    await request(app).post('/api/auth/login').send(sam).expect(403);
  });

  it('logs out everywhere when the password is changed', async () => {
    const agent = await register();
    const users = createUserRepository(pool);
    const account = await users.findByEmail(sam.email);
    await users.changePassword(account!.id, await hashPassword('a brand new password'));
    expect(await whoIs(agent)).toBeNull();
    await request(app).post('/api/auth/login').send(sam).expect(401);
    await request(app).post('/api/auth/login').send({ ...sam, password: 'a brand new password' }).expect(200);
  });
});

describe('protection', () => {
  it('stops repeated wrong passwords, but not successful logins', async () => {
    await register();
    const limited = testApp(pool, { limits: { failedLogins: 2, registrations: 1000 } });
    const attempt = (password: string) => request(limited).post('/api/auth/login').send({ ...sam, password });
    await attempt(sam.password).expect(200);
    await attempt(sam.password).expect(200);
    await attempt(sam.password).expect(200);
    await attempt('wrong').expect(401);
    await attempt('wrong').expect(401);
    await attempt(sam.password).expect(429);
  });

  it('limits new accounts', async () => {
    const limited = testApp(pool, { limits: { failedLogins: 1000, registrations: 1 } });
    await request(limited).post('/api/auth/register').send(sam).expect(201);
    await request(limited)
      .post('/api/auth/register')
      .send({ ...sam, email: 'b@example.com', username: 'other' })
      .expect(429);
  });

  it('refuses changes sent from another website', async () => {
    await request(app).post('/api/auth/login').set('Sec-Fetch-Site', 'cross-site').send(sam).expect(403);
    await request(app).post('/api/auth/register').set('Sec-Fetch-Site', 'same-origin').send(sam).expect(201);
  });

  it.each([
    ['broken JSON', '{', 400],
    ['no fields', '{}', 400],
    ['a huge body', JSON.stringify({ email: 'x'.repeat(30_000) }), 413],
  ])('answers %s with a clear error', async (_name, body, status) => {
    await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send(body).expect(status);
  });
});

it('gives equal passwords different hashes', async () => {
  const [one, two] = await Promise.all([hashPassword('same password'), hashPassword('same password')]);
  expect(one).not.toBe(two);
  expect(await verifyPassword('same password', one)).toBe(true);
  expect(await verifyPassword('Same password', one)).toBe(false);
});
