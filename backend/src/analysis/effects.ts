import type { FindingType, FrameLook } from '../../../frontend/src/api/types.ts';
import { sharpnessOf, type Sharpness } from './blur.ts';
import type { Frames } from './frames.ts';
import { isBentBorder, isMosaic, lightOf, lookAtPicture, type Border, type Look } from './looks.ts';
import { mixOf, soften, type Mix } from './mixes.ts';
import type { Comparison } from './motion.ts';
import { remember } from './remember.ts';
import { longRuns, spansOf, type Span } from './spans.ts';

export type LookFinding = Extract<
  FindingType,
  | 'BLUR' | 'DIRECTIONAL_BLUR' | 'RADIAL_BLUR' | 'SPIN_BLUR' | 'WARP' | 'LUMA_KEY' | 'COLOR_KEY' | 'DISSOLVE'
  | 'DISPLACE' | 'RECOLOR' | 'BLACK_WHITE' | 'INVERT' | 'RGB_SPLIT' | 'MOSAIC' | 'BORDER'
>;

type BlurKind = 'BLUR' | 'DIRECTIONAL_BLUR' | 'RADIAL_BLUR' | 'SPIN_BLUR';

const middleOf = (values: number[], share: number) =>
  values.length ? values.toSorted((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]! : 0;

/** Everything that changes how the picture looks rather than where it is. */
export function findLooks(
  frames: Frames,
  { steps, cuts, covered, hanging }: {
    steps: Comparison[];
    cuts: Span[];
    /** Flashes and black frames. */
    covered: (i: number) => boolean;
    /** Pictures that hang in the dark like cards. The dark around them is neither a border nor a key. */
    hanging: (i: number) => boolean;
  },
): { looks: Record<LookFinding, Span[]>; cuts: Span[]; strengths: FrameLook[] } {
  const { fps, pictures, outlines } = frames;
  const count = pictures.images.length;
  const seconds = (value: number) => Math.max(1, Math.round(value * fps));
  const looks = pictures.images.map((_, i) => {
    const look = lookAtPicture(pictures, i);
    return hanging(i) ? { ...look, border: null } : look;
  });
  // Without the pictures between them, what is on both sides of a flash or black frame belongs together.
  const spans = (is: (i: number) => boolean, shortest = 1) =>
    longRuns(spansOf(looks, (_, i) => !covered(i) && is(i)), covered, seconds(0.05)).filter(
      ({ start, end }) => end - start >= shortest,
    );

  // A border that closes in also replaces the picture bit by bit, but by place and not by color.
  const borderSize = (i: number) => sizeOf(looks[i]!.border);
  // Another part of a picture has other colors.
  const travels = (i: number) => Math.hypot(steps[i]?.motion?.x ?? 0, steps[i]?.motion?.y ?? 0) * fps > 0.8;
  const lights = remember((i) => lightOf(pictures.images[i]!), 128);
  const mixes = findMixes(frames, looks, (i) => covered(i) || hanging(i) || travels(i), (a, b) => Math.abs(borderSize(a) - borderSize(b)) < 0.012);
  const { keys, parts } = findKeys(mixes, covered, seconds, frames, (a, b) => likeness(lights(a), lights(b)));
  const keyed = (i: number) => Object.values(keys).flat().some(({ start, end }) => i >= start && i < end);
  const nearKey = (i: number) => [-2, -1, 0, 1, 2].some((step) => keyed(i + step));
  const broken = findBroken(frames, steps, looks, seconds, (i) => covered(i) || hanging(i) || nearKey(i), (a, b) =>
    likeness(lights(a), lights(b)),
  );
  const shots = joinCuts(cuts, [...Object.values(keys).flat(), ...broken], (a, b) => likeness(lights(a), lights(b)), looks.length, seconds(0.12));
  const inside = outlines.images.map((image, i) => withoutBorder(image, outlines.width, outlines.height, looks[i]!.border));
  const mosaic = inside.map(({ image, width, height }) => isMosaic(image, width, height));
  const inverted = findInverted(frames, looks, seconds(1));
  const isInverted = (i: number) => inverted.some(({ start, end }) => i >= start && i < end);
  const { blurs, strengths } = findBlurs(
    inside.map(({ image, width, height }) => sharpnessOf(image, width, height)),
    shots,
    seconds,
    (i) => covered(i) || mosaic[i]! || isInverted(i) || keyed(i),
    (a, b) => likeness(lights(a), lights(b)),
    hanging,
  );

  const border = looks.map(({ border: found }) => found);
  // One that is always there belongs to the clip, not to an effect.
  const alwaysThere = border.filter((found) => found).length > count * 0.9;
  const bent = looks.map((_, i) => {
    const near = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((step) => border[i + step]).filter((found) => found && found.left + found.right > 0.05);
    // A straight line of the same size was already found.
    const known = near[0];
    if (borderSize(i) > 0.05 && borderSize(i) > Math.max(...near.map((found) => sizeOf(found ?? null))) * 0.8) return false;
    return !covered(i) && !hanging(i) && !!known && isBentBorder(pictures.images[i]!, pictures.width, pictures.height, known);
  });

  // A border that stands still around a moving picture looks like a warp to the comparison.
  const warped = (i: number) => bent[i]! || (!hanging(i) && !border[i] && bends(steps, i, seconds(0.12)));
  const colors = middleOf(looks.filter(({ contrast }) => contrast > 12).map(({ colorful }) => colorful), 0.5);
  const gray = (i: number) => looks[i]!.colorful < Math.min(9, colors * 0.4) && looks[i]!.contrast > 10;

  // While a border moves, it takes colors out of the picture.
  const moves = (i: number) => i > 0 && Math.abs(borderSize(i) - borderSize(i - 1)) > 0.012;

  const found = {
    ...blurs,
    WARP: longRuns(spans(warped), covered, seconds(0.15)).filter((span) => span.end - span.start === 1 || !blurs.RADIAL_BLUR.some(({ start, end }) => start < span.end && end > span.start)),
    ...keys,
    // A whip blur between two shots looks broken too.
    DISPLACE: broken.filter(({ start, end }) => !strengths.slice(start, end).some((strength) => strength !== null)),
    RECOLOR: findRecolored(looks, (i) => travels(i) || gray(i) || keyed(i) || warped(i) || isInverted(i) || isInverted(i - 1) || moves(i), shots, fps, covered, (a, b) => likeness(lights(a), lights(b))),
    BLACK_WHITE: spans(gray).filter(({ start, end }) => {
      // Keys and fades lose their color little by little. This effect goes on or off at once.
      const same = (a: number, b: number) => likeness(lights(a), lights(b)) > 0.6;
      const jump = (a: number, b: number) =>
        !!looks[a] && !!looks[b] && looks[b].colorful > Math.max(12, 2.2 * looks[a].colorful) && !nearKey(a) && !nearKey(b);
      return (jump(start, start - 1) && same(start - 1, start)) || (jump(end - 1, end) && same(end - 1, end));
    }),
    INVERT: inverted,
    RGB_SPLIT: spans((i) => looks[i]!.split > 0),
    MOSAIC: spans((i) => mosaic[i]!),
    BORDER: alwaysThere ? [] : spans((i) => border[i] !== null || (bent[i]! && (border[i - 1] ?? border[i + 1]) != null), 3),
  };
  const strengthOf = (i: number): FrameLook => {
    const strength: FrameLook = { ...strengths[i], ...parts.get(i) };
    const warp = found.WARP.find(({ start, end }) => i >= start && i < end);
    if (warp) {
      let bend = 0;
      for (let j = Math.max(1, warp.start); j <= i; j++) bend += steps[j]!.bend;
      if (Math.abs(bend) > 0.005) strength.bend = round(bend);
    }
    const framed = found.BORDER.find(({ start, end }) => i >= start && i < end);
    if (framed) {
      // A side can be missed in a single frame, so this takes the middle of the nearest ones.
      const near = Array.from({ length: framed.end - framed.start }, (_, k) => framed.start + k)
        .filter((j) => border[j])
        .sort((a, b) => Math.abs(a - i) - Math.abs(b - i))
        .slice(0, 5)
        .map((j) => border[j]!);
      const [left, right, top, bottom] = (['left', 'right', 'top', 'bottom'] as const).map((side) =>
        middleOf(near.map((one) => one[side]), 0.5),
      ) as [number, number, number, number];
      const hex = near[0]!.color.map((value) => Math.round(value).toString(16).padStart(2, '0')).join('');
      strength.border = { color: `#${hex}`, left: round(left), right: round(right), top: round(top), bottom: round(bottom) };
    }
    return strength;
  };
  // An effect that goes on and off at once changes everything, but below it is still the same picture.
  const { BLUR, DIRECTIONAL_BLUR, RADIAL_BLUR, SPIN_BLUR, MOSAIC, BLACK_WHITE } = found;
  const over = [BLUR, DIRECTIONAL_BLUR, RADIAL_BLUR, SPIN_BLUR, MOSAIC, BLACK_WHITE]
    .flat()
    .filter(({ start, end }) => start > 0 && end < count && likeness(lights(start - 1), lights(end)) > 0.85);
  const real = shots.filter((cut) => !over.some(({ start, end }) => cut.start === start || cut.start === end));
  return { looks: found, cuts: real, strengths: looks.map((_, i) => strengthOf(i)) };
}

const round = (value: number) => Math.round(value * 1000) / 1000;

const sizeOf = (border: Border | null) => (border ? border.left + border.right + border.top + border.bottom : 0);

/** Only the picture. The straight edges of a border would hide a blur. */
function withoutBorder(image: Uint8Array, width: number, height: number, border: Border | null) {
  if (!border) return { image, width, height };
  const left = border.left ? Math.ceil(border.left * width) + 3 : 0;
  const right = width - (border.right ? Math.ceil(border.right * width) + 3 : 0);
  const top = border.top ? Math.ceil(border.top * height) + 3 : 0;
  const bottom = height - (border.bottom ? Math.ceil(border.bottom * height) + 3 : 0);
  const part = new Uint8Array((right - left) * (bottom - top));
  for (let y = top; y < bottom; y++) part.set(image.subarray(y * width + left, y * width + right), (y - top) * (right - left));
  return { image: part, width: right - left, height: bottom - top };
}

/** One key or dissolve is one effect, even where single frames of it look like another kind. */
function findKeys(
  mixes: (Mix | null)[],
  covered: (i: number) => boolean,
  seconds: (value: number) => number,
  { pictures }: Frames,
  alike: (a: number, b: number) => number,
) {
  const soft = (i: number) => soften(pictures.images[i]!, pictures.width, pictures.height);
  /** A key eats up the picture little by little. A changing word or shape on top does not. */
  const goesAway = ({ start, end }: Span): { i: number; part: FrameLook }[] | null => {
    if (end - start > seconds(1)) return null;
    const [first, last] = [Math.max(0, start - 1), Math.min(mixes.length - 1, end)];
    // A shape that flies through the picture leaves it as it was.
    for (let i = end; i < Math.min(mixes.length, end + seconds(0.8)); i++) if (first < start && alike(first, i) > 0.9) return null;
    const inside = Array.from({ length: end - start }, (_, k) => start + k).filter((i) => !covered(i) && i !== first && i !== last);
    const [before, after] = [soft(first), soft(last)];
    const modes = [
      [before, null, true], [null, after, true], [before, after, false], [before, null, false], [null, after, false],
    ] as const;
    for (const [a, b, sure] of modes) {
      // Bright places weigh more in a mix. Against black, count how much of the picture is there instead.
      const measured = (a && b ? inside : [first, ...inside])
        .map((i) => ({ i, mix: mixOf(soft(i), a, b, pictures) }))
        .filter(({ mix }) => mix.notes.seen)
        .map(({ i, mix: { left: part, notes } }) => ({
          i,
          left: a && b ? part : notes.first! / (notes.first! + notes.second! || 1),
          known: notes.first! + notes.second!,
        }));
      // First try whether nearly everything is either the picture or black.
      if (sure && middleOf(measured.map(({ known }) => known), 0.5) < 0.6) continue;
      const left = measured.map((frame) => frame.left);
      const total = left.length ? left[0]! - left.at(-1)! : 0;
      const between = left.filter((value) => value > 0.1 && value < 0.9).length;
      if (left.length < 2 || Math.abs(total) < 0.15 || (a && b && total < 0) || !between) continue;
      const steps = left.slice(1).map((value, k) => (left[k]! - value) * Math.sign(total));
      // A new word jumps in at once and stays.
      if (left.length > seconds(0.35) && Math.max(...steps) > Math.abs(total) * 0.65) continue;
      if (steps.reduce((sum, step) => sum + Math.max(0, -step), 0) >= Math.max(0.1, Math.abs(total) * 0.3)) continue;
      return measured.map(({ i, left: part }) => ({
        i,
        part: { left: round(Math.max(0, Math.min(1, a ? part : 1 - part))), onto: a && b ? 'next' : 'black' },
      }));
    }
    return null;
  };
  const parts = new Map<number, FrameLook>();
  const kinds = ['LUMA_KEY', 'COLOR_KEY', 'DISSOLVE'] as const;
  const result: Record<(typeof kinds)[number], Span[]> = { LUMA_KEY: [], COLOR_KEY: [], DISSOLVE: [] };
  for (const span of longRuns(spansOf(mixes, (mix) => !!mix?.kind), covered, seconds(0.05))) {
    const inside = mixes.slice(span.start, span.end);
    const [kind, times] = kinds
      .map((name) => [name, inside.filter((mix) => mix?.kind === name).length] as const)
      .sort(([, a], [, b]) => b - a)[0]!;
    const going = times >= (kind === 'DISSOLVE' ? 3 : 2) ? goesAway(span) : null;
    if (!going) continue;
    result[kind].push(span);
    for (const { i, part } of going) if (i >= span.start) parts.set(i, part);
  }
  return { keys: result, parts };
}

/** When one picture turns into another, that is one cut at the end of the transition. */
function joinCuts(cuts: Span[], transitions: Span[], alike: (a: number, b: number) => number, count: number, margin: number): Span[] {
  const during = ({ start, end }: Span) => cuts.filter((cut) => cut.start >= start - 1 && cut.start <= end + margin);
  const kept = new Set(cuts);
  for (const span of transitions) {
    const inside = during(span);
    for (const cut of inside.slice(0, -1)) kept.delete(cut);
    const [before, after] = [Math.max(0, span.start - 1), Math.min(count - 1, span.end + margin - 1)];
    if (!inside.length && alike(before, after) < 0.7) kept.add({ start: span.end, end: span.end + 1 });
  }
  return [...kept].sort((a, b) => a.start - b.start);
}

function findBlurs(
  sharp: Sharpness[],
  cuts: Span[],
  seconds: (value: number) => number,
  skip: (i: number) => boolean,
  alike: (a: number, b: number) => number,
  hanging: (i: number) => boolean,
): { blurs: Record<BlurKind, Span[]>; strengths: (FrameLook | null)[] } {
  const visible = (i: number) => !!sharp[i] && !skip(i) && sharp[i].detail > 12;
  const usual = middleOf(sharp.filter((_, i) => visible(i)).map(({ all }) => all), 0.6);
  const reach = seconds(0.7);
  const shotOf = (i: number) => cuts.findLastIndex(({ start }) => start <= i);
  const strengths: (FrameLook | null)[] = sharp.map(() => null);
  const kinds = sharp.map((now, i): BlurKind | null => {
    if (!visible(i)) return null;
    const blurredBy = (sharpness: number) => round(Math.max(0, Math.min(1, 1 - sharpness)));
    // Compared with the sharpest frame nearby that shows the same.
    let best = now;
    for (let j = Math.max(0, i - reach); j <= Math.min(sharp.length - 1, i + reach); j++) {
      if (visible(j) && sharp[j]!.all > best.all && (shotOf(j) === shotOf(i) ? alike(i, j) > 0.7 : !hanging(i) && alike(i, j) > 0.8)) best = sharp[j]!;
    }
    const known = best.all > now.all * 1.15 && best.all > usual * 0.7;
    const part = (value: number, reference: number) => (value + 0.05) / ((known ? reference : usual) + 0.05);
    const along = now.along.map((value, d) => part(value, best.along[d]!));
    const across = along.map((value, d) => value / along[(d + 4) % 8]!);
    const line = Math.min(...across);
    const outward = part(now.outward, best.outward);
    const around = part(now.around, best.around);
    const strict = known ? 1 : 0.7;
    const lowest = 0.62 * strict;
    if (Math.min(outward, around) < lowest && Math.min(now.outward, now.around) < 0.6 && Math.min(outward / around, around / outward) < Math.min(0.72 * strict, line * 1.25)) {
      strengths[i] = { blur: blurredBy(Math.min(outward, around)) };
      return outward < around ? 'RADIAL_BLUR' : 'SPIN_BLUR';
    }
    const lowestAt = along.indexOf(Math.min(...along));
    // Blur never makes another direction sharper. A thin line or grain on top does.
    if (line < 0.6 * strict && along[lowestAt]! < lowest && now.along[lowestAt]! < 0.5 && along[(lowestAt + 4) % 8]! < 1.1) {
      strengths[i] = { blur: blurredBy(along[lowestAt]!), angle: directionOf(along) };
      return 'DIRECTIONAL_BLUR';
    }
    // Some pictures are soft by nature, so this one needs a sharp frame of the same picture.
    if (!known || now.all >= Math.min(0.9, 0.65 * Math.max(best.all, usual * 0.8))) return null;
    strengths[i] = { blur: blurredBy(now.all / best.all) };
    return 'BLUR';
  });
  // A blur that comes and goes is weakest at its ends, where its kind is hard to tell.
  const result = { BLUR: [], DIRECTIONAL_BLUR: [], RADIAL_BLUR: [], SPIN_BLUR: [] } as Record<BlurKind, Span[]>;
  const shortest = seconds(0.07);
  for (const span of longRuns(spansOf(kinds, (kind) => kind !== null), skip, 0)) {
    const inside = kinds.slice(span.start, span.end);
    const special = (['DIRECTIONAL_BLUR', 'RADIAL_BLUR', 'SPIN_BLUR'] as const)
      .map((kind) => ({ kind, frames: inside.filter((value) => value === kind).length }))
      .sort((a, b) => b.frames - a.frames)[0]!;
    if (special.frames >= inside.length * 0.4 && (span.end - span.start >= shortest || special.kind === 'RADIAL_BLUR')) result[special.kind].push(span);
    else {
      let start = span.start;
      for (let i = span.start + 1; i <= span.end; i++) {
        if (i < span.end && (kinds[i] === kinds[start] || skip(i))) continue;
        const kind = kinds[start];
        // Grain and scratches can make a single frame look blurred.
        if (kind && (kind === 'RADIAL_BLUR' || i - start >= shortest)) result[kind].push({ start, end: i });
        start = i;
      }
    }
  }
  return { blurs: result, strengths };
}

/** The direction a blur goes, from how much each of the eight directions lost. */
function directionOf(along: number[]): number {
  let [x, y] = [0, 0];
  along.forEach((value, d) => {
    // Opposite directions are the same, so the angles count double.
    x += (1 - value) * Math.cos((d * Math.PI) / 4);
    y += (1 - value) * Math.sin((d * Math.PI) / 4);
  });
  return Math.round((Math.atan2(y, x) * 90) / Math.PI + 180) % 180;
}

/** Looks a little ahead and back from every frame, to see whether it is made of what is there. */
function findMixes({ pictures, fps }: Frames, looks: Look[], covered: (i: number) => boolean, sameBorder: (a: number, b: number) => boolean): (Mix | null)[] {
  const soft = remember((i) => soften(pictures.images[i]!, pictures.width, pictures.height), 96);
  const usable = (i: number) => i >= 0 && i < looks.length && !covered(i) && looks[i]!.contrast > 10;
  const reaches = [...new Set([0.08, 0.13, 0.25, 0.4, 0.55].map((part) => Math.max(1, Math.round(part * fps))))];
  const lights = remember((i) => lightOf(pictures.images[i]!), 96);
  return looks.map((_, i) => {
    if (!usable(i)) return null;
    let found: Mix | null = null;
    for (const reach of reaches) {
      const [a, b] = [i - reach, i + reach];
      const tries: Mix[] = [];
      if (usable(a) && usable(b) && sameBorder(a, i) && sameBorder(i, b) && Math.abs(likeness(lights(a), lights(b))) < 0.75) {
        // Two shots differ nearly everywhere. A word or shape on top only changes a part.
        const mix = mixOf(soft(i), soft(a), soft(b), pictures);
        if (mix.kind === 'DISSOLVE' || (mix.notes.seen ?? 0) > 0.4) tries.push(mix);
      }
      if (usable(a) && sameBorder(a, i) && looks[a]!.brightness > looks[i]!.brightness * 1.08) tries.push(mixOf(soft(i), soft(a), null, pictures));
      if (usable(b) && sameBorder(i, b) && looks[b]!.brightness > looks[i]!.brightness * 1.08) tries.push(mixOf(soft(i), null, soft(b), pictures));
      for (const mix of tries) {
        if (!mix.kind || mix.kind === 'DISPLACE') continue;
        const sure = ({ kind, notes }: Mix) => (kind === 'DISSOLVE' ? 1 - notes.missing! : Math.max(notes.light!, notes.color!));
        if (!found || sure(mix) > sure(found)) found = mix;
      }
    }
    return found;
  });
}

/** How alike two pictures are in where they are bright, from -1 to 1. */
export function likeness(a: Float32Array, b: Float32Array): number {
  let sa = 0, sb = 0, ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i += 3) {
    sa += a[i]!;
    sb += b[i]!;
    ab += a[i]! * b[i]!;
    aa += a[i]! ** 2;
    bb += b[i]! ** 2;
  }
  const n = Math.ceil(a.length / 3);
  return (ab - (sa * sb) / n) / (Math.sqrt((aa - sa ** 2 / n) * (bb - sb ** 2 / n)) || Infinity);
}

/** Bright and dark trade places from one frame to the next, and later trade back. */
function findInverted({ pictures }: Frames, looks: Look[], longest: number): Span[] {
  const swaps: number[] = [];
  let before = lightOf(pictures.images[0]!);
  for (let i = 1; i < looks.length; i++) {
    const now = lightOf(pictures.images[i]!);
    if (looks[i]!.contrast > 12 && looks[i - 1]!.contrast > 12 && likeness(before, now) < -0.85) swaps.push(i);
    before = now;
  }
  const spans: Span[] = [];
  for (let k = 0; k + 1 < swaps.length; k++) {
    if (swaps[k + 1]! - swaps[k]! > longest) continue;
    spans.push({ start: swaps[k]!, end: swaps[k + 1]! });
    k++;
  }
  return spans;
}

/** The colors drift away while the shapes stay, compared by how bright a place is and not where it is. */
function findRecolored(looks: Look[], skip: (i: number) => boolean, cuts: Span[], fps: number, covered: (i: number) => boolean, alike: (a: number, b: number) => number): Span[] {
  const reach = Math.max(2, Math.round(fps * 0.2));
  const isCut = new Set(cuts.map(({ start }) => start));
  const changing = looks.map(() => false);
  for (let i = 0; i + reach < looks.length; i++) {
    const within = Array.from({ length: reach + 1 }, (_, k) => i + k);
    const seen = within.filter((j) => !covered(j));
    if (seen[0] !== i || seen.at(-1) !== i + reach || seen.length < reach * 0.6) continue;
    if (within.some((j) => j > i && isCut.has(j)) || seen.some((j) => skip(j) || looks[j]!.contrast < 12)) continue;
    const far = tintChange(looks[i]!, looks[i + reach]!);
    let path = 0;
    for (let k = 1; k < seen.length; k++) path += tintChange(looks[seen[k - 1]!]!, looks[seen[k]!]!);
    // Going one way all along, not back and forth or in one jump.
    const half = tintChange(looks[i]!, looks[seen[seen.length >> 1]!]!);
    if (alike(i, i + reach) < 0.7) continue;
    if (far > 0.35 && far > path * 0.6 && half > far * 0.2 && half < far * 0.85) for (let j = i; j <= i + reach; j++) changing[j] = true;
  }
  return spansOf(changing, (value) => value).filter(({ start, end }) => end - start >= Math.round(fps * 0.25));
}

const tintChange = (a: Look, b: Look) => Math.hypot(...a.tint.map((value, k) => value - b.tint[k]!));

/** In a zoom everything moves away from the middle evenly. In a warp the edges move more or less than that. */
function bends(steps: Comparison[], i: number, reach: number): boolean {
  // Next to a cut there is nothing to compare, and what is measured there means nothing.
  const at = (j: number) => {
    const step = steps[j];
    return step?.motion && step.alike > 0.25 && Math.abs(step.bend) < 0.08 ? Math.abs(step.bend) : 0;
  };
  let sum = 0;
  let times = 0;
  let zoom = 0;
  for (let j = i - reach; j <= i + reach; j++) {
    sum += at(j);
    zoom += Math.abs((steps[j]?.motion?.scale ?? 1) - 1);
    if (at(j) > 0.002) times++;
  }
  return at(i) > 0.002 && times >= 3 && sum > 0.018 && sum > zoom * 0.28;
}

/** Two pictures that fall into pieces and trade places within a few frames. */
function findBroken(
  { pictures }: Frames,
  steps: Comparison[],
  looks: Look[],
  seconds: (value: number) => number,
  covered: (i: number) => boolean,
  alike: (a: number, b: number) => number,
): Span[] {
  const calm = (i: number) => !steps[i] || steps[i].alike > 0.6;
  const spans: Span[] = [];
  for (let start = 1; start < steps.length - 2; start++) {
    if (calm(start) || !calm(start - 1)) continue;
    let end = start;
    while (end < steps.length && !calm(end)) end++;
    end--; // The first frame of the calm part, which already shows the new picture.
    const length = end - start;
    if (length < 2 || length > seconds(0.3) || end >= steps.length) continue;
    const inside = Array.from({ length }, (_, k) => start + k);
    if (alike(start - 1, end) > 0.7) continue;
    if ([start - 1, end, ...inside].some((i) => covered(i) || looks[i]!.contrast < 10)) continue;
    const soft = (i: number) => soften(pictures.images[i]!, pictures.width, pictures.height);
    const [first, second] = [soft(start - 1), soft(end)];
    const parts = inside.map((i) => mixOf(soft(i), first, second, pictures).notes);
    const both = parts.filter((part) => part.first! > 0.08 && part.second! > 0.08 && part.first! + part.second! < 0.93);
    if (both.length >= Math.max(1, length * 0.5)) spans.push({ start, end });
    start = end;
  }
  return spans;
}
