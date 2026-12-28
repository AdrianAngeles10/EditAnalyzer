import { loadConfig } from '../config.ts';
import { createPool } from '../db/pool.ts';

// Usage: npm run effect pending
//        npm run effect publish whip-pan

const [action, slug] = process.argv.slice(2);
if (action !== 'pending' && !(action === 'publish' && slug)) {
  console.error('Usage: npm run effect pending\n       npm run effect publish <name in the list>');
  process.exit(1);
}

const pool = createPool(loadConfig().databaseUrl);
try {
  if (action === 'pending') {
    const { rows } = await pool.query(
      `select e.slug, e.title, u.username
       from effects e
       left join users u on u.id = e.author_id
       where e.status = 'IN_REVIEW'
       order by e.updated_at`,
    );
    for (const row of rows) console.log(`${row.slug}: "${row.title}" by ${row.username}`);
    if (rows.length === 0) console.log('Nothing is waiting for review.');
  } else {
    const { rowCount } = await pool.query(
      `update effects set status = 'PUBLISHED', published_at = coalesce(published_at, now())
       where slug = $1 and status = 'IN_REVIEW'`,
      [slug],
    );
    if (rowCount) {
      console.log(`Published at /effects/${slug}`);
    } else {
      console.error(`No effect called ${slug} is waiting for review.`);
      process.exitCode = 1;
    }
  }
} finally {
  await pool.end();
}
