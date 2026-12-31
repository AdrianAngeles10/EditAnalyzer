import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import type { Card, Finding, FindingType, TrackFrame } from '../../../frontend/src/api/types.ts';
import { processClip } from '../media/process-clip.ts';
import { analyze, FINDING_TYPES } from './detect.ts';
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
      motion: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()])).optional(),
      cards: z.array(z.array(z.object({ corners: z.array(z.number()), turn: z.array(z.number()) }))).optional(),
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

type Place = readonly [x: number, y: number, scale: number, angle: number];
const errors = { position: [] as number[], scale: [] as number[], angle: [] as number[] };
let unmeasured = 0;

/** Compares the measured movement with the real one, in the frames where an effect moves the picture. */
function checkTrack(real: Place[], track: TrackFrame[], effects: { type: string; startMs: number; endMs: number }[]) {
  const frameMs = track.length > 300 ? 1000 / 60 : 1000 / 30;
  const cuts = effects.filter(({ type }) => type === 'CUT').map(({ startMs }) => Math.round(startMs / frameMs));
  const starts = [0, ...cuts, track.length];
  for (let n = 0; n + 1 < starts.length; n++) {
    // The track may rest at another frame than the real movement does, so compare from its rest.
    const shot = Array.from({ length: starts[n + 1]! - starts[n]! }, (_, i) => starts[n]! + i);
    const rest = shot.findLast((i) => track[i]?.[0] === 0 && track[i]?.[1] === 0 && track[i]?.[2] === 1 && track[i]?.[4]);
    if (rest === undefined || !real[rest]) continue;
    const [rx, ry, rs, ra] = real[rest];
    for (const i of shot) {
      const [x, y, scale, angle, measured] = track[i]!;
      const now = real[i];
      if (!now || (now[0] === rx && now[1] === ry && now[2] === rs && now[3] === ra)) continue;
      if (!measured) {
        unmeasured++;
        continue;
      }
      const size = now[2] / rs;
      const turn = now[3] - ra;
      const tx = now[0] - size * (Math.cos(turn) * rx - Math.sin(turn) * ry);
      const ty = now[1] - size * (Math.sin(turn) * rx + Math.cos(turn) * ry);
      errors.position.push(Math.hypot(x - tx, y - ty) * 1080);
      errors.scale.push(Math.abs(scale / size - 1) * 100);
      errors.angle.push((Math.abs(angle - turn) * 180) / Math.PI);
    }
  }
}

const cardErrors = { corner: [] as number[], turn: [[], [], []] as number[][], wrongCount: 0, frames: 0 };

/** Compares the cards in every frame with the real ones. */
function checkCards(real: { corners: number[]; turn: number[] }[][], found: Card[][]) {
  for (const [i, list] of real.entries()) {
    cardErrors.frames++;
    if (list.length !== found[i]?.length) {
      cardErrors.wrongCount++;
      continue;
    }
    for (const [k, card] of list.entries()) {
      const { corners, turn } = found[i]![k]!;
      for (let c = 0; c < 8; c += 2) {
        cardErrors.corner.push(Math.hypot(corners[c]! - card.corners[c]!, corners[c + 1]! - card.corners[c + 1]!) * 1080);
      }
      if (turn) [turn.rx, turn.ry, turn.rz].forEach((angle, a) => cardErrors.turn[a]!.push(Math.abs(angle - card.turn[a]!)));
    }
  }
}

const totals = new Map(FINDING_TYPES.map((type) => [type, { real: 0, found: 0, wrong: 0 }]));
for (const clip of clips) {
  const work = await mkdtemp(join(tmpdir(), 'score-'));
  try {
    const { playbackFile, width, height, fpsNum, fpsDen } = await processClip(join(folder, clip.file), work);
    const frames = await readFrames({ file: playbackFile, width, height, fps: fpsNum / fpsDen }, work);
    const { findings: extra, track, cards } = analyze(frames);
    if (clip.cards) checkCards(clip.cards, cards);
    if (clip.motion) checkTrack(clip.motion, track, clip.effects);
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

const part = (values: number[], share: number) => values.toSorted((a, b) => a - b)[Math.floor(values.length * share)]!;
const show = (values: number[], unit: string) =>
  `half within ${part(values, 0.5).toFixed(1)}${unit}, 9 of 10 within ${part(values, 0.9).toFixed(1)}${unit}`;
if (errors.position.length) {
  console.log(`\nMovement in ${errors.position.length} moving frames (${unmeasured} more could not be measured)`);
  console.log(`Position in a 1080 wide clip: ${show(errors.position, ' px')}`);
  console.log(`Scale: ${show(errors.scale, '%')}`);
  console.log(`Rotation: ${show(errors.angle, ' degrees')}`);
}
if (cardErrors.frames) {
  const { frames, wrongCount, corner, turn } = cardErrors;
  console.log(`\nCards: the right number in ${frames - wrongCount} of ${frames} frames`);
  console.log(`Corners in a 1080 wide clip: ${show(corner, ' px')}`);
  for (const [i, axis] of ['X', 'Y', 'Z'].entries()) console.log(`${axis} rotation: ${show(turn[i]!, ' degrees')}`);
}
