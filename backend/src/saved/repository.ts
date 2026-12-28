import type { Pool } from 'pg';
import type { SavedPage, SavedState } from '../../../frontend/src/api/types.ts';
import { CARD_COLUMNS, PAGE_SIZE, toCard } from '../effects/repository.ts';

// Finds a published effect, so nobody can save or probe for hidden ones.
const PUBLISHED = `select id from effects where slug = $2 and status = 'PUBLISHED'`;

/** Every query is limited to one person's own list by user_id. */
export function createSavedRepository(pool: Pool, mediaBaseUrl: string) {
  return {
    async list(userId: string, page: number): Promise<SavedPage> {
      const count = await pool.query<{ total: number }>(
        `select count(*)::int as total
         from saved_effects sv
         join effects e on e.id = sv.effect_id
         where sv.user_id = $1 and e.status = 'PUBLISHED'`,
        [userId],
      );
      const { rows } = await pool.query(
        `select ${CARD_COLUMNS}, sv.tried_at is not null as tried
         from saved_effects sv
         join effects e on e.id = sv.effect_id
         join media_assets m on m.id = e.clip_id
         where sv.user_id = $1 and e.status = 'PUBLISHED'
         order by sv.saved_at desc, e.id desc
         limit $2 offset $3`,
        [userId, PAGE_SIZE, (page - 1) * PAGE_SIZE],
      );
      const totalItems = count.rows[0]!.total;
      return {
        items: rows.map((row) => ({ ...toCard(row, mediaBaseUrl), tried: row.tried })),
        page,
        pageSize: PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / PAGE_SIZE),
      };
    },

    /** Null when there is no such published effect. */
    async state(userId: string, slug: string): Promise<SavedState | null> {
      const { rows } = await pool.query<SavedState>(
        `select sv.effect_id is not null as saved, sv.tried_at is not null as tried
         from (${PUBLISHED}) e
         left join saved_effects sv on sv.effect_id = e.id and sv.user_id = $1`,
        [userId, slug],
      );
      return rows[0] ?? null;
    },

    /** Saving twice changes nothing. */
    async save(userId: string, slug: string) {
      await pool.query(
        `insert into saved_effects (user_id, effect_id) select $1, id from (${PUBLISHED}) e on conflict do nothing`,
        [userId, slug],
      );
    },

    async setTried(userId: string, slug: string, tried: boolean) {
      await pool.query(
        `update saved_effects
         set tried_at = case when $3 then coalesce(tried_at, now()) end
         where user_id = $1 and effect_id = (${PUBLISHED})`,
        [userId, slug, tried],
      );
    },

    async remove(userId: string, slug: string) {
      await pool.query(`delete from saved_effects where user_id = $1 and effect_id = (${PUBLISHED})`, [userId, slug]);
    },
  };
}

export type SavedRepository = ReturnType<typeof createSavedRepository>;
