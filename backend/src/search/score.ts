import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { loadConfig } from '../config.ts';
import { createPool } from '../db/pool.ts';
import { createEffectRepository } from '../effects/repository.ts';

// Measures how often a description leads to the right effect.
// Usage: npm run search:score [-- path/to/descriptions.json]

const TOP = 5;
const ENOUGH_EFFECTS = 40;

const { positionals } = parseArgs({ allowPositionals: true });
const file = positionals[0] ?? 'search-check/placeholder-descriptions.json';
const cases = z
  .array(z.object({ effect: z.string(), description: z.string().min(1) }))
  .min(1)
  .parse(JSON.parse(await readFile(file, 'utf8')));

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const effects = createEffectRepository(pool, config.mediaBaseUrl);

try {
  for (const slug of new Set(cases.map(({ effect }) => effect))) {
    if (!(await effects.find(slug))) throw new Error(`${file} names "${slug}", which is not a published effect.`);
  }

  let first = 0;
  let top = 0;
  const misses: string[] = [];
  for (const { effect, description } of cases) {
    const { items } = await effects.list({ q: description, page: 1 });
    const place = items.findIndex(({ slug }) => slug === effect) + 1;
    if (place === 1) first++;
    if (place >= 1 && place <= TOP) top++;
    if (place !== 1) misses.push(`  ${place ? `place ${place}` : 'not found'}: "${description}" (${effect})`);
  }

  const { rows } = await pool.query<{ total: number; placeholders: number }>(
    `select count(*)::int as total, (count(*) filter (where is_placeholder))::int as placeholders
     from effects where status = 'PUBLISHED'`,
  );
  const { total, placeholders } = rows[0]!;

  console.log(`Right effect in the top ${TOP}: ${top} of ${cases.length}`);
  console.log(`Right effect first: ${first} of ${cases.length}`);
  console.log(`Effects searched: ${total} (${placeholders} placeholders)`);
  if (misses.length) console.log(`\nNot first:\n${misses.join('\n')}`);
  if (placeholders > 0 || total < ENOUGH_EFFECTS) {
    console.log(`\nThis only shows that the check runs. A real score needs about ${ENOUGH_EFFECTS} real effects and no placeholders.`);
  }
} finally {
  await pool.end();
}
