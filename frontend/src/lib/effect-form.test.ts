import { expect, it } from 'vitest';
import type { EffectDraft } from '../api/types';
import { changedSince, timelineSteps, toDraft, toForm } from './effect-form';

const draft: EffectDraft = {
  title: 'Whip pan',
  summary: 'It slides.',
  type: 'TRANSITION',
  otherNames: ['swish pan', 'blur slide'],
  clipId: 'c1',
  breakdowns: [
    {
      software: 'capcut',
      difficulty: 'ADVANCED',
      curveImageId: 'i1',
      steps: [
        { title: 'One', body: 'Do it.', startMs: 0, endMs: 1033, settings: [{ name: 'Blur', value: '40' }] },
        { title: 'Two', body: 'Do more.', startMs: 1033, endMs: 15015, settings: [] },
      ],
    },
  ],
};

it('opens and saves an effect without changing it', () => {
  expect(toDraft(toForm(draft))).toEqual(draft);
});

it('ignores spare commas between other names', () => {
  expect(toDraft({ ...toForm(draft), otherNames: ' a, ,b,, ' }).otherNames).toEqual(['a', 'b']);
});

it('knows which messages are outdated after a change', () => {
  const now = structuredClone(draft);
  now.breakdowns[0]!.steps[1]!.endMs = 2000;
  expect(changedSince(draft, now, 'breakdowns.0.steps.1.endMs')).toBe(true);
  expect(changedSince(draft, now, 'breakdowns.0.steps.0.endMs')).toBe(false);
  expect(changedSince(draft, { ...now, breakdowns: [] }, 'breakdowns.0.steps.0.endMs')).toBe(true);
});

it('only puts steps with a usable time on the timeline', () => {
  const { steps } = toForm(draft).breakdowns[0]!;
  const unfinished = { ...steps[0]!, end: '' };
  const backwards = { ...steps[0]!, start: '2', end: '1' };
  expect(timelineSteps([unfinished, backwards, steps[1]!], 20_000)).toMatchObject([{ position: 3, startMs: 1033 }]);
});
