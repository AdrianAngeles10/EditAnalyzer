import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_CLIP_BYTES } from '../../media/rules.ts';
import type { JobContext, JobHandler } from '../handler.ts';

export const findEffectsJob: JobHandler = {
  run: findEffects,
  // The clip itself is still fine to use.
  async giveUp(client, mediaId) {
    await client.query(`update media_assets set analysis_status = 'FAILED' where id = $1`, [mediaId]);
  },
};

async function findEffects({ job, queue, pool, storage, analyzeClip }: JobContext) {
  const { mediaId } = job;
  const { rows } = await pool.query(
    `select playback_key, width, height, fps_num, fps_den from media_assets where id = $1 and status = 'READY'`,
    [mediaId],
  );
  const clip = rows[0];
  // The owner deleted the clip while the job was waiting.
  if (!clip) return void (await queue.finish(job, async () => undefined));

  const folder = await mkdtemp(join(tmpdir(), 'analyze-'));
  try {
    const file = join(folder, 'clip.mp4');
    await storage.downloadMedia(clip.playback_key, file, MAX_CLIP_BYTES * 2);
    const { findings, track, cards, looks } = await analyzeClip(
      { file, width: clip.width, height: clip.height, fps: clip.fps_num / clip.fps_den },
      folder,
    );
    await queue.finish(job, async (client) => {
      await client.query('delete from clip_findings where media_id = $1', [mediaId]);
      await client.query(
        `insert into clip_findings (media_id, type, start_ms, end_ms)
         select $1, type, start_ms, end_ms
         from unnest($2::text[], $3::integer[], $4::integer[]) as f (type, start_ms, end_ms)`,
        [mediaId, findings.map(({ type }) => type), findings.map(({ startMs }) => startMs), findings.map(({ endMs }) => endMs)],
      );
      await client.query(
        `insert into clip_tracks (media_id, frames, cards, looks) values ($1, $2, $3, $4)
         on conflict (media_id) do update set frames = excluded.frames, cards = excluded.cards, looks = excluded.looks`,
        [mediaId, JSON.stringify(track), JSON.stringify(cards), JSON.stringify(looks)],
      );
      await client.query(`update media_assets set analysis_status = 'DONE' where id = $1`, [mediaId]);
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
