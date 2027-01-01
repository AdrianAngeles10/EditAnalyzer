import type { Pool, PoolClient } from 'pg';
import type { AnalysisStatus, Card, ClipAnalysis, Finding, FrameLook, TrackFrame, Upload, UploadKind, UploadStatus } from '../../../frontend/src/api/types.ts';
import { HttpError } from '../errors.ts';
import { addJob, inTransaction } from '../jobs/queue.ts';

interface UploadRow {
  id: string;
  kind: UploadKind;
  status: UploadStatus;
  file_name: string;
  error_code: Upload['problem'];
  created_at: Date;
  size_bytes: string;
  playback_key: string;
  preview_key: string;
  poster_key: string;
  image_key: string;
  duration_ms: number;
  fps_num: number;
  fps_den: number;
  width: number;
  height: number;
  analysis_status: AnalysisStatus;
}

const COLUMNS = `id, kind, status, file_name, error_code, created_at, size_bytes, playback_key, preview_key,
  poster_key, image_key, duration_ms, fps_num, fps_den, width, height, analysis_status`;
const MAX_LISTED = 200;
const JOB_FOR = { CLIP: 'PROCESS_CLIP', CURVE_IMAGE: 'PROCESS_IMAGE' } as const;

/** Checks that an upload is the person's own and ready, and keeps it from being deleted meanwhile. */
export async function holdUpload(client: PoolClient, ownerId: string, id: string, kind: UploadKind, field: string) {
  const { rows } = await client.query<{ duration_ms: number }>(
    `select duration_ms from media_assets
     where id = $1 and owner_id = $2 and kind = $3 and status = 'READY'
     for update`,
    [id, ownerId, kind],
  );
  if (!rows[0]) {
    const message = 'Choose one of your own uploads that is ready.';
    throw new HttpError(400, message, [{ field, message }]);
  }
  return rows[0];
}

/**
 * Hides an upload at once and leaves deleting its files to the worker.
 * Returns false when an effect or a question still uses it.
 */
export async function removeUpload(client: PoolClient, ownerId: string, id: string): Promise<boolean> {
  // Locked first and checked second: a post that is being saved right now with this upload holds
  // the same lock, so the check below sees it.
  await client.query('select 1 from media_assets where id = $1 for update', [id]);
  const { rowCount } = await client.query(
    `update media_assets m set status = 'REMOVED'
     where id = $2 and owner_id = $1 and status <> 'REMOVED'
       and not exists (select 1 from effects e where e.clip_id = m.id)
       and not exists (select 1 from questions q where q.clip_id = m.id)
       and not exists (select 1 from breakdowns b where b.curve_image_id = m.id)`,
    [ownerId, id],
  );
  if (rowCount !== 1) return false;
  await addJob(client, 'DELETE_FILES', id);
  return true;
}

/** Every query is limited to one person's own uploads by owner_id. */
export function createMediaRepository(pool: Pool, mediaBaseUrl: string) {
  const mediaUrl = (key: string) => `${mediaBaseUrl}/${key}`;

  const toUpload = (row: UploadRow): Upload => {
    const ready = row.status === 'READY';
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      fileName: row.file_name,
      problem: row.status === 'FAILED' ? row.error_code : null,
      createdAt: row.created_at.toISOString(),
      clip:
        ready && row.kind === 'CLIP'
          ? {
              playbackUrl: mediaUrl(row.playback_key),
              previewUrl: mediaUrl(row.preview_key),
              posterUrl: mediaUrl(row.poster_key),
              durationMs: row.duration_ms,
              fpsNum: row.fps_num,
              fpsDen: row.fps_den,
              width: row.width,
              height: row.height,
            }
          : null,
      analysis: row.analysis_status,
      imageUrl: ready && row.kind === 'CURVE_IMAGE' ? mediaUrl(row.image_key) : null,
    };
  };

  return {
    async start(ownerId: string, kind: UploadKind, fileName: string, sizeBytes: number): Promise<Upload> {
      const { rows } = await pool.query<UploadRow>(
        `insert into media_assets (kind, owner_id, status, file_name, size_bytes, rights_confirmed_at)
         values ($1, $2, 'AWAITING_UPLOAD', $3, $4, now())
         returning ${COLUMNS}`,
        [kind, ownerId, fileName, sizeBytes],
      );
      return toUpload(rows[0]!);
    },

    async find(ownerId: string, id: string): Promise<{ upload: Upload; sizeBytes: number } | null> {
      const { rows } = await pool.query<UploadRow>(
        `select ${COLUMNS} from media_assets where id = $2 and owner_id = $1 and status <> 'REMOVED'`,
        [ownerId, id],
      );
      return rows[0] ? { upload: toUpload(rows[0]), sizeBytes: Number(rows[0].size_bytes) } : null;
    },

    async listClips(ownerId: string): Promise<Upload[]> {
      const { rows } = await pool.query<UploadRow>(
        `select ${COLUMNS} from media_assets
         where owner_id = $1 and kind = 'CLIP' and status not in ('REMOVED', 'AWAITING_UPLOAD')
         order by created_at desc
         limit ${MAX_LISTED}`,
        [ownerId],
      );
      return rows.map(toUpload);
    },

    /** Moves an upload into the queue. False when it is not in the expected state any more. */
    queue: (ownerId: string, id: string, from: 'AWAITING_UPLOAD' | 'FAILED') =>
      inTransaction(pool, async (client) => {
        const { rows } = await client.query<{ kind: UploadKind }>(
          `update media_assets set status = 'QUEUED', error_code = null
           where id = $2 and owner_id = $1 and status = $3 and (status <> 'FAILED' or error_code = 'TEMPORARY')
           returning kind`,
          [ownerId, id, from],
        );
        if (!rows[0]) return false;
        await addJob(client, JOB_FOR[rows[0].kind], id);
        return true;
      }),

    async analysis(ownerId: string, id: string): Promise<ClipAnalysis> {
      const { rows } = await pool.query<Finding>(
        `select f.type, f.start_ms as "startMs", f.end_ms as "endMs"
         from clip_findings f
         join media_assets m on m.id = f.media_id
         where m.id = $2 and m.owner_id = $1 and m.status = 'READY'
         order by f.start_ms, f.id`,
        [ownerId, id],
      );
      const tracks = await pool.query<{ frames: TrackFrame[]; cards: Card[][]; looks: FrameLook[] }>(
        `select t.frames, t.cards, t.looks from clip_tracks t join media_assets m on m.id = t.media_id
         where m.id = $2 and m.owner_id = $1 and m.status = 'READY'`,
        [ownerId, id],
      );
      return { findings: rows, track: tracks.rows[0]?.frames ?? [], cards: tracks.rows[0]?.cards ?? [], looks: tracks.rows[0]?.looks ?? [] };
    },

    /** Looks for effects in a clip from before this existed, or again after a failure. */
    analyze: (ownerId: string, id: string) =>
      inTransaction(pool, async (client) => {
        const { rowCount } = await client.query(
          `update media_assets set analysis_status = 'WAITING'
           where id = $2 and owner_id = $1 and kind = 'CLIP' and status = 'READY' and analysis_status in ('NONE', 'FAILED')`,
          [ownerId, id],
        );
        if (rowCount !== 1) return false;
        await addJob(client, 'ANALYZE_CLIP', id);
        return true;
      }),

    remove: (ownerId: string, id: string) => inTransaction(pool, (client) => removeUpload(client, ownerId, id)),
  };
}

export type MediaRepository = ReturnType<typeof createMediaRepository>;
