import type { Pictures } from './frames.ts';

/** How a frame is put together from two others. */
export interface Mix {
  kind: 'LUMA_KEY' | 'COLOR_KEY' | 'DISSOLVE' | 'DISPLACE' | null;
  /** How much of the first picture is left, from 0 to 1. */
  left: number;
  /** For looking into why something was or was not recognized. */
  notes: Record<string, number>;
}

const NOTHING: Mix = { kind: null, left: 0, notes: {} };
const BINS = 64;

/** Blurs a little, so that small movements do not count as something else. */
export function soften(image: Uint8Array, width: number, height: number): Uint8Array {
  const result = new Uint8Array(image.length);
  for (let y = 0; y < height; y++) {
    const above = Math.max(0, y - 1) * width;
    const below = Math.min(height - 1, y + 1) * width;
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - 1);
      const right = Math.min(width - 1, x + 1);
      for (let c = 0; c < 3; c++) {
        const row = y * width;
        result[(row + x) * 3 + c] =
          (image[(above + x) * 3 + c]! + image[(below + x) * 3 + c]! + image[(row + left) * 3 + c]! +
            image[(row + right) * 3 + c]! + 2 * image[(row + x) * 3 + c]!) / 6;
      }
    }
  }
  return result;
}

/** How well a value tells two groups apart: 0.5 is not at all, 1 is perfectly. */
function tellsApart(kept: Uint32Array, gone: Uint32Array): number {
  let pairs = 0;
  let below = 0;
  let keptTotal = 0;
  for (let bin = 0; bin < BINS; bin++) {
    pairs += kept[bin]! * (below + gone[bin]! / 2);
    below += gone[bin]!;
    keptTotal += kept[bin]!;
  }
  const share = pairs / (below * keptTotal);
  return Math.max(share, 1 - share);
}

/** Brightness first, then six colors around the color wheel. */
const MEASURES = [
  (r: number, g: number, b: number) => 0.3 * r + 0.59 * g + 0.11 * b,
  ...Array.from({ length: 6 }, (_, i) => {
    const [cos, sin] = [Math.cos((i * Math.PI) / 6), Math.sin((i * Math.PI) / 6)];
    return (r: number, g: number, b: number) => 128 + (cos * (r - g) + sin * (b - g)) / 2;
  }),
];

/** What is left after a key can also be a little darker or brighter. */
function gainOf(frame: Uint8Array, whole: Uint8Array): number {
  let both = 0;
  let own = 0;
  for (let i = 0; i < frame.length; i += 5) {
    if (frame[i]! < 25) continue;
    both += frame[i]! * whole[i]!;
    own += frame[i]! ** 2;
  }
  return own ? Math.max(0.7, Math.min(1.4, both / own)) : 1;
}

/** Compares a frame with a picture from before and one from after it. Null stands for black. */
export function mixOf(frame: Uint8Array, first: Uint8Array | null, second: Uint8Array | null, { width, height }: Pictures): Mix {
  const a = first ?? new Uint8Array(frame.length);
  const b = second ?? new Uint8Array(frame.length);
  const labels = new Uint8Array(frame.length / 3);
  const gain = first && second ? 1 : gainOf(frame, first ?? second!);
  let seen = 0, isFirst = 0, isSecond = 0, along = 0, length = 0, total = 0;
  for (let y = 0; y < height; y += 2) {
    for (let x = (y >> 1) & 1; x < width; x += 2) {
      const p = y * width + x;
      const i = p * 3;
      total++;
      let ab = 0, fa = 0, fb = 0, dot = 0;
      for (let c = i; c < i + 3; c++) {
        const wide = a[c]! - b[c]!;
        const value = frame[c]! * gain;
        ab += wide * wide;
        fa += (value - a[c]!) ** 2;
        fb += (value - b[c]!) ** 2;
        dot += wide * (value - b[c]!);
      }
      if (ab < 1200) continue;
      seen++;
      along += dot;
      length += ab;
      if (fa < ab * 0.06) {
        isFirst++;
        labels[p] = 1;
      } else if (fb < ab * 0.06) {
        isSecond++;
        labels[p] = 2;
      }
    }
  }
  if (seen < total * 0.12) return NOTHING;
  const left = along / length;
  const [firstShare, secondShare] = [isFirst / seen, isSecond / seen];
  const pure = firstShare + secondShare;
  const notes: Record<string, number> = { seen: seen / total, first: firstShare, second: secondShare, left };

  if (first && second && left > 0.12 && left < 0.88 && pure < 0.6) {
    let missing = 0;
    for (let y = 0; y < height; y += 2) {
      for (let x = (y >> 1) & 1; x < width; x += 2) {
        const i = (y * width + x) * 3;
        for (let c = i; c < i + 3; c++) missing += (frame[c]! - a[c]! * left - b[c]! * (1 - left)) ** 2;
      }
    }
    notes.missing = missing / (length * left * (1 - left));
    if (notes.missing < 0.2) return { kind: 'DISSOLVE', left, notes };
  }

  if (Math.min(firstShare, secondShare) < 0.05) return { kind: null, left, notes };
  const best = [a, b].map((picture, n) => {
    if (!(n ? second : first)) return MEASURES.map(() => 0);
    return MEASURES.map((measure) => {
      const kept = new Uint32Array(BINS);
      const gone = new Uint32Array(BINS);
      for (let y = 0; y < height; y += 2) {
        for (let x = (y >> 1) & 1; x < width; x += 2) {
          const p = y * width + x;
          if (!labels[p]) continue;
          const bin = Math.max(0, Math.min(BINS - 1, measure(picture[p * 3]!, picture[p * 3 + 1]!, picture[p * 3 + 2]!) >> 2));
          (labels[p] === 1 ? kept : gone)[bin]!++;
        }
      }
      return tellsApart(kept, gone);
    });
  });
  notes.light = Math.max(best[0]![0]!, best[1]![0]!);
  notes.color = Math.max(...best[0]!.slice(1), ...best[1]!.slice(1));
  // Against black only one picture has to fit, so that takes less.
  if (!(first && second) && pure > 0.65 && notes.light > 0.85 && notes.light >= notes.color) {
    return { kind: 'LUMA_KEY', left, notes };
  }
  if (pure > 0.72 && Math.max(notes.light, notes.color) > 0.94) {
    return { kind: notes.light >= notes.color - 0.02 ? 'LUMA_KEY' : 'COLOR_KEY', left, notes };
  }
  if (first && second && pure > 0.35 && pure < 0.92) return { kind: 'DISPLACE', left, notes };
  return { kind: null, left, notes };
}
