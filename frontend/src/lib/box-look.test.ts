import { expect, it } from 'vitest';
import type { FindingType } from '../api/types';
import { bent, boxLookAt, moved } from './box-look';

const clip = { playbackUrl: '', posterUrl: '', durationMs: 1000, fpsNum: 30, fpsDen: 1, width: 1080, height: 1920 };
const from10to20 = (type: FindingType) => ({ type, startMs: 333, endMs: 666 });
const shotAt = (frame: number) => (frame < 20 ? 0 : 1);

it('uses what was measured, and only while the effect lasts', () => {
  const looks = Array(30).fill({ blur: 0.8, angle: 90 });
  const at = (frame: number) => boxLookAt(clip, { findings: [from10to20('DIRECTIONAL_BLUR')], looks }, frame, shotAt).blur;
  expect(at(12)).toEqual({ kind: 'line', strength: 0.8, angle: 90 });
  expect(at(9)).toBeNull();
  expect(at(20)).toBeNull();
});

it('takes a picture away little by little when nothing was measured', () => {
  const at = (frame: number) => boxLookAt(clip, { findings: [from10to20('LUMA_KEY')], looks: [] }, frame, shotAt).key!;
  expect(at(10).left).toBeGreaterThan(at(15).left);
  expect(at(15).left).toBeGreaterThan(at(19).left);
  expect(at(15)).toMatchObject({ kind: 'light', onto: 'next', shot: 0 });
});

it('bends the edges more than the middle', () => {
  const place = bent((u, v) => [u, v], 0.2, 1000);
  expect(place(0, 0)).toEqual([0, 0]);
  expect(place(500, 0)[0]).toBeCloseTo(600);
  expect(place(250, 0)[0]).toBeCloseTo(262.5);
});

it('moves a place the way the track says', () => {
  const [x, y] = moved((u, v) => [u, v], [0.1, 0, 2, Math.PI / 2, 1], 1000)(50, 0);
  expect(x).toBeCloseTo(100);
  expect(y).toBeCloseTo(100);
});
