import type { Pool } from 'pg';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { createPool } from '../src/db/pool.ts';
import { loadPlaceholders, migrate } from '../src/db/setup.ts';

let pool: Pool;

beforeAll(() => {
  pool = createPool(inject('databaseUrl'));
});

afterAll(() => pool.end());

it('has nothing left to do when migrations run again', async () => {
  expect(await migrate(inject('databaseUrl'), () => undefined)).toEqual([]);
});

it('replaces placeholders without touching real effects', async () => {
  await pool.query('truncate effects, media_assets restart identity cascade');
  await pool.query(
    `insert into effects (slug, title, summary, type) values ('real-one', 'Real', 'Real', 'TEXT')`,
  );
  await loadPlaceholders(inject('databaseUrl'));
  await loadPlaceholders(inject('databaseUrl'));

  const { rows } = await pool.query(
    'select is_placeholder, count(*)::int from effects group by is_placeholder order by is_placeholder',
  );
  expect(rows).toEqual([
    { is_placeholder: false, count: 1 },
    { is_placeholder: true, count: 9 },
  ]);
});

it('refuses to start in production without its secrets', () => {
  const env = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgres://x',
    SESSION_SECRET: 'x'.repeat(32),
    S3_ENDPOINT: 'https://storage.test',
    S3_ACCESS_KEY_ID: 'id',
    S3_SECRET_ACCESS_KEY: 'secret',
  };
  expect(() => loadConfig({ ...env, DATABASE_URL: undefined })).toThrow('DATABASE_URL');
  expect(() => loadConfig({ ...env, SESSION_SECRET: undefined })).toThrow('SESSION_SECRET');
  expect(() => loadConfig({ ...env, S3_SECRET_ACCESS_KEY: undefined })).toThrow('S3_SECRET_ACCESS_KEY');
  expect(loadConfig(env).production).toBe(true);
});
