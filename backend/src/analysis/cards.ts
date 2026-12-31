import type { Card, CardTurn } from '../../../frontend/src/api/types.ts';

// Finds pictures that hang in the dark like cards, and how they are turned in 3D.
// Coordinates are dots from the middle of the frame unless noted otherwise.

export interface Outlines {
  width: number;
  height: number;
  /** The brightest of red, green and blue for every dot, so dark blue does not count as black. */
  images: Uint8Array[];
}

type Point = readonly [x: number, y: number];
/** Clockwise from the top left corner. */
type Quad = [Point, Point, Point, Point];

interface Shape {
  quad: Quad;
  area: number;
  /** The share of the outline that is really there, leaving out sides at the edge of the frame. */
  sure: number;
  /** How many sides are at the edge of the frame, where the picture may go on. */
  cutOff: number;
}

/** What one frame shows: nothing, one card, two cards, or a picture that fills the frame. */
export interface Seen {
  black: boolean;
  one: Shape | null;
  two: [Shape, Shape] | null;
  /** Where they touch, if they do. */
  seam: Seam | null;
}

/** A line between two cards, measured from the middle of what is lit, as parts of its size. */
interface Seam {
  upright: boolean;
  lean: number;
  at: number;
}

const LIT = 2;
/** The camera that After Effects uses when a composition has none. */
const ZOOM = 50 / 36;
const MIN_PART = 0.006;
/** Shrinking and compressing spread the light of an edge this far into the dark. */
const BLEED = 1;

const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const areaOf = (points: readonly Point[]) =>
  Math.abs(points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % points.length]![1] - y * points[(i + 1) % points.length]![0], 0)) / 2;

interface Part {
  size: number;
  /** Outermost lit dots of every row, which is all that the outline needs. */
  rows: Map<number, [number, number]>;
}

/** Connected lit areas, largest first. Specks from video compression are left out. */
function findParts(lit: Uint8Array, width: number, height: number): Part[] {
  const seen = new Uint8Array(lit.length);
  const stack: number[] = [];
  const parts: Part[] = [];
  for (let first = 0; first < lit.length; first++) {
    if (!lit[first] || seen[first]) continue;
    const part: Part = { size: 0, rows: new Map() };
    seen[first] = 1;
    stack.push(first);
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width;
      const y = (i - x) / width;
      part.size++;
      const row = part.rows.get(y);
      if (!row) part.rows.set(y, [x, x]);
      else if (x < row[0]) row[0] = x;
      else if (x > row[1]) row[1] = x;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const n = ny * width + nx;
          if (!lit[n] || seen[n]) continue;
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (part.size >= lit.length * MIN_PART) parts.push(part);
  }
  return parts.sort((a, b) => b.size - a.size);
}

/** The tightest shape without dents around all points. */
function hullOf(points: Point[]): Point[] {
  const sorted = points.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const line: Point[] = [];
    for (const point of list) {
      while (line.length > 1 && cross(line.at(-2)!, line.at(-1)!, point) <= 0) line.pop();
      line.push(point);
    }
    return line.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

const outerDots = (parts: Part[], width: number, height: number): Point[] =>
  parts.flatMap(({ rows }) =>
    [...rows].flatMap(([y, [left, right]]): Point[] => [
      [left - width / 2, y - height / 2],
      [left - width / 2, y + 1 - height / 2],
      [right + 1 - width / 2, y - height / 2],
      [right + 1 - width / 2, y + 1 - height / 2],
    ]),
  );

function meet(a: Point, b: Point, c: Point, d: Point): Point | null {
  const [rx, ry] = [b[0] - a[0], b[1] - a[1]];
  const [sx, sy] = [d[0] - c[0], d[1] - c[1]];
  const turn = rx * sy - ry * sx;
  if (Math.abs(turn) < 1e-9) return null;
  const along = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / turn;
  return [a[0] + along * rx, a[1] + along * ry];
}

/** Takes away the side that matters least until four are left, letting its neighbors meet instead. */
function toQuad(hull: Point[]): Quad | null {
  const points = [...hull];
  while (points.length > 4) {
    let least = Infinity;
    let at = -1;
    let corner: Point | null = null;
    for (let i = 0; i < points.length; i++) {
      const n = points.length;
      const [before, a, b, after] = [points[(i + n - 1) % n]!, points[i]!, points[(i + 1) % n]!, points[(i + 2) % n]!];
      const point = meet(before, a, after, b);
      // They have to meet on the outside.
      if (!point || cross(a, b, point) >= 0) continue;
      const added = areaOf([a, point, b]);
      if (added < least) {
        least = added;
        at = i;
        corner = point;
      }
    }
    if (!corner) return null;
    const next = (at + 1) % points.length;
    points[at] = corner;
    points.splice(next, 1);
  }
  return points.length === 4 ? (points as unknown as Quad) : null;
}

/** Starts at the corner that is nearest to being the top left one. */
function inOrder(quad: Quad): Quad {
  const turned = [0, 1, 2, 3].map((k) => [0, 1, 2, 3].map((i) => quad[(i + k) % 4]!) as Quad);
  const upright = ([a, b, c, d]: Quad) => b[0] - a[0] + c[0] - d[0] + d[1] - a[1] + c[1] - b[1];
  return turned.reduce((best, next) => (upright(next) > upright(best) ? next : best));
}

/** Fits a line through the points, ignoring those that lie off it, such as dark spots at the edge. */
function fitLine(points: Point[]): { a: Point; b: Point; close: number } | null {
  let used = points;
  for (const within of [4, 2, 1.2, 1]) {
    if (used.length < 5) return null;
    const mx = used.reduce((sum, [x]) => sum + x, 0) / used.length;
    const my = used.reduce((sum, [, y]) => sum + y, 0) / used.length;
    let xx = 0, yy = 0, xy = 0;
    for (const [x, y] of used) {
      xx += (x - mx) ** 2;
      yy += (y - my) ** 2;
      xy += (x - mx) * (y - my);
    }
    const angle = Math.atan2(2 * xy, xx - yy) / 2;
    const a: Point = [mx, my];
    const b: Point = [mx + Math.cos(angle), my + Math.sin(angle)];
    used = points.filter((point) => Math.abs(cross(a, b, point)) < within);
    if (within === 1) return { a, b, close: used.length };
  }
  return null;
}

function shapeOf(
  dots: Point[],
  lit: Uint8Array,
  width: number,
  height: number,
  seam: [Point, Point] | null = null,
): Shape | null {
  const hull = hullOf(dots);
  if (hull.length < 4) return null;
  const rough = toQuad(hull);
  if (!rough) return null;
  const isLit = (x: number, y: number) => {
    const px = Math.floor(x + width / 2);
    const py = Math.floor(y + height / 2);
    return px >= 0 && py >= 0 && px < width && py < height && lit[py * width + px] === 1;
  };
  const inside = ([x, y]: Point) => Math.abs(x) < width / 2 - 3 && Math.abs(y) < height / 2 - 3;

  let cutOff = 0;
  let close = 0;
  let looked = 0;
  const lines = rough.map((from, i) => {
    const to = rough[(i + 1) % 4]!;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [nx, ny] = [(to[1] - from[1]) / length, (from[0] - to[0]) / length]; // Points outward.
    const count = Math.max(8, Math.min(60, Math.round(length / 2)));
    const found: Point[] = [];
    let within = 0;
    for (let k = 0; k < count; k++) {
      const part = 0.04 + (0.92 * (k + 0.5)) / count;
      const x = from[0] + (to[0] - from[0]) * part;
      const y = from[1] + (to[1] - from[1]) * part;
      if (!inside([x, y])) continue;
      within++;
      for (let out = 4; out > -8; out -= 0.25) {
        if (!isLit(x + nx * out, y + ny * out)) continue;
        found.push([x + nx * out, y + ny * out]);
        break;
      }
    }
    // The other card goes on behind a seam, so there is nothing to measure.
    const along =
      seam &&
      Math.abs(cross(seam[0], seam[1], from)) + Math.abs(cross(seam[0], seam[1], to)) <
        Math.hypot(seam[1][0] - seam[0][0], seam[1][1] - seam[0][1]) * Math.min(length * 0.3, 16);
    if (along) return { a: from, b: to };
    if (within < count * 0.25) {
      cutOff++;
      return { a: from, b: to };
    }
    const line = fitLine(found);
    looked += within;
    close += line?.close ?? 0;
    return line ?? { a: from, b: to };
  });
  const corners = lines.map((line, i) => {
    const before = lines[(i + 3) % 4]!;
    return meet(before.a, before.b, line.a, line.b);
  });
  if (corners.some((corner) => !corner || Math.hypot(...corner) > width + height)) return null;
  const quad = inOrder(corners as unknown as Quad);
  return { quad, area: areaOf(quad), sure: looked ? close / looked : 0, cutOff };
}

interface Split {
  sides: [Point[], Point[]];
  /** The line between them, when the cards touch. */
  seam: [Point, Point] | null;
  place: Seam | null;
}

/** Lit dots at the edge as seen from all four directions, which also shows dents. */
function edgeDots(part: Part[], lit: Uint8Array, width: number, height: number): Point[] {
  const columns = new Map<number, [number, number]>();
  for (const { rows } of part) {
    for (const [y, [left, right]] of rows) {
      for (let x = left; x <= right; x++) {
        if (!lit[y * width + x]) continue;
        const column = columns.get(x);
        if (!column) columns.set(x, [y, y]);
        else {
          column[0] = Math.min(column[0], y);
          column[1] = Math.max(column[1], y);
        }
      }
    }
  }
  return [
    ...outerDots(part, width, height),
    ...[...columns].flatMap(([x, [top, bottom]]): Point[] => [
      [x + 0.5 - width / 2, top - height / 2],
      [x + 0.5 - width / 2, bottom + 1 - height / 2],
    ]),
  ];
}

/** Looks for a line that leaves two compact shapes, as with two cards that touch. */
function splitInTwo(dots: Point[], whole: number, usual: Seam | null): Split | null {
  const xs = dots.map(([x]) => x);
  const ys = dots.map(([, y]) => y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];

  const cut = (upright: boolean, lean: number, at: number): { size: number; split: Split } => {
    const reach = 1000;
    const a: Point = upright
      ? [cx + at * (right - left) - Math.sin(lean) * reach, cy - Math.cos(lean) * reach]
      : [cx - Math.cos(lean) * reach, cy + at * (bottom - top) - Math.sin(lean) * reach];
    const b: Point = upright
      ? [cx + at * (right - left) + Math.sin(lean) * reach, cy + Math.cos(lean) * reach]
      : [cx + Math.cos(lean) * reach, cy + at * (bottom - top) + Math.sin(lean) * reach];
    const sides: [Point[], Point[]] = [[], []];
    for (const dot of dots) sides[cross(a, b, dot) > 0 ? 0 : 1].push(dot);
    const areas = sides.map((side) => (side.length > 10 ? areaOf(hullOf(side)) : 0)) as [number, number];
    const size = Math.min(...areas) < whole * 0.2 ? Infinity : areas[0] + areas[1];
    return { size, split: { sides, seam: [a, b], place: { upright, lean, at } } };
  };

  let best = { size: Infinity, upright: true, lean: 0, at: 0 };
  const attempt = (upright: boolean, lean: number, at: number) => {
    const { size } = cut(upright, lean, at);
    if (size < best.size) best = { size, upright, lean, at };
  };
  for (const upright of [true, false]) {
    for (let lean = -0.3; lean <= 0.31; lean += 0.15) {
      for (let at = -0.2; at <= 0.21; at += 0.05) attempt(upright, lean, at);
    }
  }
  for (const [leanStep, atStep] of [[0.07, 0.02], [0.03, 0.008]] as const) {
    const { upright, lean, at } = best;
    for (const l of [-1, 0, 1]) for (const k of [-1, 0, 1]) attempt(upright, lean + l * leanStep, at + k * atStep);
  }
  // Where the cards met in the frames around it is more certain, as long as it fits here as well.
  const there = usual && cut(usual.upright, usual.lean, usual.at);
  if (there && there.size < Math.min(best.size * 1.04, whole * 0.985)) return there.split;
  return best.size < whole * 0.985 ? cut(best.upright, best.lean, best.at).split : null;
}

/**
 * Where two cards touch, one usually covers the edge of the other. That edge is unknown then, and the
 * best guess is that it runs like the one on the other side of the card.
 */
function guessSeam(shape: Shape, [a, b]: [Point, Point]): Shape {
  const { quad } = shape;
  const upright = Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
  const middle = (i: number): Point => [
    (quad[i]![0] + quad[(i + 1) % 4]![0]) / 2,
    (quad[i]![1] + quad[(i + 1) % 4]![1]) / 2,
  ];
  const far = (i: number) => Math.abs(cross(a, b, middle(i)));
  const options = upright ? [1, 3] : [0, 2];
  const seam = far(options[0]!) < far(options[1]!) ? options[0]! : options[1]!;
  const other = (seam + 2) % 4;
  const [ox, oy] = [quad[(other + 1) % 4]![0] - quad[other]![0], quad[(other + 1) % 4]![1] - quad[other]![1]];
  const from = middle(seam);
  const to: Point = [from[0] + ox, from[1] + oy];
  const before = meet(quad[(seam + 3) % 4]!, quad[seam]!, from, to);
  const after = meet(quad[(seam + 1) % 4]!, quad[(seam + 2) % 4]!, from, to);
  if (!before || !after) return shape;
  const moved = quad.map((point, i) => (i === seam ? before : i === (seam + 1) % 4 ? after : point)) as unknown as Quad;
  return { ...shape, quad: moved, area: areaOf(moved) };
}

export function lookAt(image: Uint8Array, width: number, height: number, usual: Seam | null = null): Seen {
  const lit = image.map((value) => (value >= LIT ? 1 : 0));
  const parts = findParts(lit, width, height);
  if (!parts.length) return { black: true, one: null, two: null, seam: null };
  const one = shapeOf(outerDots(parts, width, height), lit, width, height);

  const edge = edgeDots(parts, lit, width, height);
  const whole = areaOf(hullOf(edge));
  let split: Split | null = null;
  const [first, second] = parts;
  if (second && second.size > first!.size * 0.06) {
    const centers = [middleOf(first!), middleOf(second)] as const;
    const groups: [Part[], Part[]] = [[], []];
    for (const part of parts) {
      const [x, y] = middleOf(part);
      const [a, b] = centers.map(([cx, cy]) => Math.hypot(x - cx, y - cy)) as [number, number];
      groups[a <= b ? 0 : 1].push(part);
    }
    split = { sides: groups.map((group) => outerDots(group, width, height)) as [Point[], Point[]], seam: null, place: null };
  } else if (!one || one.sure < 0.9 || one.area > whole * 1.03) {
    // A clean card needs no second look.
    split = splitInTwo(edge, whole, usual);
  }
  const [a, b] = split?.sides.map((dots) => shapeOf(dots, lit, width, height, split.seam)) ?? [];
  let two: Seen['two'] = null;
  if (a && b && Math.min(a.sure, b.sure) > 0.6) {
    const together = a.area + b.area;
    // Two halves of one card are straight behind each other. Two cards that touch hardly ever are.
    const apart = !split!.seam || together < whole * 0.92 || Math.abs(tiltOf(a.quad) - tiltOf(b.quad)) > 0.07;
    if (apart && together < whole * 0.985 && Math.min(a.area, b.area) > together * 0.15) {
      const [ax, ay] = centerOf(a.quad);
      const [bx, by] = centerOf(b.quad);
      // Left one first, or the top one when they are stacked.
      const inOrder = Math.abs(ax - bx) > Math.abs(ay - by) ? ax < bx : ay < by;
      two = (inOrder ? [a, b] : [b, a]).map((shape) => (split!.seam ? guessSeam(shape, split!.seam) : shape)) as [Shape, Shape];
    }
  }
  return { black: false, one, two, seam: two && split!.place };
}

const middleOf = ({ rows }: Part): Point => {
  const list = [...rows];
  return [
    list.reduce((sum, [, [left, right]]) => sum + (left + right) / 2, 0) / list.length,
    list.reduce((sum, [y]) => sum + y, 0) / list.length,
  ];
};

/** The average direction of the sides, in radians from upright. */
const tiltOf = ([a, b, c, d]: Quad) =>
  Math.atan2(b[1] - a[1] + c[1] - d[1] + a[0] - d[0] + b[0] - c[0], b[0] - a[0] + c[0] - d[0] + d[1] - a[1] + c[1] - b[1]);

const centerOf = (quad: Quad): Point => [
  quad.reduce((sum, [x]) => sum + x / 4, 0),
  quad.reduce((sum, [, y]) => sum + y / 4, 0),
];

const degrees = (radians: number) => (radians * 180) / Math.PI;

/**
 * How a flat picture has to be turned to look like this. Lines that run away from the viewer come
 * closer together, and with a known camera that tells the angles. The result is in the terms of After
 * Effects, with the layer at a depth of zero.
 */
export function turnOf([p0, p1, p2, p3]: Quad, width: number): Card['turn'] {
  // The mapping from a square to the four corners (Heckbert).
  const sx = p0[0] - p1[0] + p2[0] - p3[0];
  const sy = p0[1] - p1[1] + p2[1] - p3[1];
  const [dx1, dy1, dx2, dy2] = [p1[0] - p2[0], p1[1] - p2[1], p3[0] - p2[0], p3[1] - p2[1]];
  const size = dx1 * dy2 - dx2 * dy1;
  if (Math.abs(size) < 1e-9) return null;
  const g = (sx * dy2 - dx2 * sy) / size;
  const h = (dx1 * sy - sx * dy1) / size;
  const focal = ZOOM * width;
  const u = [(p1[0] - p0[0] + g * p1[0]) / focal, (p1[1] - p0[1] + g * p1[1]) / focal, g] as const;
  const v = [(p3[0] - p0[0] + h * p3[0]) / focal, (p3[1] - p0[1] + h * p3[1]) / focal, h] as const;
  const middle = [p0[0] / focal + (u[0] + v[0]) / 2, p0[1] / focal + (u[1] + v[1]) / 2, 1 + (g + h) / 2] as const;
  if (middle[2] <= 0.05) return null;

  const long = Math.hypot(...u);
  const high = Math.hypot(...v);
  const a = u.map((value) => value / long);
  const b = v.map((value) => value / high);
  // Both sides give a little so that they stand at a right angle.
  const lean = (a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!) / 2;
  if (Math.abs(lean) > 0.25) return null;
  const straight = (one: number[], other: number[]) => {
    const moved = one.map((value, i) => value - lean * other[i]!);
    const length = Math.hypot(...moved);
    return moved.map((value) => value / length) as [number, number, number];
  };
  const [right, down] = [straight(a, b), straight(b, a)];
  const out = [
    right[1] * down[2] - right[2] * down[1],
    right[2] * down[0] - right[0] * down[2],
    right[0] * down[1] - right[1] * down[0],
  ] as const;
  return {
    x: middle[0] / middle[2] * ZOOM,
    y: middle[1] / middle[2] * ZOOM,
    scale: (long / middle[2]) * ZOOM,
    shape: high / long,
    rx: degrees(-Math.atan2(out[1], out[2])),
    ry: degrees(Math.asin(Math.max(-1, Math.min(1, out[0])))),
    rz: degrees(-Math.atan2(down[0], right[0])),
  };
}

function shrink(quad: Quad, by: number): Quad {
  const sides = quad.map((from, i) => {
    const to = quad[(i + 1) % 4]!;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const [nx, ny] = [((from[1] - to[1]) / length) * by, ((to[0] - from[0]) / length) * by];
    return [[from[0] + nx, from[1] + ny], [to[0] + nx, to[1] + ny]] as [Point, Point];
  });
  return quad.map((corner, i) => meet(...sides[(i + 3) % 4]!, ...sides[i]!) ?? corner) as unknown as Quad;
}

function toCard({ quad: outer, cutOff, sure }: Shape, width: number): Card {
  const quad = shrink(outer, BLEED);
  return {
    corners: quad.flatMap(([x, y]) => [x / width, y / width]),
    turn: cutOff === 0 && sure > 0.55 ? turnOf(quad, width) : null,
  };
}

const FLAT = 20;

/** What is on a card, as if seen straight from the front. */
function faceOf({ corners }: Card, image: Uint8Array, width: number, height: number): Float32Array {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = corners as [number, number, number, number, number, number, number, number];
  const [sx, sy] = [x0 - x1 + x2 - x3, y0 - y1 + y2 - y3];
  const [dx1, dy1, dx2, dy2] = [x1 - x2, y1 - y2, x3 - x2, y3 - y2];
  const size = dx1 * dy2 - dx2 * dy1 || 1e-9;
  const g = (sx * dy2 - dx2 * sy) / size;
  const h = (dx1 * sy - sx * dy1) / size;
  const face = new Float32Array(FLAT * FLAT);
  const POINTS = 3;
  for (let row = 0; row < FLAT * POINTS; row++) {
    for (let column = 0; column < FLAT * POINTS; column++) {
      // Leaves out the rim, which moves the most when an edge is measured a little off.
      const u = 0.06 + (0.88 * (column + 0.5)) / (FLAT * POINTS);
      const v = 0.06 + (0.88 * (row + 0.5)) / (FLAT * POINTS);
      const w = g * u + h * v + 1;
      const x = Math.floor((((x1 - x0 + g * x1) * u + (x3 - x0 + h * x3) * v + x0) / w) * width + width / 2);
      const y = Math.floor((((y1 - y0 + g * y1) * u + (y3 - y0 + h * y3) * v + y0) / w) * width + height / 2);
      const value = x >= 0 && y >= 0 && x < width && y < height ? image[y * width + x]! : 0;
      // The root brings out what is there in the dark.
      face[Math.floor(row / POINTS) * FLAT + Math.floor(column / POINTS)]! += Math.sqrt(value);
    }
  }
  const mean = face.reduce((sum, value) => sum + value, 0) / face.length;
  const length = Math.sqrt(face.reduce((sum, value) => sum + (value - mean) ** 2, 0)) || 1;
  return face.map((value) => (value - mean) / length);
}

const likeness = (a: Float32Array, b: Float32Array) => a.reduce((sum, value, i) => sum + value * b[i]!, 0);

/**
 * Whether the cards of two frames show the same pictures, from -1 to 1, however the cards are turned.
 * When there is another number of cards, it is enough that one of them is still there.
 */
export function compareCards({ width, height, images }: Outlines, cards: Card[][]) {
  const faces: Float32Array[][] = [];
  const facesOf = (i: number) => (faces[i] ??= cards[i]!.map((card) => faceOf(card, images[i]!, width, height)));
  return (from: number, to: number): number | null => {
    const [a, b] = [facesOf(from), facesOf(to)];
    if (!a.length || !b.length) return null;
    if (a.length === b.length) return Math.min(...a.map((face, i) => likeness(face, b[i]!)));
    return Math.max(...a.flatMap((face) => b.map((other) => likeness(face, other))));
  };
}

export interface CardFrames {
  black: boolean[];
  /** Empty for a frame that is black, and for a picture that fills the frame. */
  cards: Card[][];
}

export function findCards({ width, height, images }: Outlines): CardFrames {
  const first = images.map((image) => lookAt(image, width, height));
  const seen = first.map((frame, i) => {
    const { seam } = frame;
    if (!seam) return frame;
    const near = [seam];
    for (const way of [-1, 1]) {
      for (let n = 1; n <= STEADY; n++) {
        const other = first[i + n * way]?.seam;
        if (!other || other.upright !== seam.upright) break;
        near.push(other);
      }
    }
    const usual = { ...seam, lean: middle(near.map(({ lean }) => lean)), at: middle(near.map(({ at }) => at)) };
    return lookAt(images[i]!, width, height, usual);
  });

  // Whether there are two cards is decided for a while at once, as one unclear frame says little.
  const pair = seen.map(({ two }) => two !== null);
  const smooth = (value: boolean, longest: number) => {
    for (let start = 0; start < pair.length; ) {
      let end = start;
      while (end < pair.length && pair[end] === pair[start]) end++;
      if (pair[start] === value && end - start <= longest && start > 0 && end < pair.length) pair.fill(!value, start, end);
      start = end;
    }
  };
  smooth(false, 2);
  smooth(true, 3);

  return {
    black: seen.map(({ black }) => black),
    cards: seen.map(({ one, two }, i) => {
      if (pair[i] && two) return two.map((shape) => toCard(shape, width));
      if (!one || one.area >= width * height * 0.985) return [];
      // A blurred card has no clear edges, but next to a clear one it is still a card.
      const near = seen.slice(Math.max(0, i - 2), i + 3).some((other) => other.one && other.one.sure > 0.9);
      return one.sure > 0.55 || near ? [toCard(one, width)] : [];
    }),
  };
}

type Pose = [x: number, y: number, scale: number, rx: number, ry: number, rz: number];

/** Where the corners of a card with this pose are, as parts of the frame's width. */
export function project([x, y, scale, rx, ry, rz]: Pose, shape: number): number[] {
  const [sa, ca] = [Math.sin((rx * Math.PI) / 180), Math.cos((rx * Math.PI) / 180)];
  const [sb, cb] = [Math.sin((ry * Math.PI) / 180), Math.cos((ry * Math.PI) / 180)];
  const [sc, cc] = [Math.sin((rz * Math.PI) / 180), Math.cos((rz * Math.PI) / 180)];
  // After Effects turns a layer around Z first, then Y and then X.
  const right = [cb * cc, ca * sc + sa * sb * cc, sa * sc - ca * sb * cc] as const;
  const down = [-cb * sc, ca * cc - sa * sb * sc, sa * cc + ca * sb * sc] as const;
  return [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].flatMap(([u, v]) => {
    const [a, b] = [u! * scale, v! * scale * shape];
    const depth = ZOOM + right[2] * a + down[2] * b;
    return [(ZOOM * (x + right[0] * a + down[0] * b)) / depth, (ZOOM * (y + right[1] * a + down[1] * b)) / depth];
  });
}

/** Solves a small set of linear equations. */
function solve(matrix: number[][], values: number[]): number[] | null {
  const rows = matrix.map((row, i) => [...row, values[i]!]);
  const n = values.length;
  for (let k = 0; k < n; k++) {
    let top = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(rows[i]![k]!) > Math.abs(rows[top]![k]!)) top = i;
    [rows[k], rows[top]] = [rows[top]!, rows[k]!];
    if (Math.abs(rows[k]![k]!) < 1e-12) return null;
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const times = rows[i]![k]! / rows[k]![k]!;
      for (let j = k; j <= n; j++) rows[i]![j]! -= times * rows[k]![j]!;
    }
  }
  return rows.map((row, i) => row[n]! / row[i]!);
}

/** How far a corner is usually off, in dots. */
const CORNER_ERROR = 1.5;

/**
 * The pose that fits the corners best for a card of known proportions. Where the corners leave it open,
 * the card is taken to be turned as little as possible.
 */
function fitPose(corners: number[], shape: number, start: Pose, width: number): { pose: Pose; error: number } {
  const off = (pose: Pose) => [
    ...project(pose, shape).map((value, i) => ((value - corners[i]!) * width) / CORNER_ERROR),
    pose[3] / 30,
    pose[4] / 60,
  ];
  const sum = (values: number[]) => values.reduce((total, value) => total + value * value, 0);
  const STEPS = [1e-5, 1e-5, 1e-5, 1e-3, 1e-3, 1e-3];
  let pose = start;
  let now = off(pose);
  let error = sum(now);
  let damp = 1e-3;
  for (let round = 0; round < 25; round++) {
    const slopes = STEPS.map((step, k) => {
      const moved = off(pose.map((value, i) => (i === k ? value + step : value)) as Pose);
      return moved.map((value, i) => (value - now[i]!) / step);
    });
    const matrix = slopes.map((a, i) =>
      slopes.map((b, j) => a.reduce((total, value, k) => total + value * b[k]!, 0) * (i === j ? 1 + damp : 1)),
    );
    const change = solve(matrix, slopes.map((a) => -a.reduce((total, value, k) => total + value * now[k]!, 0)));
    if (!change) break;
    const next = pose.map((value, i) => value + change[i]!) as Pose;
    const there = off(next);
    const nextError = sum(there);
    if (nextError < error && next[2] > 0) {
      const done = error - nextError < 1e-6 * error;
      [pose, now, error] = [next, there, nextError];
      damp /= 5;
      if (done) break;
    } else {
      damp *= 8;
      if (damp > 1e6) break;
    }
  }
  return { pose, error };
}

/** How many frames before and after are looked at to steady an angle. */
const STEADY = 8;

const middle = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;

/**
 * Small errors at the edges of a card make large ones in its angles. The proportions of a card do not
 * change while it is on screen, so with those fixed the angles have much less room to be wrong.
 */
export function steadyTurns(cards: Card[][], cuts: number[], width: number): Card[][] {
  const result = cards.map((list) => [...list]);
  const starts = [0, ...cuts, cards.length];
  for (let shot = 0; shot + 1 < starts.length; shot++) {
    const frames = Array.from({ length: starts[shot + 1]! - starts[shot]! }, (_, i) => starts[shot]! + i);
    for (const count of [1, 2]) {
      for (let k = 0; k < count; k++) {
        const known = frames.filter((i) => cards[i]!.length === count && cards[i]![k]!.turn);
        if (!known.length) continue;
        // Proportions are clearest where the card faces the viewer.
        const flat = known.filter((i) => Math.abs(cards[i]![k]!.turn!.ry) < 30 && Math.abs(cards[i]![k]!.turn!.rx) < 30);
        const shape = middle((flat.length >= 3 ? flat : known).map((i) => cards[i]![k]!.turn!.shape));
        const poses = new Map<number, Pose>();
        for (const i of known) {
          const { corners, turn } = cards[i]![k]!;
          const { x, y, scale, rx, ry, rz } = turn!;
          // From the front, turning to the left and to the right look much the same, so both are tried.
          const tries = [[rx, ry], [0, ry], [0, -ry], [-rx, ry], [0, 0]].map(([a, b]) =>
            fitPose(corners, shape, [x, y, scale, a!, b!, rz], width),
          );
          poses.set(i, tries.reduce((best, next) => (next.error < best.error ? next : best)).pose);
        }
        // The middle one of the poses around it removes jumps back and forth, and keeps what only goes
        // one way. It looks as far to both sides, so that the start and end stay what they are.
        for (const [at, i] of known.entries()) {
          const pose = poses.get(i)!;
          const far = Math.min(at, known.length - 1 - at, STEADY);
          const near = known.slice(at - far, at + far + 1).map((n) => poses.get(n)!);
          const [x, y, scale, , , rz] = pose;
          const turn: CardTurn = { x, y, scale, shape, rx: middle(near.map((p) => p[3])), ry: middle(near.map((p) => p[4])), rz };
          result[i]![k] = { ...cards[i]![k]!, turn };
        }
      }
    }
  }
  return result;
}
