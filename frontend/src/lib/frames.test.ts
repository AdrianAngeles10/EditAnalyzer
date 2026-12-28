import { describe, expect, it } from 'vitest';
import { frameAt, frameCount, frameOfMs, frameStartMs, seekTime, stepFrames } from './frames';

const clips = [
  { name: '24', durationMs: 3000, fpsNum: 24, fpsDen: 1 },
  { name: '29.97', durationMs: 15000, fpsNum: 30000, fpsDen: 1001 },
  { name: '30', durationMs: 3000, fpsNum: 30, fpsDen: 1 },
  { name: '59.94', durationMs: 15000, fpsNum: 60000, fpsDen: 1001 },
];

describe('frames', () => {
  it.each(clips)('seeking to any frame at $name fps shows that frame', (clip) => {
    for (let frame = 0; frame < frameCount(clip); frame++) {
      expect(frameAt(clip, seekTime(clip, frame))).toBe(frame);
    }
  });

  it.each(clips)('a time on a frame boundary at $name fps belongs to the frame it starts', (clip) => {
    for (let frame = 0; frame < frameCount(clip); frame++) {
      expect(frameAt(clip, (frame * clip.fpsDen) / clip.fpsNum)).toBe(frame);
    }
  });

  it.each(clips)('a step stored in milliseconds at $name fps keeps its exact frames', (clip) => {
    for (let frame = 0; frame < frameCount(clip); frame++) {
      const step = { startMs: frameStartMs(clip, frame), endMs: frameStartMs(clip, frame + 1) };
      expect(stepFrames(clip, step)).toEqual({ first: frame, last: frame });
      expect(frameOfMs(clip, step.startMs)).toBe(frame);
    }
  });

  it('stays inside the clip', () => {
    const clip = clips[2]!;
    expect(frameAt(clip, -1)).toBe(0);
    expect(frameAt(clip, 99)).toBe(89);
    expect(seekTime(clip, 500)).toBeLessThan(3);
  });

  it('gives neighboring steps no shared or missing frames', () => {
    const clip = clips[2]!;
    expect(stepFrames(clip, { startMs: 0, endMs: 1000 })).toEqual({ first: 0, last: 29 });
    expect(stepFrames(clip, { startMs: 1000, endMs: 1500 })).toEqual({ first: 30, last: 44 });
    expect(stepFrames(clip, { startMs: 1500, endMs: 3000 })).toEqual({ first: 45, last: 89 });
  });
});
