import { expect, it } from 'vitest';
import { cornersOf, poseAt } from './card-pose';

it('loops without a jump', () => {
  const [end, start] = [poseAt(6.599), poseAt(0)];
  for (const key of Object.keys(start) as (keyof typeof start)[]) expect(end[key]).toBeCloseTo(start[key], 1);
});

it('puts a card without any turn where it belongs, and makes the far side smaller', () => {
  const flat = { x: 0, y: 0, scale: 1, rx: 0, ry: 0, rz: 0 };
  expect(cornersOf(flat, 1, 0.5).map((value) => value + 0)).toEqual([-0.5, -0.25, 0.5, -0.25, 0.5, 0.25, -0.5, 0.25]);
  const [, top, , farTop] = cornersOf({ ...flat, ry: -40 }, 1, 0.5);
  expect(Math.abs(farTop!)).toBeLessThan(Math.abs(top!));
});
