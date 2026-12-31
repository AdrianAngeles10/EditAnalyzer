import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Outlines } from './cards.ts';
import { runTool, type ToolLimits } from '../media/ffmpeg.ts';

export interface Frames {
  width: number;
  height: number;
  fps: number;
  /** Small gray pictures. That is enough to see changes and movement, and quick to compare. */
  images: Uint8Array[];
  /** The same frames as tiny color pictures, three bytes for each dot. */
  colors: Uint8Array[];
  /** Larger pictures for finding the exact edges of what is not black. */
  outlines: Outlines;
}

const SHORT_SIDE = 144;
const COLOR_SIDE = 12;
const OUTLINE_SIDE = 240;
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
  const outline = join(folder, 'frames.max');
  const even = (value: number) => Math.round(value / 2) * 2;
  const outlineWidth = even((clip.width * OUTLINE_SIDE) / Math.min(clip.width, clip.height));
  const outlineHeight = even((clip.height * OUTLINE_SIDE) / Math.min(clip.width, clip.height));
  await runTool(
    'ffmpeg',
    ['-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file', '-threads', '2', '-i', clip.file,
      '-filter_complex',
      `split=3[a][b][c];[a]scale=${width}:${height}:flags=area,format=gray[gray];` +
        `[b]scale=${COLOR_SIDE}:${COLOR_SIDE}:flags=area,format=rgb24[color];` +
        `[c]scale=${outlineWidth}:${outlineHeight}:flags=area,format=gbrp,extractplanes=r+g+b[r][g][b1];` +
        '[r][g]blend=all_mode=lighten[rg];[rg][b1]blend=all_mode=lighten,format=gray[outline]',
      '-map', '[gray]', '-f', 'rawvideo', gray, '-map', '[color]', '-f', 'rawvideo', color,
      '-map', '[outline]', '-f', 'rawvideo', outline],
    { outputBytes: MAX_BYTES, ...limits },
  );
  const [images, colors, outlines] = await Promise.all([
    split(gray, width * height),
    split(color, COLOR_SIDE * COLOR_SIDE * 3),
    split(outline, outlineWidth * outlineHeight),
  ]);
  return { width, height, fps: clip.fps, images, colors, outlines: { width: outlineWidth, height: outlineHeight, images: outlines } };
}
