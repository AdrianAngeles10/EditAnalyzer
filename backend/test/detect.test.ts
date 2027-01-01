import { describe, expect, it } from 'vitest';
import { project, turnOf } from '../src/analysis/cards.ts';
import { analyze } from '../src/analysis/detect.ts';
import type { Frames } from '../src/analysis/frames.ts';

const WIDTH = 144;
const HEIGHT = 256;
const FPS = 30;

interface View {
  x?: number;
  y?: number;
  scale?: number;
  angle?: number;
}

/** A made-up picture full of soft blobs. Every seed gives another picture. */
function picture(seed: number) {
  let state = seed;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const blobs = Array.from({ length: 260 }, () => ({
    x: (random() - 0.5) * WIDTH * 2.4,
    y: (random() - 0.5) * HEIGHT * 2.4,
    size: 3 + random() * 7,
    light: random() < 0.5 ? -90 : 90,
  }));
  return ({ x = 0, y = 0, scale = 1, angle = 0 }: View = {}) => {
    const values = new Float32Array(WIDTH * HEIGHT).fill(120);
    for (const blob of blobs) {
      const cx = scale * (blob.x * Math.cos(angle) - blob.y * Math.sin(angle)) + WIDTH / 2 + x;
      const cy = scale * (blob.x * Math.sin(angle) + blob.y * Math.cos(angle)) + HEIGHT / 2 + y;
      const size = blob.size * scale;
      for (let py = Math.max(0, Math.floor(cy - size)); py < Math.min(HEIGHT, cy + size); py++) {
        for (let px = Math.max(0, Math.floor(cx - size)); px < Math.min(WIDTH, cx + size); px++) {
          const distance = Math.hypot(px - cx, py - cy) / size;
          if (distance < 1) values[py * WIDTH + px]! += blob.light * (1 - distance) * 1.5;
        }
      }
    }
    return Uint8Array.from(values, (value) => Math.min(255, Math.max(0, value)));
  };
}

const one = picture(11);
const two = picture(22);
const three = picture(33);

const times = <T>(count: number, make: (i: number) => T) => Array.from({ length: count }, (_, i) => make(i));

const inColor = (image: Uint8Array) => Uint8Array.from({ length: image.length * 3 }, (_, i) => image[Math.floor(i / 3)]!);

function look(images: Uint8Array[], colored = images.map(inColor)) {
  const frames: Frames = {
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    images,
    colors: images.map(() => new Uint8Array(432)),
    outlines: { width: WIDTH, height: HEIGHT, images },
    pictures: { width: WIDTH, height: HEIGHT, images: colored },
  };
  return analyze(frames);
}

const find = (images: Uint8Array[]) => look(images).findings;

const types = (images: Uint8Array[]) => find(images).map(({ type }) => type);
const ms = (frame: number) => Math.floor((frame * 1000) / FPS);

describe('findings', () => {
  it('finds nothing in a still picture or a slightly unsteady one', () => {
    expect(find(times(30, () => one()))).toEqual([]);
    expect(find(times(60, (i) => one({ x: 1.5 * Math.sin(i / 9), y: Math.sin(i / 7) })))).toEqual([]);
  });

  it('finds a cut at its exact frame', () => {
    expect(find([...times(12, () => one()), ...times(12, () => two())])).toEqual([
      { type: 'CUT', startMs: ms(12), endMs: ms(13) },
    ]);
  });

  it('tells a one-framer from a cut', () => {
    const inside = [...times(12, () => one()), two(), ...times(12, () => one())];
    expect(find(inside)).toEqual([{ type: 'ONE_FRAMER', startMs: ms(12), endMs: ms(13) }]);
    const beforeCut = [...times(12, () => one()), two(), ...times(12, () => three())];
    expect(types(beforeCut).sort()).toEqual(['CUT', 'ONE_FRAMER']);
  });

  it('does not take the real picture between two one-framers for a third', () => {
    const images = [...times(10, () => one()), two(), one(), three(), ...times(10, () => one())];
    expect(types(images)).toEqual(['ONE_FRAMER', 'ONE_FRAMER']);
  });

  it('finds a flash, and the cut below it', () => {
    const faded = (image: Uint8Array, white: number) => image.map((value) => value + (255 - value) * white);
    const flash = (after: () => Uint8Array) => times(5, (i) => faded(after(), 1 - i / 5));
    expect(types([...times(10, () => one()), ...flash(one), ...times(10, () => one())])).toEqual(['FLASH']);
    expect(types([...times(10, () => one()), ...flash(two), ...times(10, () => two())])).toEqual(['CUT', 'FLASH']);
  });

  it('finds a shake', () => {
    const images = times(34, (i) => one(i >= 12 && i < 22 ? { x: (i % 2 ? 1 : -1) * 6, y: (i % 3) * 2 } : {}));
    const found = find(images);
    expect(found.map(({ type }) => type)).toEqual(['SHAKE']);
    expect(Math.abs(found[0]!.startMs - ms(12))).toBeLessThanOrEqual(67);
    expect(Math.abs(found[0]!.endMs - ms(22))).toBeLessThanOrEqual(67);
  });

  it.each([
    ['ZOOM', (part: number) => ({ scale: 1 + 0.4 * part })],
    ['SLIDE', (part: number) => ({ x: 60 * part })],
    ['SPIN', (part: number) => ({ angle: 0.5 * part })],
  ])('finds a %s', (type, move) => {
    const part = (i: number) => Math.min(1, Math.max(0, (i - 10) / 12));
    expect(types(times(32, (i) => one(move(part(i)))))).toEqual([type]);
  });

  it('ignores something small that moves through a still picture', () => {
    const images = times(40, (i) => {
      const image = one();
      for (let y = 120; y < 200; y++) for (let x = i * 3; x < i * 3 + 24; x++) image[y * WIDTH + x] = (x * y) % 255;
      return image;
    });
    expect(find(images)).toEqual([]);
  });

  it('copes with clips of no or one frame', () => {
    expect(find([])).toEqual([]);
    expect(find([one()])).toEqual([]);
  });
});

/** Averages the picture over the places that a blur mixes together. */
const mixed = (image: Uint8Array, places: (x: number, y: number) => (readonly [number, number])[]) =>
  image.map((_, i) => {
    const values = places(i % WIDTH, Math.floor(i / WIDTH)).map(([x, y]) => {
      const inside = (value: number, size: number) => Math.min(size - 1, Math.max(0, Math.round(value)));
      return image[inside(y, HEIGHT) * WIDTH + inside(x, WIDTH)]!;
    });
    return values.reduce((sum, value) => sum + value, 0) / values.length;
  });

describe('how the picture looks', () => {
  /** More contrast than the other tests need, as in a real picture. */
  const strong = (image: Uint8Array) => image.map((value) => Math.min(255, Math.max(0, (value - 120) * 2.5 + 128)));
  const first = strong(one());
  const second = strong(two());
  const during = (change: (image: Uint8Array, part: number) => Uint8Array) =>
    times(36, (i) => (i >= 12 && i < 24 ? change(first, (i - 12) / 11) : first));
  const line = times(15, (k) => k - 7);

  it.each([
    ['BLUR', (x: number, y: number) => line.flatMap((a) => line.filter((b) => a * a + b * b < 40).map((b) => [x + a, y + b] as const))],
    ['DIRECTIONAL_BLUR', (x: number, y: number) => line.map((k) => [x + k * 1.5, y] as const)],
    ['RADIAL_BLUR', (x: number, y: number) =>
      line.map((k) => [x + (x - WIDTH / 2) * k * 0.014, y + (y - HEIGHT / 2) * k * 0.014] as const)],
    ['SPIN_BLUR', (x: number, y: number) =>
      line.map((k) => [x - (y - HEIGHT / 2) * k * 0.014, y + (x - WIDTH / 2) * k * 0.014] as const)],
  ])('finds a %s', (type, places) => {
    const blurred = mixed(first, places);
    expect(types(during(() => blurred))).toEqual([type]);
  });

  it('finds a luma key that eats up the picture from dark to bright', () => {
    const lit = first.map(
      (value, i) => value * 0.5 + 60 + 60 * Math.sin((i % WIDTH) / 13) * Math.cos(Math.floor(i / WIDTH) / 17),
    );
    const images = [
      ...times(14, () => lit),
      ...times(10, (i) => lit.map((value) => (value > 40 + i * 15 ? value : 0))),
      ...times(14, () => second),
    ];
    expect(types(images)).toContain('LUMA_KEY');
  });

  it('finds a dissolve, and counts it as one cut', () => {
    const images = [
      ...times(14, () => first),
      ...times(12, (i) => first.map((value, k) => value + ((second[k]! - value) * (i + 1)) / 13)),
      ...times(14, () => second),
    ];
    expect(types(images).sort()).toEqual(['CUT', 'DISSOLVE']);
  });

  it('finds an inverted picture without taking it for a cut', () => {
    expect(types(during((image) => image.map((value) => 255 - value)))).toEqual(['INVERT']);
  });

  it('finds a mosaic', () => {
    const size = 9;
    const blocks = mixed(first, (x, y) => {
      const [left, top] = [Math.floor(x / size) * size, Math.floor(y / size) * size];
      return times(size * size, (k) => [left + (k % size), top + Math.floor(k / size)] as const);
    });
    expect(types(during(() => blocks))).toEqual(['MOSAIC']);
  });

  it('finds a border that closes in, but not one that is always there', () => {
    const framed = (image: Uint8Array, size: number) =>
      image.map((value, i) => (i % WIDTH < size || i % WIDTH >= WIDTH - size ? 60 : value));
    const closing = times(36, (i) => framed(first, Math.max(0, Math.min(20, (i - 10) * 3))));
    expect(types(closing)).toEqual(['BORDER']);
    const border = look(closing).looks.at(-1)!.border!;
    expect(border).toMatchObject({ color: '#3c3c3c', top: 0, bottom: 0 });
    expect(Math.abs(border.left - 20 / WIDTH)).toBeLessThan(0.02);
    expect(types(times(30, () => framed(first, 20)))).toEqual([]);
  });

  it('finds colors that shift, and a picture that loses them', () => {
    const images = times(40, () => first);
    const tinted = (turn: (i: number) => number) =>
      images.map((image, i) =>
        Uint8Array.from({ length: image.length * 3 }, (_, k) => {
          const value = image[Math.floor(k / 3)]!;
          const color = value * 0.5 * Math.cos(turn(i) + value / 40 + ((k % 3) * 2 * Math.PI) / 3);
          return Math.min(255, Math.max(0, value * 0.6 + (turn(i) < 0 ? 0 : color)));
        }),
      );
    const kinds = (turn: (i: number) => number) => look(images, tinted(turn)).findings.map(({ type }) => type);
    expect(kinds(() => 1)).toEqual([]);
    expect(kinds((i) => Math.max(0, Math.min(18, i - 10)) * 0.14)).toEqual(['RECOLOR']);
    expect(kinds((i) => (i >= 12 && i < 26 ? -1 : 1))).toEqual(['BLACK_WHITE']);
  }, 20_000);

  it('finds a warp and does not call it a zoom', () => {
    const size = (i: number) => 0.13 * Math.sin((Math.PI * Math.max(0, Math.min(12, i - 12))) / 12);
    const images = times(36, (i) =>
      mixed(first, (x, y) => {
        const [dx, dy] = [(x - WIDTH / 2) / (WIDTH / 2), (y - HEIGHT / 2) / (WIDTH / 2)];
        const by = 1 + size(i) * (dx * dx + dy * dy);
        return [[(dx * by * WIDTH) / 2 + WIDTH / 2, (dy * by * WIDTH) / 2 + HEIGHT / 2]];
      }),
    );
    expect(types(images)).toEqual(['WARP']);
  });
});

describe('the track', () => {
  const still = [0, 0, 1, 0, 1];

  it('has one resting entry for every frame when nothing moves', () => {
    expect(look(times(8, () => one())).track).toEqual(times(8, () => still));
  });

  it('follows the picture and measures from where it rests', () => {
    const moved = { x: 10, y: -6, scale: 1.2, angle: 0.1 };
    const { track } = look([...times(4, () => one(moved)), ...times(16, () => one())]);
    const [x, y, scale, angle, measured] = track[2]!;
    expect(Math.abs(x - 10 / WIDTH)).toBeLessThan(0.006);
    expect(Math.abs(y + 6 / WIDTH)).toBeLessThan(0.006);
    expect(Math.abs(scale - 1.2)).toBeLessThan(0.01);
    expect(Math.abs(angle - 0.1)).toBeLessThan(0.01);
    expect(measured).toBe(1);
    expect(track.at(-1)).toEqual(still);
  });

  it('starts over at a cut, and fills in frames that a one-framer hides', () => {
    const images = [...times(10, () => one()), two(), ...times(10, () => one()), ...times(10, () => three())];
    const { track } = look(images);
    expect(track).toHaveLength(31);
    expect(track[10]).toEqual([0, 0, 1, 0, 0]);
    expect(track.filter((_, i) => i !== 10)).toEqual(times(30, () => still));
  });
});

describe('cards', () => {
  type Pose = Parameters<typeof project>[0];
  const SHAPE = 1.2;

  /** Draws cards on black, each with a pattern of its own. */
  function draw(poses: Pose[], seeds = [1, 2]) {
    const image = new Uint8Array(WIDTH * HEIGHT);
    poses.forEach((pose, k) => {
      const corners = project(pose, SHAPE).map((value) => value * WIDTH);
      const area = (a: number, b: number, x: number, y: number) =>
        (corners[b]! - corners[a]!) * (y - corners[a + 1]!) - (corners[b + 1]! - corners[a + 1]!) * (x - corners[a]!);
      for (let i = 0; i < image.length; i++) {
        const x = (i % WIDTH) + 0.5 - WIDTH / 2;
        const y = Math.floor(i / WIDTH) + 0.5 - HEIGHT / 2;
        const sides = [area(0, 2, x, y), area(2, 4, x, y), area(4, 6, x, y), area(6, 0, x, y)];
        if (sides.some((side) => side < 0)) continue;
        // Follows the card, so that the same card stays the same picture.
        const u = sides[3]! / (sides[3]! + sides[1]!);
        const v = sides[0]! / (sides[0]! + sides[2]!);
        image[i] = 90 + 60 * Math.sin(u * 9 * seeds[k]! + 1) * Math.cos(v * 7 + 2 * seeds[k]!);
      }
    });
    return image;
  }
  const rest: Pose = [0, 0, 0.6, 0, 0, 8];
  const black = () => new Uint8Array(WIDTH * HEIGHT);

  it('calculates the angles back from the corners', () => {
    const pose: Pose = [0.1, -0.05, 0.5, 12, -48, 9];
    const flat = project(pose, SHAPE).map((value) => value * WIDTH);
    const quad = [0, 2, 4, 6].map((i) => [flat[i]!, flat[i + 1]!] as const) as Parameters<typeof turnOf>[0];
    const turn = turnOf(quad, WIDTH)!;
    expect([turn.x, turn.y, turn.scale, turn.rx, turn.ry, turn.rz].map((v) => Math.round(v * 1000) / 1000)).toEqual(pose);
    expect(turn.shape).toBeCloseTo(SHAPE);
  });

  it('finds a card that swings in, without a cut', () => {
    const swing = [60, 38, 22, 11, 5, 2];
    const { findings, cards } = look(times(24, (i) => draw([[0, 0, 0.6, 0, swing[i] ?? 0, 8]])));
    expect(findings.map(({ type }) => type)).toEqual(['TURN']);
    expect(cards[20]).toHaveLength(1);
    expect(Math.abs(cards[1]![0]!.turn!.ry - 38)).toBeLessThan(5);
    expect(Math.abs(cards[20]![0]!.turn!.rz - 8)).toBeLessThan(1);
  });

  it('finds two cards that touch', () => {
    const pair: Pose[] = [[-0.21, 0, 0.4, 0, 0, -10], [0.21, 0, 0.4, 0, 0, 8]];
    const { findings, cards } = look(times(12, () => draw(pair)));
    expect(findings).toEqual([{ type: 'PAIR', startMs: 0, endMs: ms(12) }]);
    expect(cards[5]!.map(({ turn }) => Math.round(turn!.rz / 2) * 2)).toEqual([-10, 8]);
  });

  it('finds black frames, and only a cut when another picture follows', () => {
    const same = [...times(10, () => draw([rest])), black(), ...times(10, () => draw([rest]))];
    expect(find(same)).toEqual([{ type: 'BLACK', startMs: ms(10), endMs: ms(11) }]);
    const other = [...times(10, () => draw([rest])), black(), ...times(10, () => draw([rest], [5]))];
    expect(types(other)).toEqual(['BLACK', 'CUT']);
  });

  it('has no cards when the picture fills the frame', () => {
    expect(look(times(5, () => one())).cards).toEqual(times(5, () => []));
  });
});
