import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';
import pg from 'pg';
import { z } from 'zod';
import { slugSchema, types } from '../effects/filters.ts';

const backend = new URL('../../', import.meta.url);

/** Runs the migrations that have not run yet, in order. Each one runs in a transaction. */
export function migrate(databaseUrl: string, log: (message: string) => void = console.log) {
  return runner({
    databaseUrl,
    dir: fileURLToPath(new URL('migrations', backend)),
    migrationsTable: 'migrations',
    direction: 'up',
    log,
  });
}

async function inTransaction(databaseUrl: string, work: (client: pg.Client) => Promise<void>) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('begin');
    await work(client);
    await client.query('commit');
  } finally {
    await client.end();
  }
}

/** Replaces the placeholder effects. Real effects are not touched. */
export async function loadPlaceholders(databaseUrl: string) {
  const sql = await readFile(new URL('placeholder/effects.sql', backend), 'utf8');
  await inTransaction(databaseUrl, async (client) => {
    await client.query(sql);
  });
}

const catalogSchema = z.array(
  z.object({
    slug: slugSchema,
    title: z.string().min(1).max(120),
    type: z.enum(types),
    summary: z.string().min(1).max(500),
    otherNames: z.array(z.string().min(1).max(80)),
  }),
);

export const readCatalog = async () =>
  catalogSchema.parse(JSON.parse(await readFile(new URL('catalog/effects.json', backend), 'utf8')));

/** All clips of the catalog are drawn by scripts/make-effect-clips.py and have the same format. */
const CATALOG_CLIP = { durationMs: 3000, fps: 30, width: 480, height: 600 };

/**
 * Adds the effects of the catalog and brings their texts up to date. Effects with an author are left
 * alone, and so is the status, so that a removed effect does not come back. Takes the place of the
 * placeholders.
 */
export async function loadCatalog(databaseUrl: string) {
  const catalog = await readCatalog();
  const { durationMs, fps, width, height } = CATALOG_CLIP;
  await inTransaction(databaseUrl, async (client) => {
    await client.query('delete from effects where is_placeholder');
    await client.query(`delete from media_assets where playback_key like 'placeholder/%' or image_key like 'placeholder/%'`);

    for (const [position, { slug, title, type, summary, otherNames }] of catalog.entries()) {
      const found = await client.query<{ id: string; author_id: string | null }>(
        'select id, author_id from effects where slug = $1 for update',
        [slug],
      );
      let id = found.rows[0]?.id;
      if (found.rows[0]?.author_id) continue;
      if (id) {
        await client.query(
          `update effects set title = $2, type = $3, summary = $4, updated_at = now()
           where id = $1 and (title, type, summary) is distinct from ($2, $3, $4)`,
          [id, title, type, summary],
        );
      } else {
        // The newest effects come first, so each one counts as a little older than the one before it.
        const added = await client.query<{ id: string }>(
          `with clip as (
             insert into media_assets
               (kind, playback_key, preview_key, poster_key, duration_ms, fps_num, fps_den, width, height)
             values ('CLIP', $5 || '.mp4', $5 || '.mp4', $5 || '.jpg', $6, $7, 1, $8, $9)
             returning id
           )
           insert into effects (slug, title, type, summary, status, published_at, clip_id)
           select $1, $2, $3, $4, 'PUBLISHED', now() - $10 * interval '1 second', id from clip
           returning id`,
          [slug, title, type, summary, `catalog/${slug}`, durationMs, fps, width, height, position],
        );
        id = added.rows[0]!.id;
      }
      await client.query('delete from effect_names where effect_id = $1 and name <> all($2::text[])', [id, otherNames]);
      await client.query(
        `insert into effect_names (effect_id, name)
         select $1, name from unnest($2::text[]) as name
         on conflict do nothing`,
        [id, otherNames],
      );
    }
  });
  return catalog.length;
}
