import { expect, it } from 'vitest';
import { checkClip, type ChosenClip } from './clip-rules';

const clip: ChosenClip = { name: 'edit.mp4', bytes: 1000, type: 'video/mp4', seconds: 12 };

it('accepts a normal clip, and one that the browser cannot read', () => {
  expect(checkClip(clip)).toBeNull();
  expect(checkClip({ ...clip, seconds: 60.05 })).toBeNull();
  expect(checkClip({ ...clip, seconds: null, type: '' })).toBeNull();
});

it('says what is wrong and what to do about it', () => {
  expect(checkClip({ ...clip, seconds: 75 })).toMatch(/75 seconds long. Cut it down/);
  expect(checkClip({ ...clip, bytes: 201 * 1024 * 1024 })).toMatch(/bigger than 200 MB/);
  expect(checkClip({ ...clip, name: 'cat.png', type: 'image/png' })).toMatch(/cat.png is not a video/);
});

it('takes any other set of rules', () => {
  expect(checkClip(clip, [({ name }) => `no ${name}`])).toBe('no edit.mp4');
});
