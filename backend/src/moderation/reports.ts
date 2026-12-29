import type { Pool } from 'pg';
import type { PostType, ReportInput } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';

// Only posts that everyone can see can be reported. The public knows effects by their address and
// the other posts by their ID.
const FIND: Record<PostType, string> = {
  EFFECT: `select id from effects where slug = $1 and status = 'PUBLISHED'`,
  QUESTION: `select id from questions where id::text = $1 and status = 'VISIBLE'`,
  ANSWER: `select a.id from answers a join questions q on q.id = a.question_id
           where a.id::text = $1 and a.status = 'VISIBLE' and q.status = 'VISIBLE'`,
};

export const createReportRepository = (pool: Pool) => ({
  /** Reporting the same post again while the first report is open changes nothing. */
  async add(reporterId: string | null, { type, post, reason, details, contactEmail }: ReportInput) {
    const { rows } = await pool.query<{ id: string }>(FIND[type], [post]);
    if (!rows[0]) throw new HttpError(404, 'This post does not exist any more.');
    await pool.query(
      `insert into reports (${type.toLowerCase()}_id, reporter_id, contact_email, reason, details)
       values ($1, $2, $3, $4, $5)
       on conflict do nothing`,
      [rows[0].id, reporterId, contactEmail || null, reason, details],
    );
  },
});

export type ReportRepository = ReturnType<typeof createReportRepository>;
