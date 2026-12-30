import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import type { Finding, FindingType } from '../../../frontend/src/api/types.ts';
import { processClip } from '../media/process-clip.ts';
import { detect, FINDING_TYPES } from './detect.ts';
import { readFrames } from './frames.ts';

// Measures how often the detection is right. Needs FFmpeg on Linux, like the worker.
// Usage: node src/analysis/score.ts <folder> [--details]
// The folder holds clips and an effects.json that says what is in each clip and when.

const folder = process.argv[2];
if (!folder) {
  console.error('Usage: node src/analysis/score.ts <folder> [--details]');
  process.exit(1);
}
const details = process.argv.includes('--details');

const clips = z
  .array(
    z.object({
      file: z.string(),
      effects: z.array(z.object({ type: z.string(), startMs: z.number(), endMs: z.number() })),
    }),
  )
  .parse(JSON.parse(await readFile(join(folder, 'effects.json'), 'utf8')));

/** Single moments must be right to about a frame. Longer effects must overlap with the real one. */
function matches(found: Finding, real: { type: string; startMs: number; endMs: number }) {
  if (found.type !== real.type) return false;
  if (found.type === 'CUT' || found.type === 'ONE_FRAMER') return Math.abs(found.startMs - real.startMs) <= 40;
  return found.startMs < real.endMs + 40 && found.endMs > real.startMs - 40;
}

const totals = new Map(FINDING_TYPES.map((type) => [type, { real: 0, found: 0, wrong: 0 }]));
for (const clip of clips) {
  const work = await mkdtemp(join(tmpdir(), 'score-'));
  try {
    const { playbackFile, width, height, fpsNum, fpsDen } = await processClip(join(folder, clip.file), work);
    const frames = await readFrames({ file: playbackFile, width, height, fps: fpsNum / fpsDen }, work);
    const extra = detect(frames);
    const missed = [];
    for (const real of clip.effects) {
      const total = totals.get(real.type as FindingType);
      if (!total) continue; // Something the detection does not look for yet.
      total.real++;
      const index = extra.findIndex((finding) => matches(finding, real));
      if (index < 0) {
        missed.push(real);
        continue;
      }
      total.found++;
      extra.splice(index, 1);
    }
    for (const { type } of extra) totals.get(type)!.wrong++;
    if (details && (missed.length || extra.length)) {
      const list = (items: { type: string; startMs: number; endMs: number }[]) =>
        items.map(({ type, startMs, endMs }) => `${type} ${startMs}-${endMs}`).join(', ') || 'none';
      console.log(`${clip.file}\n  missed: ${list(missed)}\n  wrong:  ${list(extra)}`);
    }
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

console.log(`${clips.length} clips`);
for (const [type, { real, found, wrong }] of totals) {
  console.log(`${type.padEnd(11)} found ${found} of ${real}, and ${wrong} that are not there`);
}
