import type { TrackFrame } from '../../../frontend/src/api/types.ts';
import type { Comparison, Motion } from './motion.ts';

interface Span {
  start: number;
  end: number;
}

const STILL: Motion = { x: 0, y: 0, scale: 1, angle: 0 };

/** First one movement and then another. */
function join(first: Motion, then: Motion): Motion {
  const cos = Math.cos(then.angle) * then.scale;
  const sin = Math.sin(then.angle) * then.scale;
  return {
    x: cos * first.x - sin * first.y + then.x,
    y: sin * first.x + cos * first.y + then.y,
    scale: first.scale * then.scale,
    angle: first.angle + then.angle,
  };
}

function between(a: Motion, b: Motion, part: number): Motion {
  const mix = (from: number, to: number) => from + (to - from) * part;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), scale: mix(a.scale, b.scale), angle: mix(a.angle, b.angle) };
}

const isStill = (motion: Motion | null) =>
  motion !== null &&
  Math.hypot(motion.x, motion.y) < 0.002 &&
  Math.abs(motion.scale - 1) < 0.003 &&
  Math.abs(motion.angle) < 0.003;

/**
 * The frame a shot rests at: the last frame of its longest quiet stretch. Positions are measured from
 * there, because that is what an editor sees as "no effect".
 */
function restingFrame(motions: (Motion | null)[], usable: (i: number) => boolean, { start, end }: Span): number {
  let best = -1;
  let longest = 0;
  let length = 0;
  let last = -1;
  for (let i = start; i < end; i++) {
    if (!usable(i)) {
      length = 0;
      continue;
    }
    last = i;
    length = i > start && isStill(motions[i]!) ? length + 1 : 0;
    if (length > longest) {
      longest = length;
      best = i;
    }
  }
  // A shot that never rests ends where it was going.
  return best >= 0 ? best : last;
}

/**
 * Where the picture is in every frame, compared to where its shot rests. Frames that cannot be
 * measured, such as those under a flash, are filled in from their neighbors.
 */
export function followPicture(
  steps: Comparison[],
  compare: (from: number, to: number) => Comparison,
  { cuts, oneFramers, flashes }: { cuts: Span[]; oneFramers: Span[]; flashes: Span[] },
): TrackFrame[] {
  const count = steps.length;
  const covered = (i: number) => [...oneFramers, ...flashes].some(({ start, end }) => i >= start && i < end);
  const usable = (i: number) => !covered(i);
  const motions = steps.map(({ motion }, i) => (usable(i) && i > 0 && usable(i - 1) ? motion : null));
  const track: TrackFrame[] = [];

  const starts = [0, ...cuts.map(({ start }) => start)];
  starts.forEach((start, n) => {
    const shot = { start, end: starts[n + 1] ?? count };
    const rest = restingFrame(motions, usable, shot);
    const places = new Map<number, Motion>();
    if (rest >= 0) places.set(rest, STILL);

    // Comparing with the resting frame directly keeps small errors from adding up. Where the picture
    // went too far for that, the way there is put together from single steps.
    const measure = (i: number, nearer: number) => {
      const direct = { ...compare(rest, i) };
      const before = places.get(nearer);
      let chained: Motion | null = null;
      if (before && Math.abs(nearer - i) === 1) {
        const step = i > nearer ? steps[i]!.motion : compare(nearer, i).motion;
        if (step) chained = join(before, step);
      }
      if (direct.motion && chained) {
        // A comparison cannot tell a turn from the same turn plus a full round. The steps can.
        const rounds = Math.round((chained.angle - direct.motion.angle) / (2 * Math.PI));
        direct.motion = { ...direct.motion, angle: direct.motion.angle + rounds * 2 * Math.PI };
      }
      const agrees =
        direct.motion &&
        (!chained ||
          (Math.hypot(direct.motion.x - chained.x, direct.motion.y - chained.y) < 0.04 &&
            Math.abs(direct.motion.scale / chained.scale - 1) < 0.05 &&
            Math.abs(direct.motion.angle - chained.angle) < 0.1));
      if (direct.motion && agrees && (chained || direct.alike > 0.5)) places.set(i, direct.motion);
      else if (chained) places.set(i, chained);
    };
    if (rest >= 0) {
      for (let i = rest + 1, nearer = rest; i < shot.end; i++) {
        if (!usable(i)) continue;
        measure(i, nearer);
        if (places.has(i)) nearer = i;
      }
      for (let i = rest - 1, nearer = rest; i >= shot.start; i--) {
        if (!usable(i)) continue;
        measure(i, nearer);
        if (places.has(i)) nearer = i;
      }
    }

    const known = [...places.keys()].sort((a, b) => a - b);
    for (let i = shot.start; i < shot.end; i++) {
      const measured = places.get(i);
      const before = known.findLast((k) => k < i);
      const after = known.find((k) => k > i);
      const place =
        measured ??
        (before !== undefined && after !== undefined
          ? between(places.get(before)!, places.get(after)!, (i - before) / (after - before))
          : (places.get(before ?? after ?? -1) ?? STILL));
      track.push([round(place.x), round(place.y), round(place.scale), round(place.angle), measured ? 1 : 0]);
    }
  });
  return track;
}

const round = (value: number) => Math.round(value * 10_000) / 10_000 || 0;
