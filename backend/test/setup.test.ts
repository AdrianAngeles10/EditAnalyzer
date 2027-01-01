import { access } from 'node:fs/promises';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { createPool } from '../src/db/pool.ts';
import { loadCatalog, loadPlaceholders, migrate, readCatalog } from '../src/db/setup.ts';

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

describe('the catalog', () => {
  const load = () => loadCatalog(inject('databaseUrl'));

  it('has a clip and a picture for every effect, and no name twice', async () => {
    const catalog = await readCatalog();
    expect(new Set(catalog.map(({ slug }) => slug)).size).toBe(catalog.length);
    expect(new Set(catalog.map(({ title }) => title.toLowerCase())).size).toBe(catalog.length);
    for (const { slug } of catalog) {
      const file = new URL(`../../frontend/public/media/catalog/${slug}`, import.meta.url).href;
      await access(new URL(`${file}.mp4`));
      await access(new URL(`${file}.jpg`));
    }
  });

  it('takes the place of the placeholders and can be loaded again', async () => {
    await pool.query('truncate effects, media_assets restart identity cascade');
    await loadPlaceholders(inject('databaseUrl'));
    const total = await load();
    await load();
    const { rows } = await pool.query(
      `select (select count(*)::int from effects where status = 'PUBLISHED' and not is_placeholder) as effects,
         (select count(*)::int from effects where is_placeholder) as placeholders,
         (select count(*)::int from media_assets) as media`,
    );
    expect(rows[0]).toEqual({ effects: total, placeholders: 0, media: total });
  });

  it('updates texts, but not effects with an author or the status of a removed one', async () => {
    await pool.query('truncate users, effects, media_assets restart identity cascade');
    await load();
    await pool.query(
      `insert into users (username, email, password_hash) values ('editor', 'ed@example.com', 'x');
       update effects set title = 'Mine', author_id = (select id from users) where slug = 'whip-pan';
       update effects set title = 'Old', status = 'REMOVED' where slug = 'swirl';
       insert into effect_names (effect_id, name) select id, 'old name' from effects where slug = 'swirl'`,
    );
    await load();
    const { rows } = await pool.query(
      `select slug, title, status, exists (select 1 from effect_names where effect_id = e.id and name = 'old name') as old
       from effects e where slug in ('whip-pan', 'swirl') order by slug`,
    );
    expect(rows).toEqual([
      { slug: 'swirl', title: 'Swirl', status: 'REMOVED', old: false },
      { slug: 'whip-pan', title: 'Mine', status: 'PUBLISHED', old: false },
    ]);
  });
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
