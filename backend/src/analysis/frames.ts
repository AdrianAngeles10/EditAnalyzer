import { readFile, rm } from 'node:fs/promises';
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
  /** The same frames in color, three bytes for each dot, for keys, borders and split colors. */
  pictures: Pictures;
}

export interface Pictures {
  width: number;
  height: number;
  images: Uint8Array[];
}

const SHORT_SIDE = 144;
const COLOR_SIDE = 12;
const OUTLINE_SIDE = 240;
const PICTURE_SIDE = OUTLINE_SIDE / 2;
/** A minute at 60 frames a second in 16:9 needs 370 MB for the largest of the three. */
const MAX_BYTES = 450 * 1024 ** 2;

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
  const even = (value: number) => Math.round((value * OUTLINE_SIDE) / Math.min(clip.width, clip.height) / 2) * 2;
  const outlines = { width: even(clip.width), height: even(clip.height) };
  const pictures = { width: Math.round((outlines.width * PICTURE_SIDE) / OUTLINE_SIDE), height: Math.round((outlines.height * PICTURE_SIDE) / OUTLINE_SIDE) };

  // One after the other, and each file goes as soon as it is read. For a long clip they are large.
  const read = async (filter: string, size: number) => {
    const file = join(folder, 'frames.raw');
    await runTool(
      'ffmpeg',
      ['-v', 'error', '-nostdin', '-y', '-protocol_whitelist', 'file', '-threads', '2', '-i', clip.file,
        '-filter_complex', `${filter}[out]`, '-map', '[out]', '-f', 'rawvideo', file],
      { outputBytes: MAX_BYTES, ...limits },
    );
    const frames = await split(file, size);
    await rm(file);
    return frames;
  };
  const images = await read(`scale=${width}:${height}:flags=area,format=gray`, width * height);
  const colors = await read(`scale=${COLOR_SIDE}:${COLOR_SIDE}:flags=area,format=rgb24`, COLOR_SIDE * COLOR_SIDE * 3);
  const edges = await read(
    `scale=${outlines.width}:${outlines.height}:flags=area,format=gbrp,extractplanes=r+g+b[r][g][b];` +
      '[r][g]blend=all_mode=lighten[rg];[rg][b]blend=all_mode=lighten,format=gray',
    outlines.width * outlines.height,
  );
  const inColor = await read(
    `scale=${pictures.width}:${pictures.height}:flags=area,format=rgb24`,
    pictures.width * pictures.height * 3,
  );
  return {
    width,
    height,
    fps: clip.fps,
    images,
    colors,
    outlines: { ...outlines, images: edges },
    pictures: { ...pictures, images: inColor },
  };
}
