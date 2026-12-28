import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { processImage } from '../src/media/process-image.ts';

const canRun = Boolean(process.env.CI) || (process.platform === 'linux' && !spawnSync('ffmpeg', ['-version']).error);
const folder = mkdtempSync(join(tmpdir(), 'image-test-'));

afterAll(() => rmSync(folder, { recursive: true }));

function makeImage(name: string, size: string, extra: string[] = []) {
  const file = join(folder, name);
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${size}`, '-frames:v', '1', ...extra, file]);
  return file;
}

describe.runIf(canRun)('processImage', { timeout: 30_000 }, () => {
  it.each(['in.png', 'in.jpg'])('draws %s again as a clean PNG', async (name) => {
    const image = await processImage(makeImage(name, '640x400', ['-metadata', 'comment=private']), folder);
    expect(image).toMatchObject({ width: 640, height: 400 });
    const bytes = readFileSync(image.file);
    expect(bytes.subarray(1, 4).toString()).toBe('PNG');
    expect(bytes.includes('private')).toBe(false);
  });

  it('shrinks wide pictures', async () => {
    expect(await processImage(makeImage('wide.png', '3200x1000'), folder)).toMatchObject({ width: 1600, height: 500 });
  });

  it.each([
    ['a page with a script', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', 'NOT_A_PICTURE'],
    ['almost nothing', 'x', 'NOT_A_PICTURE'],
    ['a broken PNG', '\x89PNG\r\n\x1a\n and then nonsense', 'UNREADABLE'],
  ])('refuses %s', async (_name, content, problem) => {
    const file = join(folder, 'bad.png');
    writeFileSync(file, content, 'latin1');
    await expect(processImage(file, folder)).rejects.toMatchObject({ problem });
  });
});
