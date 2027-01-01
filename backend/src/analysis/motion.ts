import type { Frames } from './frames.ts';
import { remember } from './remember.ts';

/** How the whole picture moved from one frame to the next. */
export interface Motion {
  /** Part of the picture's width, so it does not depend on the size of the clip. */
  x: number;
  y: number;
  /** 1.05 means the picture grew by 5%. */
  scale: number;
  /** In radians. */
  angle: number;
}

export interface Comparison {
  /** Null when the two pictures do not show the same thing, or show too little to tell. */
  motion: Motion | null;
  /** The part of the picture that still shows the same thing once the movement is undone, from 0 to 1. */
  alike: number;
  /** How much the colors changed, whatever the brightness. */
  colorChange: number;
  /** How much more the edges moved than a plain zoom explains, as a part of the width. */
  bend: number;
}

interface Small {
  width: number;
  height: number;
  pixels: Uint8Array;
}

const QUARTER = 4;
const BLOCK = 8;
const STEP = 4;
const REACH = 6;
const MIN_CORNER = 8;
const TRIES = 80;
const MOVING_SHARE = 0.7;
const MOVING_PARTS = 7;

/** The smallest shifts come first, so where everything looks the same, "it did not move" wins. */
const NEARBY = Array.from({ length: 49 }, (_, i) => [(i % 7) - 3, Math.floor(i / 7) - 3] as const).sort(
  ([ax, ay], [bx, by]) => Math.hypot(ax, ay) - Math.hypot(bx, by),
);

function shrink(pixels: Uint8Array, width: number, height: number): Small {
  const w = width / QUARTER;
  const h = height / QUARTER;
  const small = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < QUARTER; dy++) {
        const row = (y * QUARTER + dy) * width + x * QUARTER;
        for (let dx = 0; dx < QUARTER; dx++) sum += pixels[row + dx]!;
      }
      small[y * w + x] = sum / (QUARTER * QUARTER);
    }
  }
  return { width: w, height: h, pixels: small };
}

/** Keeps only fine details, so that a similar background does not make two pictures look alike. */
export function details(pixels: Uint8Array | Float32Array, width: number, height: number): Float32Array {
  const radius = 6;
  const sums = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += pixels[y * width + x]!;
      sums[(y + 1) * (width + 1) + x + 1] = sums[y * (width + 1) + x + 1]! + row;
    }
  }
  const result = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    const top = Math.max(0, y - radius);
    const bottom = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const left = Math.max(0, x - radius);
      const right = Math.min(width, x + radius + 1);
      const sum =
        sums[bottom * (width + 1) + right]! -
        sums[top * (width + 1) + right]! -
        sums[bottom * (width + 1) + left]! +
        sums[top * (width + 1) + left]!;
      result[y * width + x] = pixels[y * width + x]! - sum / ((bottom - top) * (right - left));
    }
  }
  return result;
}

/** The average difference between a block of one picture and a shifted block of another. */
function blockDifference(a: Small, b: Small, ax: number, ay: number, bx: number, by: number, size: number, best: number) {
  let sum = 0;
  const limit = best * size * size;
  for (let y = 0; y < size; y++) {
    let ai = (ay + y) * a.width + ax;
    let bi = (by + y) * b.width + bx;
    for (let x = 0; x < size; x++) sum += Math.abs(a.pixels[ai++]! - b.pixels[bi++]!);
    if (sum > limit) return Infinity;
  }
  return sum / (size * size);
}

/**
 * How well the place of a block can be told in every direction. A corner scores high. A flat area
 * scores zero, and so does a straight edge, because sliding along it looks like not moving at all.
 */
function cornerIn(image: Small, x: number, y: number, size: number) {
  let xx = 0;
  let yy = 0;
  let xy = 0;
  for (let dy = 1; dy < size - 1; dy++) {
    for (let dx = 1; dx < size - 1; dx++) {
      const i = (y + dy) * image.width + x + dx;
      const gx = image.pixels[i + 1]! - image.pixels[i - 1]!;
      const gy = image.pixels[i + image.width]! - image.pixels[i - image.width]!;
      xx += gx * gx;
      yy += gy * gy;
      xy += gx * gy;
    }
  }
  return ((xx + yy) / 2 - Math.hypot((xx - yy) / 2, xy)) / (size - 2) ** 2;
}

interface Match {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

/** Finds where the blocks of one picture went, first roughly on the small picture and then exactly. */
function matchBlocks(a: Small, b: Small, smallA: Small, smallB: Small): Match[] {
  const matches: Match[] = [];
  for (let y = 0; y + BLOCK <= smallA.height; y += STEP) {
    for (let x = 0; x + BLOCK <= smallA.width; x += STEP) {
      if (cornerIn(smallA, x, y, BLOCK) < MIN_CORNER) continue;
      let best = Infinity;
      let shiftX = 0;
      let shiftY = 0;
      for (let ring = 0; ring <= REACH; ring++) {
        for (let dy = -ring; dy <= ring; dy++) {
          for (let dx = -ring; dx <= ring; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
            const bx = x + dx;
            const by = y + dy;
            if (bx < 0 || by < 0 || bx + BLOCK > smallB.width || by + BLOCK > smallB.height) continue;
            const difference = blockDifference(smallA, smallB, x, y, bx, by, BLOCK, best);
            if (difference < best) {
              best = difference;
              shiftX = dx;
              shiftY = dy;
            }
          }
        }
      }
      if (best === Infinity) continue;

      const size = BLOCK * 2;
      const fullX = x * QUARTER + size / 2;
      const fullY = y * QUARTER + size / 2;
      let exact = Infinity;
      let exactX = 0;
      let exactY = 0;
      for (const [dx, dy] of NEARBY) {
        const bx = fullX + shiftX * QUARTER + dx;
        const by = fullY + shiftY * QUARTER + dy;
        if (bx < 0 || by < 0 || bx + size > b.width || by + size > b.height) continue;
        const difference = blockDifference(a, b, fullX, fullY, bx, by, size, exact);
        if (difference < exact) {
          exact = difference;
          exactX = bx - fullX;
          exactY = by - fullY;
        }
      }
      if (exact === Infinity) continue;
      const fromX = fullX + size / 2 - a.width / 2;
      const fromY = fullY + size / 2 - a.height / 2;
      matches.push({ fromX, fromY, toX: fromX + exactX, toY: fromY + exactY });
    }
  }
  return matches;
}

/** A shift, turn and resize as [p, q, x, y]: x' = p*x - q*y + x0, y' = q*x + p*y + y0. */
type Fit = readonly [p: number, q: number, x: number, y: number];

function fitTwo(a: Match, b: Match): Fit | null {
  const dx = b.fromX - a.fromX;
  const dy = b.fromY - a.fromY;
  const length = dx * dx + dy * dy;
  if (length < 900) return null;
  const ex = b.toX - a.toX;
  const ey = b.toY - a.toY;
  const p = (dx * ex + dy * ey) / length;
  const q = (dx * ey - dy * ex) / length;
  return [p, q, a.toX - p * a.fromX + q * a.fromY, a.toY - q * a.fromX - p * a.fromY];
}

function fitAll(matches: Match[]): Fit {
  const n = matches.length;
  let fx = 0, fy = 0, tx = 0, ty = 0;
  for (const match of matches) {
    fx += match.fromX / n;
    fy += match.fromY / n;
    tx += match.toX / n;
    ty += match.toY / n;
  }
  let along = 0, across = 0, length = 0;
  for (const match of matches) {
    const ax = match.fromX - fx, ay = match.fromY - fy, bx = match.toX - tx, by = match.toY - ty;
    along += ax * bx + ay * by;
    across += ax * by - ay * bx;
    length += ax * ax + ay * ay;
  }
  const p = length ? along / length : 1;
  const q = length ? across / length : 0;
  return [p, q, tx - p * fx + q * fy, ty - q * fx - p * fy];
}

const follows = ([p, q, x, y]: Fit, match: Match, within: number) =>
  Math.hypot(p * match.fromX - q * match.fromY + x - match.toX, q * match.fromX + p * match.fromY + y - match.toY) < within;

const STILL: Fit = [1, 0, 0, 0];

/** The largest group of blocks that share one movement. */
function largestGroup(matches: Match[], start: Match[]): Match[] {
  // Always the same picks, so the same clip always gives the same result.
  let seed = 7;
  const pick = () => {
    seed = (seed * 16807) % 2147483647;
    return matches[seed % matches.length]!;
  };
  let best = start;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const fit = fitTwo(pick(), pick());
    if (!fit || fit[0] < 0.6 || fit[0] > 1.6 || Math.abs(fit[1]) > 0.5) continue;
    const members = matches.filter((match) => follows(fit, match, 2));
    if (members.length > best.length) best = members;
  }
  return best;
}

/**
 * Lenses and warps move a place by the cube of its distance to the middle. Looks for that on top of
 * the shift, turn and resize, and only believes it when it explains much of what those leave over.
 */
function bendOf(matches: Match[], width: number): number {
  const half = width / 2;
  const cube = ({ fromX, fromY }: Match) => (fromX ** 2 + fromY ** 2) / half ** 2;
  const errorOf = (match: Match, [p, q, x, y]: Fit, bend: number) =>
    Math.hypot(
      match.toX - p * match.fromX + q * match.fromY - x - bend * cube(match) * match.fromX,
      match.toY - q * match.fromX - p * match.fromY - y - bend * cube(match) * match.fromY,
    );
  const squares = (members: Match[], fit: Fit, bend: number) =>
    members.reduce((sum, match) => sum + errorOf(match, fit, bend) ** 2, 0);

  let members = matches;
  let bend = 0;
  for (let round = 0; round < 5; round++) {
    if (members.length < Math.max(24, matches.length * 0.4)) return 0;
    // First what is left without a bend, then how much of that follows the cube.
    const plain = fitAll(members);
    const cubes = fitAll(members.map((match) => ({ ...match, toX: cube(match) * match.fromX, toY: cube(match) * match.fromY })));
    let shared = 0;
    let own = 0;
    for (const match of members) {
      const at = ({ fromX, fromY }: Match, [p, q, x, y]: Fit) => [p * fromX - q * fromY + x, q * fromX + p * fromY + y] as const;
      const [px, py] = at(match, plain);
      const [cx, cy] = at(match, cubes);
      const [ux, uy] = [cube(match) * match.fromX - cx, cube(match) * match.fromY - cy];
      shared += ux * (match.toX - px) + uy * (match.toY - py);
      own += ux * ux + uy * uy;
    }
    bend = own ? shared / own : 0;
    const fit = plain.map((value, i) => value - bend * cubes[i]!) as unknown as Fit;
    const better = 1 - squares(members, fit, bend) / (squares(members, plain, 0) || 1);
    const errors = members.map((match) => errorOf(match, fit, bend));
    const limit = Math.max(1, errors.toSorted((a, b) => a - b)[Math.floor(errors.length * 0.8)]!);
    if (round === 4 || errors.every((error) => error <= limit)) return better > 0.35 ? bend / 2 : 0;
    members = members.filter((_, i) => errors[i]! <= limit);
  }
  return 0;
}

/** In how many of nine equal parts of the picture there are blocks. */
function partsCovered(matches: Match[], width: number, height: number) {
  const part = (value: number, size: number) => Math.min(2, Math.floor((value / size + 0.5) * 3));
  return new Set(matches.map(({ fromX, fromY }) => part(fromX, width) * 3 + part(fromY, height))).size;
}

/**
 * Finds how the picture as a whole moved. Blocks that go their own way, such as a person walking past
 * or a text on top, are left out.
 */
function agree(matches: Match[], width: number, height: number): { fit: Fit; share: number } | null {
  if (matches.length < 6) return null;
  const still = matches.filter((match) => follows(STILL, match, 1.2));
  const moving = matches.filter((match) => !still.includes(match));

  // Stickers and captions often stay put while the picture behind them moves. When most of what moves
  // agrees and is spread over the picture, that is the camera, even if more blocks are still.
  let best: Match[] = [];
  if (moving.length >= 12) {
    const group = largestGroup(moving, []);
    const enough = group.length >= moving.length * 0.45 && group.length >= still.length * MOVING_SHARE;
    if (enough && partsCovered(group, width, height) >= MOVING_PARTS) best = group;
  }
  if (best.length === 0) best = largestGroup(matches, still);
  if (best.length < 5) return null;

  let fit = fitAll(best);
  for (const within of [1.4, 1]) {
    const members = best.filter((match) => follows(fit, match, within));
    if (members.length < 5) break;
    fit = fitAll(members);
  }
  // Still blocks on top do not count against a movement.
  const others = matches.filter((match) => !still.includes(match) || follows(fit, match, 2));
  return { fit, share: others.filter((match) => follows(fit, match, 2)).length / others.length };
}

const TILE = 16;

/**
 * The share of tiles in which the details of b match those of a after moving a. Counting tiles keeps
 * a big word or shape on top from hiding that the picture below it goes on.
 */
function likeness(a: Float32Array, b: Float32Array, width: number, height: number, [p, q, x0, y0]: Fit): number {
  const size = p * p + q * q;
  let alike = 0;
  let tiles = 0;
  for (let top = 0; top + TILE <= height; top += TILE) {
    for (let left = 0; left + TILE <= width; left += TILE) {
      let ab = 0, aa = 0, bb = 0, count = 0;
      for (let y = top; y < top + TILE; y++) {
        for (let x = left; x < left + TILE; x++) {
          const cx = x - width / 2 - x0;
          const cy = y - height / 2 - y0;
          const sx = Math.round((p * cx + q * cy) / size + width / 2);
          const sy = Math.round((p * cy - q * cx) / size + height / 2);
          if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
          const va = a[sy * width + sx]!;
          const vb = b[y * width + x]!;
          ab += va * vb;
          aa += va * va;
          bb += vb * vb;
          count++;
        }
      }
      // Skips tiles that moved out of the picture, and flat ones, which would match anything.
      if (count < (TILE * TILE) / 2 || Math.max(aa, bb) / count < 6) continue;
      tiles++;
      if (ab > 0.6 * Math.sqrt(aa * bb)) alike++;
    }
  }
  return tiles < 4 ? 0 : alike / tiles;
}

/** Compares red and blue against green, which stays the same when a picture only gets brighter. */
function colorDifference(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 3) {
    sum += Math.abs(a[i]! - a[i + 1]! - b[i]! + b[i + 1]!) + Math.abs(a[i + 2]! - a[i + 1]! - b[i + 2]! + b[i + 1]!);
  }
  return (sum * 3) / (a.length * 2);
}

const REMEMBERED = 32;

export function createComparer({ width, height, images, colors }: Frames) {
  const smallOf = remember((i) => shrink(images[i]!, width, height), REMEMBERED);
  const fineOf = remember((i) => details(images[i]!, width, height), REMEMBERED);
  const fullOf = (i: number): Small => ({ width, height, pixels: images[i]! });

  return (from: number, to: number): Comparison => {
    const colorChange = colorDifference(colors[from]!, colors[to]!);
    const matches = matchBlocks(fullOf(from), fullOf(to), smallOf(from), smallOf(to));
    const found = agree(matches, width, height);
    const bend = to - from === 1 ? bendOf(matches, width) : 0;
    const still = likeness(fineOf(from), fineOf(to), width, height, [1, 0, 0, 0]);
    if (!found) return { motion: null, alike: still, colorChange, bend };
    const [p, q, x, y] = found.fit;
    const moved = likeness(fineOf(from), fineOf(to), width, height, found.fit);
    if (found.share < 0.3) return { motion: null, alike: Math.max(still, moved), colorChange, bend };
    return {
      motion: { x: x / width, y: y / width, scale: Math.hypot(p, q), angle: Math.atan2(q, p) },
      alike: Math.max(still, moved),
      colorChange,
      bend,
    };
  };
}
