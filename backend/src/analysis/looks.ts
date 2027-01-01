import type { Pictures } from './frames.ts';

/** What can be seen in a single frame, without comparing it to others. */
export interface Look {
  brightness: number;
  contrast: number;
  /** How far the colors are from one single tint. */
  colorful: number;
  /** Red and blue compared to green, for eight levels from dark to bright. Movement hardly changes it. */
  tint: number[];
  /** How far red and blue are apart, in parts of the width. */
  split: number;
  border: Border | null;
}

export interface Border {
  color: [number, number, number];
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const lightOf = (image: Uint8Array): Float32Array => {
  const light = new Float32Array(image.length / 3);
  for (let i = 0; i < light.length; i++) light[i] = 0.3 * image[i * 3]! + 0.59 * image[i * 3 + 1]! + 0.11 * image[i * 3 + 2]!;
  return light;
};

export function lookAtPicture({ width, height, images }: Pictures, i: number): Look {
  const image = images[i]!;
  const light = lightOf(image);
  let sum = 0;
  let squares = 0;
  for (const value of light) {
    sum += value;
    squares += value * value;
  }
  const brightness = sum / light.length;
  return {
    brightness,
    contrast: Math.sqrt(Math.max(0, squares / light.length - brightness ** 2)),
    ...colorsOf(image, light),
    split: splitOf(image, width, height),
    border: borderOf(image, width, height),
  };
}

function colorsOf(image: Uint8Array, light: Float32Array) {
  // Dots sorted from dark to bright, by counting how many there are of each brightness.
  const counts = new Uint32Array(257);
  for (const value of light) counts[Math.floor(value) + 1]!++;
  for (let v = 1; v < 257; v++) counts[v]! += counts[v - 1]!;
  const groups = new Float64Array(8 * 3);
  let red = 0, blue = 0, power = 0, rr = 0, bb = 0;
  for (let i = 0; i < light.length; i++) {
    const r = image[i * 3]! - image[i * 3 + 1]!;
    const b = image[i * 3 + 2]! - image[i * 3 + 1]!;
    const value = light[i]!;
    const rank = (counts[Math.floor(value)]! + counts[Math.floor(value) + 1]!) / 2 / light.length;
    const group = Math.min(7, Math.floor(rank * 8)) * 3;
    groups[group]! += r / (value + 40);
    groups[group + 1]! += b / (value + 40);
    groups[group + 2]!++;
    red += r * value;
    blue += b * value;
    power += value * value;
    rr += r * r;
    bb += b * b;
  }
  const [tr, tb] = power ? [red / power, blue / power] : [0, 0];
  const left = Math.max(0, rr - tr * red) + Math.max(0, bb - tb * blue);
  return {
    colorful: Math.sqrt(left / light.length),
    tint: Array.from({ length: 16 }, (_, k) => {
      const group = (k >> 1) * 3;
      return groups[group + 2]! ? groups[group + (k & 1)]! / groups[group + 2]! : 0;
    }),
  };
}

/** In a mosaic all change sits on evenly spaced lines, both across and down. */
export function isMosaic(light: Uint8Array, width: number, height: number): boolean {
  const across = new Float64Array(width - 1);
  const down = new Float64Array(height - 1);
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      const at = y * width + x;
      across[x]! += Math.abs(light[at + 1]! - light[at]!);
      down[y]! += Math.abs(light[at + width]! - light[at]!);
    }
  }
  const onLines = (changes: Float64Array, size: number) => {
    const total = changes.reduce((sum, value) => sum + value, 0);
    if (total < light.length * 0.3) return 0;
    // Where a line falls between two dots, both change.
    let best = 0;
    for (let shift = 0; shift < size; shift += 0.5) {
      let sum = 0;
      let covered = 0;
      let strong = 0;
      for (let line = shift; line < changes.length; line += size) {
        const low = Math.floor(line);
        const here = changes[low]! + (changes[low + 1] ?? 0);
        sum += here;
        covered += 2;
        // Nearly every line has to show. One strong edge must not count for many.
        if (here > (total / changes.length) * 2.2) strong++;
      }
      if (strong * 2 > covered * 0.25) best = Math.max(best, (sum / total - covered / changes.length) / (1 - covered / changes.length));
    }
    return best;
  };
  for (let size = 4; size <= 34; size += 0.1) {
    if (onLines(across, size) > 0.3 && onLines(down, size) > 0.3) return true;
  }
  return false;
}

/** The shift that puts red onto blue best. Without a split that is no shift at all. */
function splitOf(image: Uint8Array, width: number, height: number): number {
  const fine = [0, 1, 2].map((channel) => {
    const result = new Float32Array(width * height);
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const at = y * width + x;
        const value = (i: number) => image[i * 3 + channel]!;
        result[at] = 4 * value(at) - value(at - 1) - value(at + 1) - value(at - width) - value(at + width);
      }
    }
    return result;
  }) as [Float32Array, Float32Array, Float32Array];
  const match = (a: Float32Array, b: Float32Array, dx: number, dy: number) => {
    let ab = 0, aa = 0, bb = 0;
    for (let y = REACH; y < height - REACH; y += 2) {
      for (let x = REACH; x < width - REACH; x++) {
        const va = a[y * width + x]!;
        const vb = b[(y + dy) * width + x + dx]!;
        ab += va * vb;
        aa += va * va;
        bb += vb * vb;
      }
    }
    return aa && bb ? ab / Math.sqrt(aa * bb) : 0;
  };
  const best = (a: Float32Array, b: Float32Array) => {
    const together = match(a, b, 0, 0);
    let most = { value: together, dx: 0, dy: 0, together };
    if (together > 0.6) return most;
    for (let dy = -REACH; dy <= REACH; dy++) {
      for (let dx = -REACH; dx <= REACH; dx++) {
        const value = match(a, b, dx, dy);
        if (value > most.value) most = { value, dx, dy, together };
      }
    }
    return most;
  };
  // Red, green and blue are pulled apart by equal steps. Colored edges alone do not do that.
  const [red, green, blue] = fine;
  const first = best(red, green);
  if (!first.dx && !first.dy) return 0;
  const second = best(green, blue);
  const length = Math.hypot(second.dx, second.dy);
  const equal = Math.hypot(first.dx - second.dx, first.dy - second.dy) <= Math.max(1, length * 0.3);
  const clear = Math.min(first.value, second.value) > 0.15 && first.value > first.together + 0.03 && second.value > second.together + 0.05;
  return length >= 1 && equal && clear && Math.max(first.value, second.value) > 0.42 ? (2 * length) / width : 0;
}

/** How far to look for a split, in dots. */
const REACH = 8;
const SAME = 14;

/** Strips of one color along the edges of the frame, with a straight line where the picture starts. */
function borderOf(image: Uint8Array, width: number, height: number): Border | null {
  const side = (length: number, depth: number, at: (along: number, deep: number) => number) => {
    const color = [0, 0, 0] as [number, number, number];
    for (let k = 0; k < length; k++) for (let c = 0; c < 3; c++) color[c]! += image[at(k, 0) * 3 + c]! / length;
    const differs = (k: number, deep: number) => {
      const i = at(k, deep) * 3;
      return Math.max(Math.abs(image[i]! - color[0]), Math.abs(image[i + 1]! - color[1]), Math.abs(image[i + 2]! - color[2]));
    };
    const others = (deep: number) => {
      let count = 0;
      for (let k = 0; k < length; k++) if (differs(k, deep) > SAME) count++;
      return count / length;
    };
    let deep = 0;
    while (deep < depth * 0.45 && others(deep) < 0.04) deep++;
    if (deep < 2 || deep >= depth * 0.45) return null;
    // The picture starts at once. A sky that slowly gets darker is not a border.
    let jumps = 0;
    for (let k = 0; k < length; k++) {
      const [outside, inside] = [at(k, deep - 1) * 3, at(k, Math.min(depth - 1, deep + 1)) * 3];
      if ([0, 1, 2].some((c) => Math.abs(image[outside + c]! - image[inside + c]!) > SAME)) jumps++;
    }
    return jumps / length > 0.6 ? { size: deep / depth, color } : null;
  };
  const sides = {
    left: side(height, width, (y, x) => y * width + x),
    right: side(height, width, (y, x) => y * width + width - 1 - x),
    top: side(width, height, (x, y) => y * width + x),
    bottom: side(width, height, (x, y) => (height - 1 - y) * width + x),
  };
  const found = Object.values(sides).filter((value) => value !== null);
  if (!found.length) return null;
  const { color } = found.sort((a, b) => b.size - a.size)[0]!;
  const size = (value: (typeof sides)['left']) =>
    value && value.color.every((part, c) => Math.abs(part - color[c]!) < SAME * 2) ? value.size : 0;
  return { color, left: size(sides.left), right: size(sides.right), top: size(sides.top), bottom: size(sides.bottom) };
}

/** Whether the edge between a border and the picture is bent instead of straight. */
export function isBentBorder(image: Uint8Array, width: number, height: number, { color }: Border): boolean {
  return [1, -1].some((way) => {
    const reach: number[] = [];
    for (let y = 0; y < height; y++) {
      let x = 0;
      while (x < width * 0.45) {
        const i = (y * width + (way > 0 ? x : width - 1 - x)) * 3;
        if ([0, 1, 2].some((c) => Math.abs(image[i + c]! - color[c]!) > SAME * 2)) break;
        x++;
      }
      reach.push(x / width);
    }
    const mean = (from: number, to: number) => {
      const part = reach.slice(Math.floor(from * height), Math.floor(to * height)).sort((a, b) => a - b);
      return part[Math.floor(part.length / 2)]!;
    };
    const [a, b, c, d, e] = [mean(0.02, 0.15), mean(0.22, 0.35), mean(0.42, 0.58), mean(0.65, 0.78), mean(0.85, 0.98)] as const;
    if (Math.max(a, b, c, d, e) < 0.03) return false;
    // Dark parts of the picture can look like more of the border, but not along a smooth curve.
    const bends = [[0.085, a], [0.285, b], [0.5, c], [0.715, d], [0.915, e]] as const;
    const onCurve = reach.filter((value, y) => {
      const at = y / height;
      const next = bends.findIndex(([place]) => place > at);
      if (next < 1) return Math.abs(value - (next === 0 ? a : e)) < 0.02;
      const [[p0, v0], [p1, v1]] = [bends[next - 1]!, bends[next]!];
      return Math.abs(value - v0 - ((v1 - v0) * (at - p0)) / (p1 - p0)) < 0.02;
    }).length;
    if (onCurve < height * 0.8) return false;
    const steps = [b - a, c - b, c - d, d - e];
    const bow = c - (a + e) / 2;
    return Math.abs(bow) > 0.025 && Math.abs(a - e) < Math.abs(bow) && steps.every((step) => step * Math.sign(bow) > -0.004);
  });
}
