import { DIFFICULTIES, type Difficulty, type Software } from '../../api/types';
import { newStep, type BreakdownForm, type StepForm } from '../../lib/effect-form';
import { DIFFICULTY_LABELS } from '../../lib/labels';
import { CurveImageField } from './CurveImageField';
import { FormField } from '../FormField';
import { StepFields } from './StepFields';

interface Props {
  breakdown: BreakdownForm;
  /** Every software except those used by the effect's other breakdowns. */
  choices: Software[];
  name: string;
  errorFor: (field: string) => string | undefined;
  currentTime: () => { start: string; end: string } | null;
  onChange: (change: Partial<BreakdownForm>) => void;
  onRemove: () => void;
  onFocus: () => void;
}

export function BreakdownFields({
  breakdown,
  choices,
  name,
  errorFor,
  currentTime,
  onChange,
  onRemove,
  onFocus,
}: Props) {
  const { steps } = breakdown;

  const changeStep = (key: number, change: Partial<StepForm>) =>
    onChange({ steps: steps.map((step) => (step.key === key ? { ...step, ...change } : step)) });

  const moveStep = (index: number, by: -1 | 1) => {
    const next = [...steps];
    const [step] = next.splice(index, 1);
    next.splice(index + by, 0, step!);
    onChange({ steps: next });
  };

  return (
    <section className="breakdown-fields" aria-label={`Steps in ${name}`} onFocus={onFocus}>
      <h2>Steps in {name}</h2>
      <div className="times">
        <FormField label="Software" error={errorFor('software')}>
          {(control) => (
            <select
              {...control}
              value={breakdown.software}
              onChange={(event) => onChange({ software: event.target.value })}
            >
              {choices.map((software) => (
                <option key={software.slug} value={software.slug}>
                  {software.name}
                </option>
              ))}
            </select>
          )}
        </FormField>
        <FormField label="Difficulty" error={errorFor('difficulty')}>
          {(control) => (
            <select
              {...control}
              value={breakdown.difficulty}
              onChange={(event) => onChange({ difficulty: event.target.value as Difficulty })}
            >
              {DIFFICULTIES.map((difficulty) => (
                <option key={difficulty} value={difficulty}>
                  {DIFFICULTY_LABELS[difficulty]}
                </option>
              ))}
            </select>
          )}
        </FormField>
      </div>

      <ol className="step-list">
        {steps.map((step, index) => (
          <StepFields
            key={step.key}
            number={index + 1}
            step={step}
            isFirst={index === 0}
            isLast={index === steps.length - 1}
            errorFor={(field) => errorFor(`steps.${index}.${field}`)}
            currentTime={currentTime}
            onChange={(change) => changeStep(step.key, change)}
            onMove={(by) => moveStep(index, by)}
            onRemove={() => onChange({ steps: steps.filter(({ key }) => key !== step.key) })}
          />
        ))}
      </ol>
      {errorFor('steps') && <p className="field-error">{errorFor('steps')}</p>}
      <button
        type="button"
        disabled={steps.length >= 20}
        // A new step usually starts where the last one ends.
        onClick={() => onChange({ steps: [...steps, newStep(steps.at(-1)?.end ?? '0')] })}
      >
        Add step
      </button>

      <CurveImageField
        imageId={breakdown.curveImageId}
        error={errorFor('curveImageId')}
        onChange={(curveImageId) => onChange({ curveImageId })}
      />
      <button type="button" className="text-button" onClick={onRemove}>
        Remove {name} from this effect
      </button>
    </section>
  );
}
