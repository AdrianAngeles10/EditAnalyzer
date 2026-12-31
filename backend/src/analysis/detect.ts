import type { ClipAnalysis, FindingType } from '../../../frontend/src/api/types.ts';
import type { Frames } from './frames.ts';
import { createComparer, type Comparison, type Motion } from './motion.ts';
import { followPicture } from './track.ts';

export const FINDING_TYPES: FindingType[] = ['CUT', 'ONE_FRAMER', 'FLASH', 'SHAKE', 'ZOOM', 'SLIDE', 'SPIN'];

interface Span {
  start: number;
  end: number;
}

const ONE_FRAMER_SECONDS = 0.04;
const FLASH_SECONDS = 0.5;

/** Two pictures that show different things. */
const different = ({ alike, motion }: Comparison) => alike < (motion ? 0.25 : 0.45);

/** Also notices when the shapes stay in place but all colors change at once. */
const unrelated = (step: Comparison) => different(step) || (step.alike < 0.7 && step.colorChange > 20);

function brightness(image: Uint8Array) {
  let sum = 0;
  let squares = 0;
  for (const value of image) {
    sum += value;
    squares += value * value;
  }
  const mean = sum / image.length;
  return { mean, contrast: Math.sqrt(Math.max(0, squares / image.length - mean * mean)) };
}

export function analyze(frames: Frames): ClipAnalysis {
  const { fps, images } = frames;
  const count = images.length;
  if (count < 2) return { findings: [], track: images.map(() => [0, 0, 1, 0, 1]) };
  const compare = createComparer(frames);
  const steps: Comparison[] = [{ motion: null, alike: 1, colorChange: 0 }];
  for (let i = 1; i < count; i++) steps.push(compare(i - 1, i));

  const flashes = findFlashes(images, steps, fps);
  const { cuts, oneFramers } = findCuts(steps, flashes, compare, count, fps);

  // Movement is unknown where the picture jumps to something else or is covered by a flash.
  const motions = steps.map((step, i) =>
    unrelated(step) || flashes.some(({ start, end }) => i >= start && i <= end) ? null : step.motion,
  );
  const spans: Record<FindingType, Span[]> = {
    CUT: cuts,
    ONE_FRAMER: oneFramers,
    FLASH: flashes,
    SHAKE: findShakes(motions, cuts, fps),
    ZOOM: findRuns(motions, fps, ({ scale }) => [Math.log(scale), 0], { slowest: 0.15, total: 0.1, turns: true }),
    SLIDE: findRuns(motions, fps, ({ x, y }) => [x, y], { slowest: 0.2, total: 0.2, turns: false }),
    SPIN: findRuns(motions, fps, ({ angle }) => [angle, 0], { slowest: 0.25, total: 0.2, turns: false }),
  };
  const findings = FINDING_TYPES.flatMap((type) =>
    spans[type].map(({ start, end }) => ({
      type,
      // Rounded down like every stored frame time, see frameStartMs in the website.
      startMs: Math.floor((start * 1000) / fps),
      endMs: Math.floor((end * 1000) / fps),
    })),
  ).sort((a, b) => a.startMs - b.startMs || FINDING_TYPES.indexOf(a.type) - FINDING_TYPES.indexOf(b.type));
  return { findings, track: followPicture(steps, compare, { cuts, oneFramers, flashes }) };
}

/** A sudden jump in brightness that washes out the picture and then fades away. */
function findFlashes(images: Uint8Array[], steps: Comparison[], fps: number): Span[] {
  const levels = images.map(brightness);
  const longest = Math.round(FLASH_SECONDS * fps);
  const flashes: Span[] = [];
  for (let start = 0; start < levels.length - 1; start++) {
    const peak = levels[start]!;
    if (start > 0 && peak.mean - levels[start - 1]!.mean < 30) continue;
    const nearlyWhite = peak.contrast < 15 && peak.mean > 200;
    let end = start + 1;
    // Follows the fading for as long as it is the same picture. A white frame matches nothing.
    while (
      end < levels.length &&
      end - start <= longest &&
      levels[end - 1]!.mean - levels[end]!.mean > 2 &&
      (!different(steps[end]!) || (end === start + 1 && nearlyWhite))
    ) {
      end++;
    }
    end--;
    const after = levels[end]!;
    if (end > start && peak.mean - after.mean > 30 && after.contrast > peak.contrast * 1.25) {
      flashes.push({ start, end });
      start = end;
    }
  }
  return flashes;
}

/**
 * Splits the clip where the picture jumps to something else. A piece of a single frame is a
 * one-framer, and only counts as a cut when the picture after it differs from the one before it.
 */
function findCuts(
  steps: Comparison[],
  flashes: Span[],
  compare: (from: number, to: number) => Comparison,
  count: number,
  fps: number,
) {
  // A flash hides whether there is a cut below it, so it is one wide jump from its start to its end.
  const jumps = [
    ...flashes.map(({ start, end }) => ({ at: start, next: end })),
    ...steps.flatMap((step, i) =>
      i > 0 && unrelated(step) && !flashes.some(({ start, end }) => i >= start && i <= end) ? [{ at: i, next: i }] : [],
    ),
  ].sort((a, b) => a.at - b.at);

  const longest = Math.max(1, Math.round(ONE_FRAMER_SECONDS * fps));
  const cuts: Span[] = [];
  const oneFramers: Span[] = [];
  for (let first = 0; first < jumps.length; first++) {
    let last = first;
    while (last + 1 < jumps.length) {
      const length = jumps[last + 1]!.at - jumps[last]!.next;
      if (length < 1 || length > longest) break;
      const start = jumps[last]!.next;
      // Between two one-framers the real picture can also be there for a single frame.
      const goesOn = [jumps[first]!.at - 1, jumps[last + 1]!.next].some(
        (i) => i >= 0 && i < count && last > first && !unrelated(compare(start, i)),
      );
      if (!goesOn) oneFramers.push({ start, end: jumps[last + 1]!.at });
      last++;
    }
    const before = jumps[first]!.at - 1;
    const { at, next } = jumps[last]!;
    const plain = first === last && at === next;
    if (before >= 0 && next < count && (plain || unrelated(compare(before, next)))) cuts.push({ start: at, end: at + 1 });
    first = last;
  }
  return { cuts, oneFramers };
}

/** Quick jumps that keep changing direction. */
function findShakes(motions: (Motion | null)[], cuts: Span[], fps: number): Span[] {
  const reach = Math.max(2, Math.round(fps * 0.07));
  const gap = Math.round(fps * 0.14);
  const turns: number[] = [];
  let last = -Infinity;
  for (let i = 0; i < motions.length; i++) {
    const motion = motions[i];
    if (!motion || Math.hypot(motion.x, motion.y) < 0.012) continue;
    const before = i - last <= reach ? motions[last] : null;
    if (before) {
      const lengths = Math.hypot(motion.x, motion.y) * Math.hypot(before.x, before.y);
      if ((motion.x * before.x + motion.y * before.y) / lengths < -0.3) turns.push(i);
    }
    last = i;
  }
  const shakes: Span[] = [];
  for (let from = 0; from < turns.length; ) {
    let to = from;
    while (
      to + 1 < turns.length &&
      turns[to + 1]! - turns[to]! <= gap &&
      !cuts.some(({ start }) => start > turns[to]! && start <= turns[to + 1]!)
    ) {
      to++;
    }
    if (to - from >= 2) shakes.push({ start: turns[from]! - 1, end: turns[to]! + 1 });
    from = to + 1;
  }
  return shakes;
}

interface RunRules {
  /** How much has to change per second to count at all. */
  slowest: number;
  /** How much has to change altogether. */
  total: number;
  /** Whether going there and straight back is one movement, like a zoom that pulses. */
  turns: boolean;
}

/** Movement that keeps going the same way for a while. */
function findRuns(
  motions: (Motion | null)[],
  fps: number,
  measure: (motion: Motion) => [number, number],
  { slowest, total, turns }: RunRules,
): Span[] {
  const pause = Math.max(1, Math.round(fps * 0.05));
  const runs: Span[] = [];
  let start = -1;
  let last = -1;
  let sum: [number, number] = [0, 0];

  const close = () => {
    if (start >= 0 && Math.hypot(...sum) >= total) {
      const previous = runs.at(-1);
      if (turns && previous && start - previous.end <= Math.round(fps * 0.1)) previous.end = last + 1;
      else runs.push({ start, end: last + 1 });
    }
    start = -1;
    sum = [0, 0];
  };

  for (let i = 0; i < motions.length; i++) {
    const motion = motions[i];
    const [x, y] = motion ? measure(motion) : [0, 0];
    const speed = Math.hypot(x, y);
    if (speed * fps < slowest) {
      if (start >= 0 && i - last > pause) close();
      continue;
    }
    const sameWay = start < 0 || (x * sum[0] + y * sum[1]) / (speed * Math.hypot(...sum)) > 0.7;
    if (!sameWay) close();
    if (start < 0) start = i;
    last = i;
    sum = [sum[0] + x, sum[1] + y];
  }
  close();
  return runs;
}
