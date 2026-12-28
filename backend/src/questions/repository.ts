import type { Pool, PoolClient } from 'pg';
import type { Answer, QuestionDetail, QuestionInput, QuestionPage } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';
import { inTransaction } from '../jobs/queue.ts';
import { holdUpload } from '../media/repository.ts';

const PAGE_SIZE = 20;
const MAX_ANSWERS = 200;

const noQuestion = () => new HttpError(404, 'This question does not exist.');
const noAnswer = () => new HttpError(404, 'This answer does not exist.');
const notYours = () => new HttpError(403, 'You can only change your own posts.');

/** Finds a question everyone can see, holds it, and makes sure it is the author's own. */
async function lockOwnQuestion(client: PoolClient, authorId: string, id: string) {
  const { rows } = await client.query<{ author_id: string }>(
    `select author_id from questions where id = $1 and status = 'VISIBLE' for update`,
    [id],
  );
  if (!rows[0]) throw noQuestion();
  if (rows[0].author_id !== authorId) throw notYours();
}

/** The author of an answer that everyone can see. */
async function authorOfAnswer(client: Pool | PoolClient, id: string): Promise<string> {
  const { rows } = await client.query<{ author_id: string }>(
    `select a.author_id
     from answers a
     join questions q on q.id = a.question_id
     where a.id = $1 and a.status = 'VISIBLE' and q.status = 'VISIBLE'`,
    [id],
  );
  if (!rows[0]) throw noAnswer();
  return rows[0].author_id;
}

async function checkMoment(client: PoolClient, authorId: string, { clipId, momentMs }: QuestionInput) {
  const clip = await holdUpload(client, authorId, clipId, 'CLIP', 'clipId');
  if (momentMs >= clip.duration_ms) {
    const message = 'Mark a moment inside the clip.';
    throw new HttpError(400, message, [{ field: 'momentMs', message }]);
  }
}

export function createQuestionRepository(pool: Pool, mediaBaseUrl: string) {
  const mediaUrl = (key: string) => `${mediaBaseUrl}/${key}`;

  return {
    async list(page: number, onlyOpen: boolean): Promise<QuestionPage> {
      const visible = `q.status = 'VISIBLE' and (not $1 or q.accepted_answer_id is null)`;
      const count = await pool.query<{ total: number }>(
        `select count(*)::int as total from questions q where ${visible}`,
        [onlyOpen],
      );
      const { rows } = await pool.query(
        `select q.id, q.title, u.username, m.poster_key, q.accepted_answer_id is not null as solved, q.created_at,
           (select count(*)::int from answers a where a.question_id = q.id and a.status = 'VISIBLE') as answers
         from questions q
         join users u on u.id = q.author_id
         join media_assets m on m.id = q.clip_id
         where ${visible}
         order by q.created_at desc, q.id desc
         limit $2 offset $3`,
        [onlyOpen, PAGE_SIZE, (page - 1) * PAGE_SIZE],
      );
      const totalItems = count.rows[0]!.total;
      return {
        items: rows.map((row) => ({
          id: row.id,
          title: row.title,
          author: row.username,
          posterUrl: mediaUrl(row.poster_key),
          answerCount: row.answers,
          solved: row.solved,
          createdAt: row.created_at.toISOString(),
        })),
        page,
        pageSize: PAGE_SIZE,
        totalItems,
        totalPages: Math.ceil(totalItems / PAGE_SIZE),
      };
    },

    /** @param viewerId the logged-in person, or null. Decides what "mine" and "voted" say. */
    async find(id: string, viewerId: string | null): Promise<QuestionDetail | null> {
      const { rows } = await pool.query(
        `select q.*, u.username, m.playback_key, m.poster_key, m.duration_ms, m.fps_num, m.fps_den, m.width, m.height
         from questions q
         join users u on u.id = q.author_id
         join media_assets m on m.id = q.clip_id
         where q.id = $1 and q.status = 'VISIBLE'`,
        [id],
      );
      const row = rows[0];
      if (!row) return null;

      const answers = await pool.query(
        `select a.id, a.body, a.author_id, a.created_at, a.edited_at, u.username,
           (select count(*)::int from answer_votes v where v.answer_id = a.id) as votes,
           exists (select 1 from answer_votes v where v.answer_id = a.id and v.user_id = $2) as voted,
           e.id as effect_id, e.slug, e.status as effect_status
         from answers a
         join users u on u.id = a.author_id
         left join effects e on e.source_answer_id = a.id
         where a.question_id = $1 and a.status = 'VISIBLE'
         order by a.id is not distinct from $3::bigint desc, votes desc, a.created_at, a.id
         limit ${MAX_ANSWERS}`,
        [id, viewerId, row.accepted_answer_id],
      );

      return {
        id: row.id,
        title: row.title,
        body: row.body,
        author: row.username,
        mine: row.author_id === viewerId,
        clipId: row.author_id === viewerId ? row.clip_id : null,
        clip: {
          playbackUrl: mediaUrl(row.playback_key),
          posterUrl: mediaUrl(row.poster_key),
          durationMs: row.duration_ms,
          fpsNum: row.fps_num,
          fpsDen: row.fps_den,
          width: row.width,
          height: row.height,
        },
        momentMs: row.moment_ms,
        createdAt: row.created_at.toISOString(),
        edited: row.edited_at !== null,
        answers: answers.rows.map((answer): Answer => {
          const mine = answer.author_id === viewerId;
          const accepted = answer.id === row.accepted_answer_id;
          return {
            id: answer.id,
            body: answer.body,
            author: answer.username,
            mine,
            accepted,
            votes: answer.votes,
            voted: answer.voted,
            createdAt: answer.created_at.toISOString(),
            edited: answer.edited_at !== null,
            effectSlug: answer.effect_status === 'PUBLISHED' ? answer.slug : null,
            canPromote: mine && accepted && answer.effect_id === null,
          };
        }),
      };
    },

    ask: (authorId: string, input: QuestionInput): Promise<string> =>
      inTransaction(pool, async (client) => {
        await checkMoment(client, authorId, input);
        const { rows } = await client.query<{ id: string }>(
          'insert into questions (author_id, title, body, clip_id, moment_ms) values ($1, $2, $3, $4, $5) returning id',
          [authorId, input.title, input.body, input.clipId, input.momentMs],
        );
        return rows[0]!.id;
      }),

    update: (authorId: string, id: string, input: QuestionInput) =>
      inTransaction(pool, async (client) => {
        await lockOwnQuestion(client, authorId, id);
        await checkMoment(client, authorId, input);
        await client.query(
          'update questions set title = $2, body = $3, clip_id = $4, moment_ms = $5, edited_at = now() where id = $1',
          [id, input.title, input.body, input.clipId, input.momentMs],
        );
      }),

    remove: (authorId: string, id: string) =>
      inTransaction(pool, async (client) => {
        await lockOwnQuestion(client, authorId, id);
        await client.query('delete from questions where id = $1', [id]);
      }),

    /** @param answerId the best answer, or null to take the choice back */
    accept: (authorId: string, id: string, answerId: string | null) =>
      inTransaction(pool, async (client) => {
        await lockOwnQuestion(client, authorId, id);
        if (answerId !== null) {
          const { rowCount } = await client.query(
            `select 1 from answers where id = $1 and question_id = $2 and status = 'VISIBLE'`,
            [answerId, id],
          );
          if (rowCount !== 1) throw noAnswer();
        }
        await client.query('update questions set accepted_answer_id = $2 where id = $1', [id, answerId]);
      }),

    async answer(authorId: string, questionId: string, body: string) {
      const { rowCount } = await pool.query(
        `insert into answers (question_id, author_id, body)
         select id, $2, $3 from questions where id = $1 and status = 'VISIBLE'`,
        [questionId, authorId, body],
      );
      if (rowCount !== 1) throw noQuestion();
    },

    async updateAnswer(authorId: string, id: string, body: string) {
      if ((await authorOfAnswer(pool, id)) !== authorId) throw notYours();
      await pool.query('update answers set body = $3, edited_at = now() where id = $1 and author_id = $2', [
        id,
        authorId,
        body,
      ]);
    },

    async removeAnswer(authorId: string, id: string) {
      if ((await authorOfAnswer(pool, id)) !== authorId) throw notYours();
      await pool.query('delete from answers where id = $1 and author_id = $2', [id, authorId]);
    },

    /** Voting twice, or taking back a vote that is not there, changes nothing. */
    async vote(userId: string, answerId: string, up: boolean): Promise<{ votes: number; voted: boolean }> {
      if ((await authorOfAnswer(pool, answerId)) === userId) {
        throw new HttpError(403, 'You cannot vote for your own answer.');
      }
      await pool.query(
        up
          ? 'insert into answer_votes (answer_id, user_id) values ($1, $2) on conflict do nothing'
          : 'delete from answer_votes where answer_id = $1 and user_id = $2',
        [answerId, userId],
      );
      const { rows } = await pool.query<{ votes: number }>(
        'select count(*)::int as votes from answer_votes where answer_id = $1',
        [answerId],
      );
      return { votes: rows[0]!.votes, voted: up };
    },
  };
}

export type QuestionRepository = ReturnType<typeof createQuestionRepository>;
