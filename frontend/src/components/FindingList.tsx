import { memo } from 'react';
import { Link } from 'react-router';
import type { FindingType, Step } from '../api/types';
import { FINDINGS } from '../lib/findings';
import { formatTime } from '../lib/frames';

interface Props {
  steps: Step[];
  types: FindingType[];
  active: number | null;
  selected: number | null;
  onChoose: (step: Step) => void;
}

/** A long clip can have hundreds of these, so they are not drawn again for every frame. */
export const FindingList = memo(function FindingList({ steps, types, active, selected, onChoose }: Props) {
  return (
    <ol className="steps findings">
      {steps.map((step, index) => {
        const type = types[index]!;
        const { search, effect } = FINDINGS[type];
        return (
          <li
            key={`${type} ${step.startMs}`}
            data-finding={type}
            aria-current={step.position === active ? 'step' : undefined}
          >
            <h3>
              <button
                type="button"
                className="text-button"
                aria-pressed={step.position === selected}
                aria-label={`${step.title} at ${formatTime(step.startMs)}`}
                onClick={() => onChoose(step)}
              >
                {step.title}
              </button>
              {effect && <span className="effect-name meta">{effect}</span>}
            </h3>
            <span className="meta">{formatTime(step.startMs)}</span>
            {search && (
              <Link to={`/?q=${encodeURIComponent(search)}`} aria-label={`How to: ${step.title}`}>
                How to
              </Link>
            )}
          </li>
        );
      })}
    </ol>
  );
});
