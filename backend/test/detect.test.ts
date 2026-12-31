import { describe, expect, it } from 'vitest';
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

function look(images: Uint8Array[]) {
  const frames: Frames = {
    width: WIDTH,
    height: HEIGHT,
    fps: FPS,
    images,
    colors: images.map(() => new Uint8Array(432)),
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
