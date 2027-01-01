import type { Card, ClipAnalysis, FindingType } from '../../../frontend/src/api/types.ts';
import { compareCards, findCards, steadyTurns } from './cards.ts';
import type { Frames } from './frames.ts';
import { findLooks, likeness } from './effects.ts';
import { lightOf } from './looks.ts';
import { createComparer, details, type Comparison, type Motion } from './motion.ts';
import { remember } from './remember.ts';
import { spansOf, type Span } from './spans.ts';
import { followPicture } from './track.ts';

export const FINDING_TYPES: FindingType[] = [
  'CUT', 'ONE_FRAMER', 'FLASH', 'SHAKE', 'ZOOM', 'SLIDE', 'SPIN', 'TURN', 'PAIR', 'BLACK',
  'BLUR', 'DIRECTIONAL_BLUR', 'RADIAL_BLUR', 'SPIN_BLUR', 'WARP', 'LUMA_KEY', 'COLOR_KEY', 'DISSOLVE', 'DISPLACE',
  'RECOLOR', 'BLACK_WHITE', 'INVERT', 'RGB_SPLIT', 'MOSAIC', 'BORDER',
];

const ONE_FRAMER_SECONDS = 0.04;
const FLASH_SECONDS = 0.5;

/** How alike two cards look when they show the same picture. */
const SAME_CARD = 0.65;
const OTHER_CARD = 0.25;

/** How alike the colors of a frame and their places are when it is the same picture, only blurred. */
const SAME_COLORS = 0.66;
/** How alike two frames are in where they are bright, when it is the same picture. */
const SAME_SHAPES = 0.85;
const SAME_DETAILS = 0.75;
/** The same for all of a dark clip, where it has to be more certain. */
const SAME_DARK = 0.84;

/** Two pictures that show different things. */
const different = ({ alike, motion }: Comparison) => alike < (motion ? 0.25 : 0.45);

/** Also notices when the shapes stay in place but all colors change at once. */
const unrelated = (step: Comparison) => different(step) || (step.alike < 0.7 && step.colorChange > 20);

/** Compares where the colors are, whatever the brightness, from -1 to 1. Blur hardly changes that. */
function colorsAlike({ colors }: Frames) {
  const level = (i: number) => {
    const roots = Float32Array.from(colors[i]!, Math.sqrt);
    const mean = roots.reduce((sum, value) => sum + value, 0) / roots.length;
    const length = Math.sqrt(roots.reduce((sum, value) => sum + (value - mean) ** 2, 0)) || 1;
    return roots.map((value) => (value - mean) / length);
  };
  return (from: number, to: number) => {
    const other = level(to);
    return level(from).reduce((sum, value, i) => sum + value * other[i]!, 0);
  };
}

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
  if (count < 2) return { findings: [], track: images.map(() => [0, 0, 1, 0, 1]), cards: images.map(() => []), looks: images.map(() => ({})) };
  const found = findCards(frames.outlines);
  const { black } = found;
  const dark = isDark(images);
  const compareWhole = createComparer(dark ? brighten(frames) : frames);
  const alikeInColor = colorsAlike(frames);
  const { width: across, height: down } = frames.pictures;
  const shapes = remember((i) => details(lights(i), across, down), 32);
  const lights = remember((i) => lightOf(frames.pictures.images[i]!), 32);
  const compareFaces = compareCards(frames.outlines, found.cards);
  // A card that swings around looks like another picture, until both are seen straight from the front.
  const compare = (from: number, to: number): Comparison => {
    const whole = compareWhole(from, to);
    const face = compareFaces(from, to);
    const plain = [from, to].every((i) => {
      const turn = found.cards[i]!.length === 1 && found.cards[i]![0]!.turn;
      return turn && Math.max(Math.abs(turn.rx), Math.abs(turn.ry)) < 30;
    });
    // Cards of the same shape have the same edges, which can hide that the pictures on them differ.
    if (plain && face !== null && face < OTHER_CARD) return { ...whole, alike: 0 };
    if (unrelated(whole) && face !== null && face > SAME_CARD) return { ...whole, alike: face, colorChange: 0 };
    // The same shapes in other colors, blurred or in squares are still the same picture.
    if (unrelated(whole) && !found.cards[from]!.length && !found.cards[to]!.length) {
      const same = Math.abs(likeness(lights(from), lights(to)));
      if (same > SAME_SHAPES && Math.abs(likeness(shapes(from), shapes(to))) > SAME_DETAILS) return { ...whole, alike: same, colorChange: 0 };
    }
    // Details drown in the dark, so there the colors decide.
    const color = dark && unrelated(whole) ? alikeInColor(from, to) : 0;
    return color > SAME_DARK ? { ...whole, alike: color, colorChange: 0 } : whole;
  };
  const steps: Comparison[] = [{ motion: null, alike: 1, colorChange: 0, bend: 0 }];
  for (let i = 1; i < count; i++) steps.push(compare(i - 1, i));

  // Each ends at the first frame that is not black, or after the last one.
  const blacks = spansOf(black, (value) => value);
  const inBlack = (i: number) => blacks.some(({ start, end }) => i >= start && i <= end);
  const flashes = findFlashes(images, steps, fps).filter(({ start }) => !inBlack(start));
  const { cuts: jumps, oneFramers } = findCuts(steps, flashes, blacks, compare, alikeInColor, count, fps);

  const { looks, cuts, strengths } = findLooks(frames, {
    steps,
    cuts: jumps,
    hanging: (i) => found.cards[i]!.length > 0,
    covered: (i) => [...blacks, ...flashes].some(({ start, end }) => i >= start && i < end),
  });

  const cards = steadyTurns(found.cards, jumps.map(({ start }) => start), frames.outlines.width);

  // Movement is unknown where the picture jumps to something else or is covered by a flash.
  const motions = steps.map((step, i) =>
    unrelated(step) || inBlack(i) || flashes.some(({ start, end }) => i >= start && i <= end)
      ? null
      : i > 0
        ? (cardMotion(cards[i - 1]!, cards[i]!) ?? step.motion)
        : step.motion,
  );
  const turns = steps.map((step, i) =>
    i === 0 || unrelated(step) || inBlack(i) ? null : cardTurn(cards[i - 1]!, cards[i]!),
  );
  const transitions = [...looks.LUMA_KEY, ...looks.COLOR_KEY, ...looks.DISSOLVE, ...looks.DISPLACE];
  const within = (inner: Span, outer: Span[], share = 0.5) =>
    outer.some(({ start, end }) => Math.min(end, inner.end) - Math.max(start, inner.start) >= (inner.end - inner.start) * share);
  const notWarped = (list: Span[]) => list.filter((span) => !within(span, looks.WARP, 0.3));
  const whites = images.map(brightness);
  const isWhite = (i: number) => whites[i]!.mean > 225 && whites[i]!.contrast < 12;
  const spans: Record<FindingType, Span[]> = {
    ...looks,
    CUT: cuts,
    ONE_FRAMER: oneFramers.filter((span) => !within(span, transitions) && !isWhite(span.start)),
    DISPLACE: notWarped(looks.DISPLACE),
    FLASH: joinWhites(flashes, spansOf(images, (_, i) => isWhite(i))),
    SHAKE: findShakes(motions, cuts, fps),
    ZOOM: notWarped(
      findRuns(motions, fps, ({ scale }) => [Math.log(scale), 0], { slowest: 0.15, total: 0.1, turns: true }),
    ),
    SLIDE: findRuns(motions, fps, ({ x, y }) => [x, y], { slowest: 0.2, total: 0.2, turns: false }),
    SPIN: findRuns(motions, fps, ({ angle }) => [angle, 0], { slowest: 0.25, total: 0.2, turns: false }),
    TURN: findRuns(turns, fps, (turn) => turn, { slowest: 60, total: 18, turns: true }).flatMap((span) =>
      splitAt(span, cuts),
    ),
    PAIR: spansOf(cards, (list) => list.length > 1)
      .flatMap((span) => splitAt(span, cuts))
      // Black frames in between do not end it, as long as the same pictures come back.
      .reduce<Span[]>((spans, span) => {
        const last = spans.at(-1);
        const goesOn =
          last &&
          blacks.some(({ start, end }) => start <= last.end && end >= span.start) &&
          !cuts.some(({ start }) => start > last.start && start <= span.start);
        if (goesOn) last.end = span.end;
        else spans.push(span);
        return spans;
      }, []),
    BLACK: blacks,
  };
  const findings = FINDING_TYPES.flatMap((type) =>
    spans[type].map(({ start, end }) => ({
      type,
      // Rounded down like every stored frame time, see frameStartMs in the website.
      startMs: Math.floor((start * 1000) / fps),
      endMs: Math.floor((end * 1000) / fps),
    })),
  ).sort((a, b) => a.startMs - b.startMs || FINDING_TYPES.indexOf(a.type) - FINDING_TYPES.indexOf(b.type));
  return { findings, track: followPicture(steps, compare, { cuts, oneFramers, flashes: [...flashes, ...blacks] }), cards, looks: strengths };
}

function isDark(images: Uint8Array[]) {
  const means = images.map((image) => brightness(image).mean).sort((a, b) => a - b);
  return means[Math.floor(means.length / 2)]! < 40;
}

/** Lifts a dark clip, so that there is something to compare in it. */
function brighten(frames: Frames): Frames {
  const lifted = Uint8Array.from({ length: 256 }, (_, value) => Math.sqrt(value / 255) * 255);
  return { ...frames, images: frames.images.map((image) => image.map((value) => lifted[value]!)) };
}

const splitAt = ({ start, end }: Span, cuts: Span[]): Span[] => {
  const at = [start, ...cuts.map((cut) => cut.start).filter((i) => i > start && i < end), end];
  return at.slice(1).map((next, i) => ({ start: at[i]!, end: next }));
};

/** White frames are flashes too, even when they end at once instead of fading. */
const joinWhites = (flashes: Span[], whites: Span[]): Span[] =>
  [...flashes, ...whites.filter(({ start, end }) => !flashes.some((flash) => flash.start < end && flash.end > start))].sort(
    (a, b) => a.start - b.start,
  );

/** How a card moved, measured by its corners. With two cards it is the movement they share. */
function cardMotion(before: Card[], after: Card[]): Motion | null {
  if (!before.length || before.length !== after.length) return null;
  const moves = before.map(({ turn: a }, i) => {
    const b = after[i]!.turn;
    // Where a card stands on its edge, its size and place say little.
    if (!a || !b || Math.max(Math.abs(a.ry), Math.abs(b.ry), Math.abs(a.rx), Math.abs(b.rx)) > 40) return null;
    return { x: b.x - a.x, y: b.y - a.y, scale: b.scale / a.scale, angle: ((b.rz - a.rz) * Math.PI) / 180 };
  });
  if (moves.some((move) => !move)) return null;
  const mean = (part: keyof Motion) => moves.reduce((sum, move) => sum + move![part], 0) / moves.length;
  return { x: mean('x'), y: mean('y'), scale: mean('scale'), angle: mean('angle') };
}

/** How many degrees a card turned around X and Y. */
function cardTurn(before: Card[], after: Card[]): [number, number] | null {
  if (!before.length || before.length !== after.length) return null;
  let most: [number, number] = [0, 0];
  for (const [i, { turn: a }] of before.entries()) {
    const b = after[i]!.turn;
    if (a && b && Math.hypot(b.rx - a.rx, b.ry - a.ry) > Math.hypot(...most)) most = [b.rx - a.rx, b.ry - a.ry];
  }
  return most;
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
  blacks: Span[],
  compare: (from: number, to: number) => Comparison,
  alikeInColor: (from: number, to: number) => number,
  count: number,
  fps: number,
) {
  // A flash hides whether there is a cut below it, so it is one wide jump from its start to its end.
  const hidden = [...flashes, ...blacks];
  const jumps = [
    ...hidden.map(({ start, end }) => ({ at: start, next: end })),
    ...steps.flatMap((step, i) =>
      i > 0 && unrelated(step) && !hidden.some(({ start, end }) => i >= start && i <= end) ? [{ at: i, next: i }] : [],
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
        (i) => i >= 0 && i < count && (!unrelated(compare(start, i)) || alikeInColor(start, i) > SAME_COLORS),
      );
      if (!goesOn) oneFramers.push({ start, end: jumps[last + 1]!.at });
      last++;
    }
    const before = jumps[first]!.at - 1;
    const { at, next } = jumps[last]!;
    const plain = first === last && at === next;
    // After black frames, the cut is where the new picture shows.
    const cut = blacks.some(({ start }) => start === at) ? jumps[first]!.next : at;
    if (before >= 0 && next < count && (plain || unrelated(compare(before, next)))) cuts.push({ start: cut, end: cut + 1 });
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
function findRuns<T>(
  motions: (T | null)[],
  fps: number,
  measure: (motion: T) => [number, number],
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
