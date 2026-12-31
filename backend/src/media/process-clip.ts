import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { runTool, ToolFailedError, type ToolLimits } from './ffmpeg.ts';
import { CLIP_SECONDS_SLACK, FileError, MAX_CLIP_SECONDS } from './rules.ts';

/** Many previews play at once, so a long clip only shows its start there. */
const PREVIEW_SECONDS = 15;
const MAX_SECONDS = MAX_CLIP_SECONDS + CLIP_SECONDS_SLACK;
const MAX_INPUT_PIXELS = 4096 * 2304;
const CODECS = ['h264', 'hevc', 'vp8', 'vp9', 'av1', 'prores', 'mpeg4'];

// FFmpeg can also open playlists and web addresses. These options limit it to one plain local file.
const SAFE_INPUT = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska'];

const FRAME_RATES = [
  [24000, 1001],
  [24, 1],
  [25, 1],
  [30000, 1001],
  [30, 1],
  [50, 1],
  [60000, 1001],
  [60, 1],
] as const;

export interface ProcessedClip {
  playbackFile: string;
  previewFile: string;
  posterFile: string;
  durationMs: number;
  fpsNum: number;
  fpsDen: number;
  width: number;
  height: number;
}

/** Looks at the first bytes, because a file name can say anything. */
async function looksLikeVideo(file: string): Promise<boolean> {
  const handle = await open(file);
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(12), 0, 12, 0);
    if (bytesRead < 12) return false;
    const isMp4OrMov = ['ftyp', 'moov', 'mdat', 'wide', 'free'].includes(buffer.toString('latin1', 4, 8));
    const isWebm = buffer.readUInt32BE(0) === 0x1a45dfa3;
    return isMp4OrMov || isWebm;
  } finally {
    await handle.close();
  }
}

const probeSchema = z.object({
  streams: z
    .array(
      z.object({
        codec_name: z.string().default('unknown'),
        width: z.number().int(),
        height: z.number().int(),
        avg_frame_rate: z.string(),
      }),
    )
    .min(1),
  format: z.object({ duration: z.coerce.number().optional() }),
});

async function probe(file: string) {
  const output = await runTool(
    'ffprobe',
    [
      '-v', 'error',
      ...SAFE_INPUT,
      '-select_streams', 'V:0',
      '-show_entries', 'stream=codec_name,width,height,avg_frame_rate:format=duration',
      '-of', 'json',
      file,
    ],
    { seconds: 20 },
  );
  const parsed = probeSchema.safeParse(JSON.parse(output));
  if (!parsed.success) throw new FileError('NOT_A_VIDEO', 'no video in the file');
  return { ...parsed.data.streams[0]!, duration: parsed.data.format.duration };
}

/** The common frame rate that keeps every frame of the clip, up to 60 a second. */
export function pickFrameRate(average: string): readonly [number, number] {
  const [num = 0, den = 0] = average.split('/').map(Number);
  const rate = num / den;
  if (!Number.isFinite(rate) || rate <= 0) return [30, 1];
  const exact = FRAME_RATES.find(([n, d]) => Math.abs(n / d / rate - 1) < 0.0002);
  if (exact) return exact;
  // Phones record at slightly uneven rates, such as 29.8 instead of 30.
  return FRAME_RATES.find(([n, d]) => n / d >= rate * 0.99) ?? [60, 1];
}

/** Fits the shorter side within a limit and keeps both sides even, which H.264 needs. */
const fit = (shortSide: number) =>
  `scale=w='if(gt(iw,ih),-2,2*trunc(min(iw,${shortSide})/2))':h='if(gt(iw,ih),2*trunc(min(ih,${shortSide})/2),-2)'`;

export type ClipProcessor = (input: string, folder: string) => Promise<ProcessedClip>;

/**
 * Checks an uploaded clip and makes our own copies of it. Encoding from scratch drops sound,
 * location and other hidden data, along with anything harmful in the original file.
 */
export async function processClip(
  input: string,
  folder: string,
  limits: Partial<ToolLimits> = {},
): Promise<ProcessedClip> {
  if (!(await looksLikeVideo(input))) throw new FileError('NOT_A_VIDEO', 'unknown first bytes');

  const playbackFile = join(folder, 'playback.mp4');
  const previewFile = join(folder, 'preview.mp4');
  const posterFile = join(folder, 'poster.jpg');

  try {
    const source = await probe(input);
    if (!CODECS.includes(source.codec_name)) throw new FileError('UNSUPPORTED', `codec ${source.codec_name}`);
    if (source.width * source.height > MAX_INPUT_PIXELS) {
      throw new FileError('UNSUPPORTED', `picture is ${source.width}x${source.height}`);
    }
    if (source.duration && source.duration > MAX_SECONDS) throw new FileError('TOO_LONG', `${source.duration} seconds`);

    const [fpsNum, fpsDen] = pickFrameRate(source.avg_frame_rate);
    const encode = ['-an', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-c:v', 'libx264',
      '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-threads', '2', '-movflags', '+faststart'];

    await runTool(
      'ffmpeg',
      [
        '-v', 'error', '-nostdin', '-y', '-threads', '2',
        ...SAFE_INPUT,
        '-i', input,
        '-map', '0:V:0',
        // The length written in the file can be wrong, so stop shortly after the limit and measure.
        '-t', String(MAX_CLIP_SECONDS + 1),
        // An even frame rate and frequent keyframes are what make stepping frame by frame exact.
        '-vf', `scale=iw*sar:ih,setsar=1,${fit(1080)},fps=${fpsNum}/${fpsDen}`,
        ...encode,
        '-crf', '21', '-bf', '0', '-g', String(Math.max(6, Math.round(fpsNum / fpsDen / 5))),
        playbackFile,
      ],
      limits,
    );

    const result = await probe(playbackFile);
    const frames = Math.round(((result.duration ?? 0) * fpsNum) / fpsDen);
    const durationMs = Math.round((frames * 1000 * fpsDen) / fpsNum);
    if (frames < 1) throw new FileError('UNREADABLE', 'no frames');
    if (durationMs > MAX_SECONDS * 1000) throw new FileError('TOO_LONG', `${durationMs} ms`);

    await runTool(
      'ffmpeg',
      ['-v', 'error', '-nostdin', '-y', '-i', playbackFile, '-t', String(PREVIEW_SECONDS), '-vf', `${fit(360)},fps=fps='min(source_fps,30)'`,
        ...encode, '-crf', '28', previewFile],
      limits,
    );
    await runTool(
      'ffmpeg',
      ['-v', 'error', '-nostdin', '-y', '-ss', String((Math.min(durationMs, PREVIEW_SECONDS * 1000) / 1000) * 0.4), '-i', previewFile,
        '-frames:v', '1', '-q:v', '4', posterFile],
      limits,
    );

    const { width, height } = result;
    return { playbackFile, previewFile, posterFile, durationMs, fpsNum, fpsDen, width, height };
  } catch (error) {
    // The file passed the first check but FFmpeg cannot make sense of it.
    if (error instanceof ToolFailedError) throw new FileError('UNREADABLE', error.message);
    throw error;
  }
}
