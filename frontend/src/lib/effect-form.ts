import type { Difficulty, EffectDraft, EffectType, Step } from '../api/types';

// The form keeps times as typed text in seconds, and gives every row a key so that React can tell
// them apart while rows are added, moved and removed.

export interface SettingForm {
  key: number;
  name: string;
  value: string;
}

export interface StepForm {
  key: number;
  title: string;
  body: string;
  start: string;
  end: string;
  settings: SettingForm[];
}

export interface BreakdownForm {
  key: number;
  software: string;
  difficulty: Difficulty;
  curveImageId: string | null;
  steps: StepForm[];
}

export interface EffectForm {
  title: string;
  summary: string;
  type: EffectType;
  /** Separated by commas. */
  otherNames: string;
  clipId: string;
  breakdowns: BreakdownForm[];
}

let lastKey = 0;
const nextKey = () => ++lastKey;

export const newSetting = (): SettingForm => ({ key: nextKey(), name: '', value: '' });

export const newStep = (start = ''): StepForm => ({ key: nextKey(), title: '', body: '', start, end: '', settings: [] });

export const newBreakdown = (software: string): BreakdownForm => ({
  key: nextKey(),
  software,
  difficulty: 'BEGINNER',
  curveImageId: null,
  steps: [newStep('0')],
});

export const emptyForm = (): EffectForm => ({
  title: '',
  summary: '',
  type: 'TRANSITION',
  otherNames: '',
  clipId: '',
  breakdowns: [],
});

/** Starts an effect page from an answer. The author still has to say what people see on screen. */
export const formFromAnswer = (answer: { title: string; body: string }, software: string): EffectForm => ({
  ...emptyForm(),
  // A question may be longer than the name of an effect.
  title: answer.title.slice(0, 120),
  breakdowns: [{ ...newBreakdown(software), steps: [{ ...newStep('0'), body: answer.body }] }],
});

export const toSeconds = (ms: number) => String(ms / 1000);
const toMs = (seconds: string) => Math.round(Number(seconds) * 1000);

export function toForm(draft: EffectDraft): EffectForm {
  return {
    title: draft.title,
    summary: draft.summary,
    type: draft.type,
    otherNames: draft.otherNames.join(', '),
    clipId: draft.clipId ?? '',
    breakdowns: draft.breakdowns.map((breakdown) => ({
      ...breakdown,
      key: nextKey(),
      steps: breakdown.steps.map((step) => ({
        key: nextKey(),
        title: step.title,
        body: step.body,
        start: toSeconds(step.startMs),
        end: toSeconds(step.endMs),
        settings: step.settings.map((setting) => ({ ...setting, key: nextKey() })),
      })),
    })),
  };
}

export function toDraft(form: EffectForm): EffectDraft {
  return {
    title: form.title.trim(),
    summary: form.summary.trim(),
    type: form.type,
    otherNames: form.otherNames
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    clipId: form.clipId || null,
    breakdowns: form.breakdowns.map(({ software, difficulty, curveImageId, steps }) => ({
      software,
      difficulty,
      curveImageId,
      steps: steps.map((step) => ({
        title: step.title.trim(),
        body: step.body.trim(),
        startMs: toMs(step.start),
        endMs: toMs(step.end),
        settings: step.settings.map(({ name, value }) => ({ name: name.trim(), value: value.trim() })),
      })),
    })),
  };
}

/** Reads the value that a server message such as "breakdowns.0.steps.1.endMs" is about. */
function valueAt(draft: EffectDraft, field: string): string | undefined {
  const value = field
    .split('.')
    .reduce<unknown>((part, name) => (part as Record<string, unknown> | undefined)?.[name], draft);
  return JSON.stringify(value);
}

/** Whether a field changed since the draft was sent, which makes the server's message about it outdated. */
export const changedSince = (sent: EffectDraft, now: EffectDraft, field: string) =>
  valueAt(sent, field) !== valueAt(now, field);

/** The steps that already have a usable time, for the timeline below the player. */
export function timelineSteps(steps: StepForm[], durationMs: number): Step[] {
  return steps.flatMap((step, index) => {
    const startMs = toMs(step.start);
    const endMs = toMs(step.end);
    const usable = step.start && step.end && startMs >= 0 && endMs > startMs && startMs < durationMs;
    return usable
      ? [{ position: index + 1, title: step.title || 'No title yet', body: '', startMs, endMs, settings: [] }]
      : [];
  });
}
