import type { Pool, PoolClient } from 'pg';
import type { EffectDraft, EffectStatus, OwnEffect, OwnEffectSummary } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';
import { inTransaction } from '../jobs/queue.ts';
import { holdUpload, removeUpload } from '../media/repository.ts';
import { toSlug } from './draft.ts';

export interface Author {
  id: string;
  isAdmin: boolean;
}

const invalid = (field: string, message: string) => new HttpError(400, message, [{ field, message }]);

const CURVE_IMAGES = 'select curve_image_id as id from breakdowns where effect_id = $1 and curve_image_id is not null';

async function freeSlug(client: PoolClient, title: string, ownId: string | null) {
  // One at a time, so two effects with the same name cannot pick the same address.
  await client.query(`select pg_advisory_xact_lock(hashtext('effect slug'))`);
  const base = toSlug(title);
  const { rows } = await client.query<{ slug: string }>(
    `select slug from effects where (slug = $1 or slug like $1 || '-%') and id is distinct from $2::bigint`,
    [base, ownId],
  );
  const taken = new Set(rows.map(({ slug }) => slug));
  if (!taken.has(base)) return base;
  let number = 2;
  while (taken.has(`${base}-${number}`)) number++;
  return `${base}-${number}`;
}

/** Finds the author's effect and holds it until the change is saved. */
async function lockOwn(client: PoolClient, authorId: string, id: string) {
  const { rows } = await client.query<{ status: EffectStatus; published_at: Date | null }>(
    'select status, published_at from effects where id = $1 and author_id = $2 for update',
    [id, authorId],
  );
  if (!rows[0]) throw new HttpError(404, 'This effect does not exist.');
  if (rows[0].status === 'REMOVED') throw new HttpError(409, 'An admin removed this effect, so it cannot be changed.');
  return rows[0];
}

async function checkSource(client: PoolClient, authorId: string, answerId: string) {
  // Holding the answer makes a second request wait, and then see the first one's effect.
  const { rows } = await client.query(
    `select 1 from answers a
     join questions q on q.id = a.question_id and q.accepted_answer_id = a.id
     where a.id = $1 and a.author_id = $2 and a.status = 'VISIBLE' and q.status = 'VISIBLE'
     for update of a`,
    [answerId, authorId],
  );
  if (!rows[0]) throw new HttpError(403, 'Only your own best answer can become an effect page.');
  const used = await client.query('select 1 from effects where source_answer_id = $1', [answerId]);
  if (used.rowCount) throw new HttpError(409, 'This answer already has an effect page.');
}

/** Replaces everything the author filled in. */
async function writeContent(client: PoolClient, authorId: string, effectId: string, draft: EffectDraft) {
  const clip = draft.clipId ? await holdUpload(client, authorId, draft.clipId, 'CLIP', 'clipId') : null;
  await client.query(
    'update effects set title = $2, summary = $3, type = $4, clip_id = $5, updated_at = now() where id = $1',
    [effectId, draft.title, draft.summary, draft.type, draft.clipId],
  );

  const oldImages = await client.query<{ id: string }>(CURVE_IMAGES, [effectId]);
  await client.query('delete from effect_names where effect_id = $1', [effectId]);
  await client.query('delete from breakdowns where effect_id = $1', [effectId]);

  for (const name of draft.otherNames) {
    await client.query('insert into effect_names (effect_id, name) values ($1, $2)', [effectId, name]);
  }
  for (const [index, breakdown] of draft.breakdowns.entries()) {
    const at = `breakdowns.${index}`;
    if (breakdown.curveImageId) {
      await holdUpload(client, authorId, breakdown.curveImageId, 'CURVE_IMAGE', `${at}.curveImageId`);
    }
    const { rows } = await client.query<{ id: string }>(
      `insert into breakdowns (effect_id, software_id, difficulty, curve_image_id)
       select $1, id, $3, $4 from software where slug = $2
       returning id`,
      [effectId, breakdown.software, breakdown.difficulty, breakdown.curveImageId],
    );
    if (!rows[0]) throw invalid(`${at}.software`, 'Choose a software from the list.');

    for (const [position, step] of breakdown.steps.entries()) {
      if (clip && step.endMs > clip.duration_ms) {
        throw invalid(`${at}.steps.${position}.endMs`, 'The step ends after the clip does.');
      }
      await client.query(
        `with step as (
           insert into breakdown_steps (breakdown_id, position, title, body, start_ms, end_ms)
           values ($1, $2, $3, $4, $5, $6)
           returning id
         )
         insert into step_settings (step_id, position, name, value)
         select step.id, n, name, value
         from step, unnest($7::text[], $8::text[]) with ordinality as s (name, value, n)`,
        [rows[0].id, position + 1, step.title, step.body, step.startMs, step.endMs,
          step.settings.map(({ name }) => name), step.settings.map(({ value }) => value)],
      );
    }
  }
  // Pictures that were replaced are of no use to anyone. removeUpload keeps those still in use.
  for (const { id } of oldImages.rows) await removeUpload(client, authorId, id);
}

/** Every query is limited to one person's own effects by author_id. */
export function createAuthorRepository(pool: Pool, mediaBaseUrl: string) {
  return {
    async list(authorId: string): Promise<OwnEffectSummary[]> {
      const { rows } = await pool.query(
        `select e.id, e.slug, e.title, e.status, e.updated_at, m.poster_key
         from effects e
         left join media_assets m on m.id = e.clip_id
         where e.author_id = $1
         order by e.updated_at desc, e.id desc
         limit 500`,
        [authorId],
      );
      return rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        title: row.title,
        status: row.status,
        posterUrl: row.poster_key && `${mediaBaseUrl}/${row.poster_key}`,
        updatedAt: row.updated_at.toISOString(),
      }));
    },

    async find(authorId: string, id: string): Promise<OwnEffect | null> {
      const { rows } = await pool.query<OwnEffect>(
        `select e.id, e.slug, e.status, e.title, e.summary, e.type, e.clip_id as "clipId", e.review_note as "reviewNote",
           (select coalesce(json_agg(n.name order by n.id), '[]')
            from effect_names n
            where n.effect_id = e.id) as "otherNames",
           (select coalesce(json_agg(json_build_object(
                     'software', s.slug,
                     'difficulty', b.difficulty,
                     'curveImageId', b.curve_image_id,
                     'steps', (
                       select coalesce(json_agg(json_build_object(
                                'title', st.title, 'body', st.body,
                                'startMs', st.start_ms, 'endMs', st.end_ms,
                                'settings', (
                                  select coalesce(json_agg(json_build_object(
                                           'name', se.name, 'value', se.value) order by se.position), '[]')
                                  from step_settings se
                                  where se.step_id = st.id)) order by st.position), '[]')
                       from breakdown_steps st
                       where st.breakdown_id = b.id)) order by b.id), '[]')
            from breakdowns b
            join software s on s.id = b.software_id
            where b.effect_id = e.id) as breakdowns
         from effects e
         where e.id = $2 and e.author_id = $1`,
        [authorId, id],
      );
      return rows[0] ?? null;
    },

    /** Takes over an effect of the catalog that nobody has written yet, together with its clip. */
    adopt: (adminId: string, slug: string): Promise<string> =>
      inTransaction(pool, async (client) => {
        const { rows } = await client.query<{ id: string; clip_id: string }>(
          `update effects set author_id = $1, updated_at = now()
           where slug = $2 and author_id is null and not is_placeholder and status = 'PUBLISHED'
           returning id, clip_id`,
          [adminId, slug],
        );
        if (!rows[0]) throw new HttpError(409, 'This effect already has an author, or it is not public.');
        await client.query(
          `update media_assets set owner_id = $1, file_name = $3, rights_confirmed_at = now()
           where id = $2 and owner_id is null`,
          [adminId, rows[0].clip_id, `${slug}.mp4`],
        );
        return rows[0].id;
      }),

    /** @param sourceAnswerId the author's own best answer that this effect grows out of */
    create: (author: Author, draft: EffectDraft, sourceAnswerId: string | null = null): Promise<string> =>
      inTransaction(pool, async (client) => {
        if (sourceAnswerId) await checkSource(client, author.id, sourceAnswerId);
        const { rows } = await client.query<{ id: string }>(
          `insert into effects (author_id, slug, title, summary, type, source_answer_id)
           values ($1, $2, $3, $4, $5, $6) returning id`,
          [author.id, await freeSlug(client, draft.title, null), draft.title, draft.summary, draft.type, sourceAnswerId],
        );
        await writeContent(client, author.id, rows[0]!.id, draft);
        return rows[0]!.id;
      }),

    /** @param complete whether the draft has everything a review needs */
    update: (author: Author, id: string, draft: EffectDraft, complete: boolean) =>
      inTransaction(pool, async (client) => {
        const { status, published_at } = await lockOwn(client, author.id, id);
        if (status !== 'DRAFT' && !complete) {
          throw new HttpError(409, 'This effect was already sent for review, so it needs a clip and steps.');
        }
        await writeContent(client, author.id, id, draft);
        // Once an address was public it stays the same, because people may have shared it.
        if (!published_at) {
          await client.query('update effects set slug = $2 where id = $1', [id, await freeSlug(client, draft.title, id)]);
        }
        // Otherwise anyone could get a good page approved and then replace it with something else.
        if (status === 'PUBLISHED' && !author.isAdmin) {
          await client.query(`update effects set status = 'IN_REVIEW' where id = $1`, [id]);
        }
      }),

    submit: (author: Author, id: string) =>
      inTransaction(pool, async (client) => {
        const { status } = await lockOwn(client, author.id, id);
        if (status === 'DRAFT') {
          await client.query(`update effects set status = 'IN_REVIEW', review_note = null where id = $1`, [id]);
        }
      }),

    remove: (author: Author, id: string) =>
      inTransaction(pool, async (client) => {
        await lockOwn(client, author.id, id);
        const images = await client.query<{ id: string }>(CURVE_IMAGES, [id]);
        await client.query('delete from effects where id = $1', [id]);
        for (const image of images.rows) await removeUpload(client, author.id, image.id);
      }),
  };
}

export type AuthorRepository = ReturnType<typeof createAuthorRepository>;
