import { expect, it } from 'vitest';
import type { Clip, Finding, TrackFrame } from '../api/types';
import { copyRange, sceneAt, toAfterEffects, toKeyframes } from './movement';

const clip: Clip = {
  playbackUrl: '',
  posterUrl: '',
  durationMs: 1000,
  fpsNum: 30,
  fpsDen: 1,
  width: 720,
  height: 1280,
};
const at = (type: Finding['type'], first: number, last: number): Finding => ({
  type,
  startMs: Math.floor((first * 1000) / 30),
  endMs: Math.floor(((last + 1) * 1000) / 30),
});

it('knows the shot, a one-framer and how far a flash has faded', () => {
  const findings = [at('CUT', 10, 10), at('ONE_FRAMER', 14, 14), at('FLASH', 20, 23)];
  expect(sceneAt(clip, findings, 9)).toEqual({ shot: 0, oneFramer: false, flash: 0 });
  expect(sceneAt(clip, findings, 10).shot).toBe(1);
  expect(sceneAt(clip, findings, 14).oneFramer).toBe(true);
  expect(sceneAt(clip, findings, 15).oneFramer).toBe(false);
  expect([20, 21, 22, 23, 24].map((frame) => sceneAt(clip, findings, frame).flash)).toEqual([1, 0.75, 0.5, 0.25, 0]);
});

it('copies one frame around a movement, but never across a cut', () => {
  const shake = at('SHAKE', 10, 15);
  expect(copyRange(clip, { findings: [shake], track: [] }, shake)).toEqual({ first: 9, last: 16 });
  const cuts = [at('CUT', 10, 10), at('CUT', 16, 16)];
  expect(copyRange(clip, { findings: [...cuts, shake], track: [] }, shake)).toEqual({ first: 10, last: 15 });
  expect(copyRange(clip, { findings: [], track: [] }, null)).toEqual({ first: 0, last: 29 });
});

it('writes keyframes the way After Effects does, without what never changes', () => {
  const track: TrackFrame[] = [
    [0, 0, 1, 0, 1],
    [0.1, -0.05, 1.5, 0, 1],
  ];
  expect(toAfterEffects(toKeyframes(track, { first: 0, last: 1 }, 1080), clip, 1080)).toBe(
    [
      'Adobe After Effects 8.0 Keyframe Data',
      '',
      '\tUnits Per Second\t30',
      '\tSource Width\t1080',
      '\tSource Height\t1920',
      '\tSource Pixel Aspect Ratio\t1',
      '\tComp Pixel Aspect Ratio\t1',
      '',
      'Transform\tPosition',
      '\tFrame\tX pixels\tY pixels\tZ pixels',
      '\t0\t540\t960\t0',
      '\t1\t648\t906\t0',
      '',
      'Transform\tScale',
      '\tFrame\tX percent\tY percent\tZ percent',
      '\t0\t100\t100\t100',
      '\t1\t150\t150\t100',
      '',
      '',
      'End of Keyframe Data',
      '',
    ].join('\n'),
  );
});
