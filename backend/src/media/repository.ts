import type { Pool } from 'pg';
import type { UploadedClip, UploadStatus } from '../../../frontend/src/api/types.ts';
import { addJob, inTransaction } from '../jobs/queue.ts';

interface ClipRow {
  id: string;
  status: UploadStatus;
  file_name: string;
  error_code: UploadedClip['problem'];
  created_at: Date;
  size_bytes: string;
  playback_key: string | null;
  preview_key: string | null;
  poster_key: string | null;
}

const COLUMNS = 'id, status, file_name, error_code, created_at, size_bytes, playback_key, preview_key, poster_key';
const MAX_LISTED = 200;

/** Every query is limited to one person's own clips by owner_id. */
export function createMediaRepository(pool: Pool, mediaBaseUrl: string) {
  const toClip = (row: ClipRow): UploadedClip => ({
    id: row.id,
    status: row.status,
    fileName: row.file_name,
    problem: row.status === 'FAILED' ? row.error_code : null,
    createdAt: row.created_at.toISOString(),
    preview:
      row.status === 'READY'
        ? {
            playbackUrl: `${mediaBaseUrl}/${row.playback_key}`,
            previewUrl: `${mediaBaseUrl}/${row.preview_key}`,
            posterUrl: `${mediaBaseUrl}/${row.poster_key}`,
          }
        : null,
  });

  return {
    async start(ownerId: string, fileName: string, sizeBytes: number): Promise<UploadedClip> {
      const { rows } = await pool.query<ClipRow>(
        `insert into media_assets (kind, owner_id, status, file_name, size_bytes, rights_confirmed_at)
         values ('CLIP', $1, 'AWAITING_UPLOAD', $2, $3, now())
         returning ${COLUMNS}`,
        [ownerId, fileName, sizeBytes],
      );
      return toClip(rows[0]!);
    },

    async find(ownerId: string, id: string): Promise<(UploadedClip & { sizeBytes: number }) | null> {
      const { rows } = await pool.query<ClipRow>(
        `select ${COLUMNS} from media_assets
         where id = $2 and owner_id = $1 and kind = 'CLIP' and status <> 'REMOVED'`,
        [ownerId, id],
      );
      return rows[0] ? { ...toClip(rows[0]), sizeBytes: Number(rows[0].size_bytes) } : null;
    },

    async list(ownerId: string): Promise<UploadedClip[]> {
      const { rows } = await pool.query<ClipRow>(
        `select ${COLUMNS} from media_assets
         where owner_id = $1 and kind = 'CLIP' and status not in ('REMOVED', 'AWAITING_UPLOAD')
         order by created_at desc
         limit ${MAX_LISTED}`,
        [ownerId],
      );
      return rows.map(toClip);
    },

    /** Moves a clip into the queue. False when it is not in the expected state any more. */
    queue: (ownerId: string, id: string, from: 'AWAITING_UPLOAD' | 'FAILED') =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update media_assets set status = 'QUEUED', error_code = null
           where id = $2 and owner_id = $1 and status = $3 and (status <> 'FAILED' or error_code = 'TEMPORARY')`,
          [ownerId, id, from],
        );
        if (rowCount !== 1) return false;
        await addJob(client, 'PROCESS_CLIP', id);
        return true;
      }),

    /** Hides the clip at once and leaves deleting the files to the worker. False when an effect uses it. */
    remove: (ownerId: string, id: string) =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update media_assets m set status = 'REMOVED'
           where id = $2 and owner_id = $1 and status <> 'REMOVED'
             and not exists (select 1 from effects e where e.clip_id = m.id)`,
          [ownerId, id],
        );
        if (rowCount !== 1) return false;
        await addJob(client, 'DELETE_FILES', id);
        return true;
      }),
  };
}

export type MediaRepository = ReturnType<typeof createMediaRepository>;
