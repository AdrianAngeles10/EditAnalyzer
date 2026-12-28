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

it('refuses to start in production without a database address', () => {
  expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow('DATABASE_URL');
});
