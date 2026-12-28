import { open } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { runTool, ToolFailedError } from './ffmpeg.ts';
import { FileError } from './rules.ts';

const MAX_PIXELS = 40_000_000;
const MAX_WIDTH = 1600;

export interface ProcessedImage {
  file: string;
  width: number;
  height: number;
}

export type ImageProcessor = (input: string, folder: string) => Promise<ProcessedImage>;

/** Picks the reader from the first bytes, so FFmpeg never has to guess what the file is. */
async function readerFor(file: string): Promise<string> {
  const handle = await open(file);
  try {
    const { buffer } = await handle.read(Buffer.alloc(12), 0, 12, 0);
    if (buffer.readUInt32BE(0) === 0x89504e47) return 'png_pipe';
    if (buffer.readUIntBE(0, 3) === 0xffd8ff) return 'jpeg_pipe';
    if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return 'webp_pipe';
    throw new FileError('NOT_A_PICTURE', 'unknown first bytes');
  } finally {
    await handle.close();
  }
}

const sizeSchema = z.object({
  streams: z.array(z.object({ width: z.number().int().min(1), height: z.number().int().min(1) })).length(1),
});

async function sizeOf(file: string, reader: string) {
  const output = await runTool(
    'ffprobe',
    ['-v', 'error', '-protocol_whitelist', 'file', '-f', reader, '-show_entries', 'stream=width,height', '-of', 'json', file],
    { seconds: 20 },
  );
  const parsed = sizeSchema.safeParse(JSON.parse(output));
  if (!parsed.success) throw new FileError('UNREADABLE', 'no size');
  return parsed.data.streams[0]!;
}

/** Draws the picture again as a clean PNG, without location or other hidden data. */
export async function processImage(input: string, folder: string): Promise<ProcessedImage> {
  const reader = await readerFor(input);
  try {
    const source = await sizeOf(input, reader);
    if (source.width * source.height > MAX_PIXELS) {
      throw new FileError('UNSUPPORTED', `picture is ${source.width}x${source.height}`);
    }
    const file = join(folder, 'picture.png');
    await runTool(
      'ffmpeg',
      ['-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file', '-f', reader, '-i', input,
        '-frames:v', '1', '-map_metadata', '-1', '-vf', `scale='min(iw,${MAX_WIDTH})':-1`, '-pix_fmt', 'rgba', file],
      { seconds: 30 },
    );
    return { file, ...(await sizeOf(file, 'png_pipe')) };
  } catch (error) {
    if (error instanceof ToolFailedError) throw new FileError('UNREADABLE', error.message);
    throw error;
  }
}
