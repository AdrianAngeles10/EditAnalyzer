import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runner } from 'node-pg-migrate';
import pg from 'pg';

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

/** Replaces the placeholder effects. Real effects are not touched. */
export async function loadPlaceholders(databaseUrl: string) {
  const sql = await readFile(new URL('placeholder/effects.sql', backend), 'utf8');
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('begin');
    await client.query(sql);
    await client.query('commit');
  } finally {
    await client.end();
  }
}
