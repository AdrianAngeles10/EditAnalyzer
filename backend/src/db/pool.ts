import pg from 'pg';

export function createPool(databaseUrl: string) {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 10,
    connectionTimeoutMillis: 5_000,
    // A stuck query should fail instead of holding a connection forever.
    statement_timeout: 10_000,
  });
  // Without this, losing an idle connection would stop the whole server.
  pool.on('error', (error) => console.error('Idle database connection failed:', error.message));
  return pool;
}
