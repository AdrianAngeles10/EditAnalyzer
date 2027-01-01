import type { Pool } from 'pg';
import type { EffectCard, EffectDetail, EffectPage, Software } from '../../../frontend/src/api/types.ts';
import type { EffectFilters } from './filters.ts';

// The first card of the wall is as big as four, so 45 cards fill 48 places: full rows of 3 or 4.
export const PAGE_SIZE = 45;

// One effect matches when a single breakdown fits both the software and the difficulty.
const MATCHES = `
  e.status = 'PUBLISHED'
  and ($1::text is null or e.type = $1)
  and (($2::text is null and $3::text is null) or exists (
    select 1
    from breakdowns b
    join software s on s.id = b.software_id
    where b.effect_id = e.id
      and ($2::text is null or s.slug = $2)
      and ($3::text is null or b.difficulty = $3)
  ))
  and ($4::text is null or e.search_vector @@ any_word_query($4))`;

/** What an effect card needs. Expects the effect as e and its clip as m. */
export const CARD_COLUMNS = `
  e.slug, e.title, e.type, e.is_placeholder, m.preview_key, m.poster_key,
  (select coalesce(json_agg(json_build_object(
            'slug', s.slug, 'name', s.name, 'difficulty', b.difficulty) order by s.name), '[]')
   from breakdowns b
   join software s on s.id = b.software_id
   where b.effect_id = e.id) as software`;

interface CardRow {
  slug: string;
  title: string;
  type: EffectCard['type'];
  is_placeholder: boolean;
  preview_key: string;
  poster_key: string;
  software: EffectCard['software'];
}

export const toCard = (row: CardRow, mediaBaseUrl: string): EffectCard => ({
  slug: row.slug,
  title: row.title,
  type: row.type,
  placeholder: row.is_placeholder,
  previewUrl: `${mediaBaseUrl}/${row.preview_key}`,
  posterUrl: `${mediaBaseUrl}/${row.poster_key}`,
  software: row.software,
});

export function createEffectRepository(pool: Pool, mediaBaseUrl: string) {
  const mediaUrl = (key: string) => `${mediaBaseUrl}/${key}`;

  async function findOne(condition: string, values: string[]): Promise<EffectDetail | null> {
    const { rows } = await pool.query(
      `select e.slug, e.title, e.summary, e.type, e.is_placeholder, u.username,
         m.playback_key, m.poster_key, m.duration_ms, m.fps_num, m.fps_den, m.width, m.height,
         (select coalesce(json_agg(n.name order by n.id), '[]')
          from effect_names n
          where n.effect_id = e.id) as other_names,
         (select coalesce(json_agg(json_build_object(
                   'software', json_build_object('slug', s.slug, 'name', s.name),
                   'difficulty', b.difficulty,
                   'curveImageKey', curve.image_key,
                   'steps', (
                     select coalesce(json_agg(json_build_object(
                              'position', st.position, 'title', st.title, 'body', st.body,
                              'startMs', st.start_ms, 'endMs', st.end_ms,
                              'settings', (
                                select coalesce(json_agg(json_build_object(
                                         'name', se.name, 'value', se.value) order by se.position), '[]')
                                from step_settings se
                                where se.step_id = st.id)) order by st.position), '[]')
                     from breakdown_steps st
                     where st.breakdown_id = b.id)) order by s.name), '[]')
          from breakdowns b
          join software s on s.id = b.software_id
          left join media_assets curve on curve.id = b.curve_image_id
          where b.effect_id = e.id) as breakdowns
       from effects e
       join media_assets m on m.id = e.clip_id
       left join users u on u.id = e.author_id
       where ${condition}`,
      values,
    );

    const row = rows[0];
    if (!row) return null;

    type StoredBreakdown = Omit<EffectDetail['breakdowns'][number], 'curveImageUrl'> & {
      curveImageKey: string | null;
    };
    return {
      slug: row.slug,
      title: row.title,
      summary: row.summary,
      type: row.type,
      placeholder: row.is_placeholder,
      author: row.username,
      otherNames: row.other_names,
      clip: {
        playbackUrl: mediaUrl(row.playback_key),
        posterUrl: mediaUrl(row.poster_key),
        durationMs: row.duration_ms,
        fpsNum: row.fps_num,
        fpsDen: row.fps_den,
        width: row.width,
        height: row.height,
      },
      breakdowns: (row.breakdowns as StoredBreakdown[]).map(({ curveImageKey, ...breakdown }) => ({
        ...breakdown,
        curveImageUrl: curveImageKey && mediaUrl(curveImageKey),
      })),
    };
  }

  return {
    async list({ q, type, software, difficulty, page }: EffectFilters): Promise<EffectPage> {
      const filters = [type ?? null, software ?? null, difficulty ?? null, q || null];

      const count = await pool.query<{ total: number }>(
        `select count(*)::int as total from effects e where ${MATCHES}`,
        filters,
      );
      const { rows } = await pool.query<CardRow>(
        `select ${CARD_COLUMNS}
         from effects e
         join media_assets m on m.id = e.clip_id
         where ${MATCHES}
         order by ts_rank(e.search_vector, any_word_query($4)) desc, e.published_at desc, e.id desc
         limit $5 offset $6`,
        [...filters, PAGE_SIZE, (page - 1) * PAGE_SIZE],
      );

      const totalItems = count.rows[0]!.total;
      return {
        items: rows.map((row) => toCard(row, mediaBaseUrl)),
        page,
        pageSize: PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / PAGE_SIZE),
      };
    },

    /** A published effect. */
    find: (slug: string) => findOne(`e.slug = $1 and e.status = 'PUBLISHED'`, [slug]),

    /** How one of the author's own effects will look, whatever its status. */
    preview: (authorId: string, id: string) => findOne('e.id = $1 and e.author_id = $2', [id, authorId]),

    /** An effect that waits for an admin to look at it. */
    waiting: (id: string) => findOne(`e.id = $1 and e.status = 'IN_REVIEW'`, [id]),

    async listSoftware(): Promise<Software[]> {
      const { rows } = await pool.query<Software>('select slug, name from software order by name');
      return rows;
    },
  };
}

export type EffectRepository = ReturnType<typeof createEffectRepository>;
