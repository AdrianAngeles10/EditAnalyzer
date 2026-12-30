import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runTool, type ToolLimits } from '../media/ffmpeg.ts';

export interface Frames {
  width: number;
  height: number;
  fps: number;
  /** Small gray pictures. That is enough to see changes and movement, and quick to compare. */
  images: Uint8Array[];
  /** The same frames as tiny color pictures, three bytes for each dot. */
  colors: Uint8Array[];
}

const SHORT_SIDE = 144;
const COLOR_SIDE = 12;
const MAX_BYTES = 200 * 1024 ** 2;

/** Rounded to a multiple of 4, because the comparison also uses pictures of a quarter of the size. */
const round4 = (value: number) => Math.max(4, Math.round(value / 4) * 4);

async function split(file: string, size: number): Promise<Uint8Array[]> {
  const bytes = await readFile(file);
  return Array.from({ length: Math.floor(bytes.length / size) }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
}

/** Only for clips that we encoded ourselves. Their frame rate is even and their length is limited. */
export async function readFrames(
  clip: { file: string; width: number; height: number; fps: number },
  folder: string,
  limits: Partial<ToolLimits> = {},
): Promise<Frames> {
  const shrink = SHORT_SIDE / Math.min(clip.width, clip.height);
  const width = round4(clip.width * shrink);
  const height = round4(clip.height * shrink);
  const gray = join(folder, 'frames.gray');
  const color = join(folder, 'frames.rgb');
  await runTool(
    'ffmpeg',
    ['-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file', '-threads', '2', '-i', clip.file,
      '-filter_complex',
      `split[a][b];[a]scale=${width}:${height}:flags=area,format=gray[gray];` +
        `[b]scale=${COLOR_SIDE}:${COLOR_SIDE}:flags=area,format=rgb24[color]`,
      '-map', '[gray]', '-f', 'rawvideo', gray, '-map', '[color]', '-f', 'rawvideo', color],
    { outputBytes: MAX_BYTES, ...limits },
  );
  const [images, colors] = await Promise.all([
    split(gray, width * height),
    split(color, COLOR_SIDE * COLOR_SIDE * 3),
  ]);
  return { width, height, fps: clip.fps, images, colors };
}
