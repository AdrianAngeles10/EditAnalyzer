import type { Pool, PoolClient } from 'pg';
import type { PendingEffect, PostType, RemovedPost, ReportedPost } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';
import { addJob, inTransaction } from '../jobs/queue.ts';

const MAX_LISTED = 300;

type Action = 'PUBLISH' | 'SEND_BACK' | 'REMOVE' | 'DELETE_FILES' | 'RESTORE' | 'DISMISS' | 'BLOCK';

const POSTS = {
  EFFECT: { table: 'effects', reports: 'effect_id', shown: `status in ('PUBLISHED', 'IN_REVIEW')` },
  QUESTION: { table: 'questions', reports: 'question_id', shown: `status = 'VISIBLE'` },
  ANSWER: { table: 'answers', reports: 'answer_id', shown: `status = 'VISIBLE'` },
} as const satisfies Record<PostType, unknown>;

// One row for any kind of post, with what an admin needs to judge it.
const POST_COLUMNS = `
  coalesce(e.title, q.title, left(a.body, 300)) as text,
  case when e.status = 'PUBLISHED' then '/effects/' || e.slug
       when e.id is not null then '/admin/effects/' || e.id
       else '/questions/' || coalesce(q.id, a.question_id) end as path,
  au.username as author, au.role = 'ADMIN' as author_is_admin, au.status = 'BLOCKED' as author_blocked,
  m.poster_key, m.status as clip_status`;

const log = (client: PoolClient, adminId: string, action: Action, type: PostType | 'USER', id: string, reason = '') =>
  client.query(
    'insert into moderation_actions (admin_id, action, target_type, target_id, reason) values ($1, $2, $3, $4, $5)',
    [adminId, action, type, id, reason],
  );

const closeReports = (client: PoolClient, adminId: string, type: PostType, id: string, status: 'REMOVED' | 'DISMISSED') =>
  client.query(
    `update reports set status = $3, resolved_by = $2, resolved_at = now()
     where ${POSTS[type].reports} = $1 and status = 'OPEN'`,
    [id, adminId, status],
  );

async function deleteUpload(client: PoolClient, id: string) {
  await client.query(`update media_assets set status = 'REMOVED' where id = $1`, [id]);
  await addJob(client, 'DELETE_FILES', id);
}

/** Deletes the files behind a post for good, along with every other post that shows the same clip. */
async function deleteFilesOf(client: PoolClient, type: PostType, id: string) {
  if (type === 'ANSWER') return;
  const { rows } = await client.query<{ clip_id: string | null }>(
    `select clip_id from ${POSTS[type].table} where id = $1`,
    [id],
  );
  if (type === 'EFFECT') {
    const pictures = await client.query<{ id: string }>(
      'select curve_image_id as id from breakdowns where effect_id = $1 and curve_image_id is not null',
      [id],
    );
    await client.query('update breakdowns set curve_image_id = null where effect_id = $1', [id]);
    for (const picture of pictures.rows) await deleteUpload(client, picture.id);
  }
  const clipId = rows[0]?.clip_id;
  if (!clipId) return;
  // Waits for a post that is being saved with this clip right now, so that it is caught below.
  await client.query('select 1 from media_assets where id = $1 for update', [clipId]);
  await client.query(`update effects set clip_id = null where clip_id = $1 and status = 'DRAFT'`, [clipId]);
  await client.query(`update effects set status = 'REMOVED' where clip_id = $1`, [clipId]);
  await client.query(`update questions set status = 'REMOVED' where clip_id = $1`, [clipId]);
  await deleteUpload(client, clipId);
}

export function createAdminRepository(pool: Pool, mediaBaseUrl: string) {
  const posterUrl = (key: string | null) => (key ? `${mediaBaseUrl}/${key}` : null);

  return {
    /** Posts with open reports, the longest waiting first. */
    async reported(): Promise<ReportedPost[]> {
      const { rows } = await pool.query(
        `select ${POST_COLUMNS},
           case when r.effect_id is not null then 'EFFECT'
                when r.question_id is not null then 'QUESTION'
                else 'ANSWER' end as type,
           coalesce(r.effect_id, r.question_id, r.answer_id) as post_id,
           r.id, r.reason, r.details, r.contact_email, r.created_at, ru.username as reporter
         from reports r
         left join effects e on e.id = r.effect_id
         left join questions q on q.id = r.question_id
         left join answers a on a.id = r.answer_id
         left join users au on au.id = coalesce(e.author_id, q.author_id, a.author_id)
         left join media_assets m on m.id = coalesce(e.clip_id, q.clip_id)
         left join users ru on ru.id = r.reporter_id
         where r.status = 'OPEN'
         order by r.created_at, r.id
         limit ${MAX_LISTED}`,
      );
      const posts = new Map<string, ReportedPost>();
      for (const row of rows) {
        const key = `${row.type} ${row.post_id}`;
        const post: ReportedPost = posts.get(key) ?? {
          type: row.type,
          id: row.post_id,
          text: row.text,
          path: row.path,
          author: row.author,
          canBlockAuthor: row.author !== null && !row.author_is_admin && !row.author_blocked,
          posterUrl: posterUrl(row.poster_key),
          reports: [],
        };
        post.reports.push({
          id: row.id,
          reason: row.reason,
          details: row.details,
          reporter: row.reporter,
          contactEmail: row.contact_email,
          createdAt: row.created_at.toISOString(),
        });
        posts.set(key, post);
      }
      return [...posts.values()];
    },

    async removed(): Promise<RemovedPost[]> {
      const { rows } = await pool.query(
        `select p.type, p.id, ${POST_COLUMNS}, act.reason, act.created_at as removed_at, ad.username as admin
         from (
           select 'EFFECT' as type, id from effects where status = 'REMOVED'
           union all select 'QUESTION', id from questions where status = 'REMOVED'
           union all select 'ANSWER', id from answers where status = 'REMOVED'
         ) p
         left join effects e on p.type = 'EFFECT' and e.id = p.id
         left join questions q on p.type = 'QUESTION' and q.id = p.id
         left join answers a on p.type = 'ANSWER' and a.id = p.id
         left join users au on au.id = coalesce(e.author_id, q.author_id, a.author_id)
         left join media_assets m on m.id = coalesce(e.clip_id, q.clip_id)
         left join lateral (
           select * from moderation_actions l
           where l.target_type = p.type and l.target_id = p.id and l.action in ('REMOVE', 'DELETE_FILES')
           order by l.id desc limit 1
         ) act on true
         left join users ad on ad.id = act.admin_id
         order by act.created_at desc nulls last, p.id desc
         limit ${MAX_LISTED}`,
      );
      return rows.map((row) => ({
        type: row.type,
        id: row.id,
        text: row.text,
        author: row.author,
        admin: row.admin,
        reason: row.reason ?? '',
        removedAt: row.removed_at?.toISOString() ?? null,
        canRestore: row.type === 'ANSWER' || row.clip_status === 'READY',
      }));
    },

    /** Hides a post at once. With deleteFiles, its clip is also deleted for good. */
    remove: (adminId: string, type: PostType, id: string, reason: string, deleteFiles: boolean) =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update ${POSTS[type].table} set status = 'REMOVED' where id = $1 and ${POSTS[type].shown}`,
          [id],
        );
        if (rowCount !== 1) throw new HttpError(404, 'This post is not there any more.');
        // Without its best answer, the question is open again.
        if (type === 'ANSWER') {
          await client.query('update questions set accepted_answer_id = null where accepted_answer_id = $1', [id]);
        }
        if (deleteFiles) await deleteFilesOf(client, type, id);
        await closeReports(client, adminId, type, id, 'REMOVED');
        await log(client, adminId, deleteFiles ? 'DELETE_FILES' : 'REMOVE', type, id, reason);
      }),

    /** Leaves the post alone and closes its reports. */
    dismiss: (adminId: string, type: PostType, id: string) =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await closeReports(client, adminId, type, id, 'DISMISSED');
        if (!rowCount) throw new HttpError(404, 'This post has no open reports.');
        await log(client, adminId, 'DISMISS', type, id);
      }),

    restore: (adminId: string, type: PostType, id: string) =>
      inTransaction(pool, async (client) => {
        const back =
          type === 'EFFECT' ? `case when published_at is null then 'IN_REVIEW' else 'PUBLISHED' end` : `'VISIBLE'`;
        const clipIsThere =
          type === 'ANSWER' ? '' : `and exists (select 1 from media_assets m where m.id = clip_id and m.status = 'READY')`;
        const { rowCount } = await client.query(
          `update ${POSTS[type].table} set status = ${back} where id = $1 and status = 'REMOVED' ${clipIsThere}`,
          [id],
        );
        if (rowCount !== 1) throw new HttpError(409, 'This post cannot be restored.');
        await log(client, adminId, 'RESTORE', type, id);
      }),

    async pending(): Promise<PendingEffect[]> {
      const { rows } = await pool.query(
        `select e.id, e.title, e.updated_at, u.username, m.poster_key, e.published_at is not null as was_public
         from effects e
         left join users u on u.id = e.author_id
         left join media_assets m on m.id = e.clip_id
         where e.status = 'IN_REVIEW'
         order by e.updated_at, e.id
         limit ${MAX_LISTED}`,
      );
      return rows.map((row) => ({
        id: row.id,
        title: row.title,
        author: row.username,
        posterUrl: posterUrl(row.poster_key),
        wasPublic: row.was_public,
        updatedAt: row.updated_at.toISOString(),
      }));
    },

    /** When a waiting effect was last changed, or null when it is not waiting. */
    async pendingVersion(id: string): Promise<string | null> {
      const { rows } = await pool.query<{ updated_at: Date }>(
        `select updated_at from effects where id = $1 and status = 'IN_REVIEW'`,
        [id],
      );
      return rows[0]?.updated_at.toISOString() ?? null;
    },

    /** @param version what the admin looked at, so a change made meanwhile is not approved unseen */
    publish: (adminId: string, id: string, version: string) =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update effects
           set status = 'PUBLISHED', published_at = coalesce(published_at, now()), review_note = null
           where id = $1 and status = 'IN_REVIEW' and date_trunc('milliseconds', updated_at) = $2::timestamptz`,
          [id, version],
        );
        if (rowCount !== 1) throw new HttpError(409, 'The author changed this effect meanwhile. Look at it again.');
        await log(client, adminId, 'PUBLISH', 'EFFECT', id);
      }),

    sendBack: (adminId: string, id: string, note: string) =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update effects set status = 'DRAFT', review_note = $2 where id = $1 and status = 'IN_REVIEW'`,
          [id, note],
        );
        if (rowCount !== 1) throw new HttpError(409, 'This effect is not waiting for review any more.');
        await log(client, adminId, 'SEND_BACK', 'EFFECT', id, note);
      }),

    /** Locks an account out at once. Its posts stay until they are removed one by one. */
    block: (adminId: string, username: string) =>
      inTransaction(pool, async (client) => {
        const { rows } = await client.query<{ id: string }>(
          `update users set status = 'BLOCKED' where username = $1 and role <> 'ADMIN' returning id`,
          [username],
        );
        if (!rows[0]) throw new HttpError(409, 'This account cannot be blocked.');
        await client.query(`delete from sessions where sess ->> 'userId' = $1`, [rows[0].id]);
        await log(client, adminId, 'BLOCK', 'USER', rows[0].id);
      }),
  };
}

export type AdminRepository = ReturnType<typeof createAdminRepository>;
