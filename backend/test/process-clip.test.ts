import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { analyzeClip } from '../src/analysis/analyze-clip.ts';
import { runTool, ToolStoppedError } from '../src/media/ffmpeg.ts';
import { pickFrameRate, processClip } from '../src/media/process-clip.ts';

const installed = (tool: string) => spawnSync(tool, ['-version']).error === undefined;
// These need FFmpeg on Linux, like the worker's container. GitHub Actions always runs them.
const canRun = Boolean(process.env.CI) || (process.platform === 'linux' && installed('ffmpeg'));

const root = mkdtempSync(join(tmpdir(), 'process-test-'));
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(root, 'clip-'));
});

afterAll(() => rmSync(root, { recursive: true }));

function makeVideo(name: string, args: string[]) {
  const file = join(folder, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, file]);
  return file;
}

const pattern = (options: string) => ['-f', 'lavfi', '-i', `testsrc2=${options}`];

interface Probed {
  streams: { codec_type: string; width: number; height: number; nb_read_frames: string }[];
  format: { tags?: Record<string, string> };
}
const inspect = (file: string) =>
  JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', file]).toString(),
  ) as Probed;

describe.runIf(canRun)('processClip', { timeout: 60_000 }, () => {
  it('makes a silent copy with a known frame rate, and drops hidden data', async () => {
    const input = makeVideo('in.mp4', [
      ...pattern('s=640x360:r=30:d=2'), '-f', 'lavfi', '-i', 'sine=d=2', '-shortest',
      '-metadata', 'location=+40.7128-074.0060/', '-metadata', 'title=private', '-pix_fmt', 'yuv420p',
    ]);
    expect(inspect(input).streams).toHaveLength(2);

    const clip = await processClip(input, folder);
    expect(clip).toMatchObject({ durationMs: 2000, fpsNum: 30, fpsDen: 1, width: 640, height: 360 });
    const { streams, format } = inspect(clip.playbackFile);
    expect(streams.map((stream) => stream.codec_type)).toEqual(['video']);
    expect(streams[0]!.nb_read_frames).toBe('60');
    expect(JSON.stringify(format)).not.toMatch(/location|40\.7128|private/);
    expect(inspect(clip.previewFile).streams[0]).toMatchObject({ width: 640, height: 360 });
    expect(inspect(clip.posterFile).streams).toHaveLength(1);
  });

  it('shrinks big vertical clips and keeps 60 frames a second', async () => {
    const input = makeVideo('in.mov', [...pattern('s=1440x2560:r=60:d=0.5'), '-pix_fmt', 'yuv420p', '-preset', 'ultrafast']);
    const clip = await processClip(input, folder);
    expect(clip).toMatchObject({ width: 1080, height: 1920, fpsNum: 60, durationMs: 500 });
    expect(inspect(clip.previewFile).streams[0]).toMatchObject({ width: 360, height: 640, nb_read_frames: '15' });
  });

  it('turns a sideways phone recording upright', async () => {
    const flat = makeVideo('flat.mp4', [...pattern('s=640x360:r=30:d=0.5'), '-pix_fmt', 'yuv420p']);
    const input = makeVideo('in.mp4', ['-display_rotation', '90', '-i', flat, '-c', 'copy']);
    expect(await processClip(input, folder)).toMatchObject({ width: 360, height: 640 });
  });

  it('accepts WebM and odd sizes', async () => {
    const input = makeVideo('in.webm', [...pattern('s=321x241:r=25:d=0.5'), '-c:v', 'libvpx', '-pix_fmt', 'yuv420p']);
    const clip = await processClip(input, folder);
    expect([clip.width % 2, clip.height % 2, clip.fpsNum]).toEqual([0, 0, 25]);
  });

  it('allows 60 seconds and refuses more, with a short preview', async () => {
    const exact = makeVideo('exact.mp4', [...pattern('s=64x64:r=30:d=60'), '-pix_fmt', 'yuv420p']);
    const clip = await processClip(exact, folder);
    expect(clip.durationMs).toBe(60_000);
    expect(inspect(clip.previewFile).streams[0]).toMatchObject({ nb_read_frames: '450' });
    const long = makeVideo('long.mp4', [...pattern('s=64x64:r=30:d=61'), '-pix_fmt', 'yuv420p']);
    await expect(processClip(long, folder)).rejects.toMatchObject({ problem: 'TOO_LONG' });
  });

  it('measures the length itself when the file does not say', async () => {
    // A live WebM has no length written in it.
    const long = makeVideo('live.webm', [...pattern('s=64x64:r=30:d=62'), '-c:v', 'libvpx', '-live', '1']);
    await expect(processClip(long, folder)).rejects.toMatchObject({ problem: 'TOO_LONG' });
  });

  it('looks for effects in a thread of its own', async () => {
    const input = makeVideo('in.mp4', [...pattern('s=320x240:r=30:d=1'), '-pix_fmt', 'yuv420p']);
    const { playbackFile, width, height } = await processClip(input, folder);
    let ticks = 0;
    const ticking = setInterval(() => ticks++, 5);
    const { track } = await analyzeClip({ file: playbackFile, width, height, fps: 30 }, folder);
    clearInterval(ticking);
    expect(track).toHaveLength(30);
    expect(ticks).toBeGreaterThan(5);
    await expect(analyzeClip({ file: 'missing.mp4', width, height, fps: 30 }, folder)).rejects.toThrow();
  });

  it('refuses files that only pretend to be a video', async () => {
    const program = join(folder, 'virus.mp4');
    writeFileSync(program, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(1000)]));
    await expect(processClip(program, folder)).rejects.toMatchObject({ problem: 'NOT_A_VIDEO' });

    // A playlist could make FFmpeg read other files or web addresses.
    const playlist = join(folder, 'playlist.mp4');
    writeFileSync(playlist, '#EXTM3U\n#EXTINF:1,\nfile:///etc/passwd\n');
    await expect(processClip(playlist, folder)).rejects.toMatchObject({ problem: 'NOT_A_VIDEO' });

    const garbage = join(folder, 'garbage.mp4');
    writeFileSync(garbage, Buffer.concat([Buffer.from('\0\0\0\x20ftypisom', 'latin1'), Buffer.alloc(5000, 7)]));
    await expect(processClip(garbage, folder)).rejects.toMatchObject({ problem: 'UNREADABLE' });
  });

  it('refuses sound without a picture', async () => {
    const sound = makeVideo('sound.m4a', ['-f', 'lavfi', '-i', 'sine=d=1']);
    copyFileSync(sound, join(folder, 'sound.mp4'));
    await expect(processClip(join(folder, 'sound.mp4'), folder)).rejects.toMatchObject({ problem: 'NOT_A_VIDEO' });
  });

  it('stops work that takes too long, uses too much memory, or writes too much', async () => {
    const endless = ['-v', 'error', '-re', ...pattern('s=64x64:d=60'), '-f', 'null', '-'];
    await expect(runTool('ffmpeg', endless, { seconds: 1 })).rejects.toBeInstanceOf(ToolStoppedError);

    const input = makeVideo('in.mp4', [...pattern('s=1920x1080:r=30:d=1'), '-pix_fmt', 'yuv420p', '-preset', 'ultrafast']);
    await expect(processClip(input, folder, { memoryBytes: 200 * 1024 ** 2 })).rejects.toThrow();
    await expect(processClip(input, folder, { outputBytes: 10_000 })).rejects.toThrow();
  });
});

it.each([
  ['30/1', 30, 1],
  ['60/1', 60, 1],
  ['24/1', 24, 1],
  ['30000/1001', 30000, 1001],
  ['24000/1001', 24000, 1001],
  ['298/10', 30000, 1001],
  ['15/1', 24000, 1001],
  ['120/1', 60, 1],
  ['0/0', 30, 1],
])('turns a frame rate of %s into %i/%i', (average, num, den) => {
  expect(pickFrameRate(average)).toEqual([num, den]);
});
