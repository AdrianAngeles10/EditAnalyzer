import { newSetting, type SettingForm, type StepForm } from '../../lib/effect-form';
import { FormField } from '../FormField';

interface Props {
  number: number;
  step: StepForm;
  isFirst: boolean;
  isLast: boolean;
  /** Finds the server's message for a field of this step. */
  errorFor: (field: string) => string | undefined;
  /** Seconds where the frame on screen starts and ends, or null without a clip. */
  currentTime: () => { start: string; end: string } | null;
  onChange: (change: Partial<StepForm>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}

export function StepFields({ number, step, isFirst, isLast, errorFor, currentTime, onChange, onMove, onRemove }: Props) {
  const changeSetting = (key: number, change: Partial<SettingForm>) =>
    onChange({ settings: step.settings.map((setting) => (setting.key === key ? { ...setting, ...change } : setting)) });

  return (
    <li className="step-fields">
      <fieldset>
        <legend>Step {number}</legend>
        <FormField label="Title" error={errorFor('title')}>
          {(control) => (
            <input
              {...control}
              value={step.title}
              maxLength={120}
              required
              onChange={(event) => onChange({ title: event.target.value })}
            />
          )}
        </FormField>
        <FormField label="What to do" error={errorFor('body')}>
          {(control) => (
            <textarea
              {...control}
              value={step.body}
              rows={3}
              maxLength={2000}
              required
              onChange={(event) => onChange({ body: event.target.value })}
            />
          )}
        </FormField>

        <div className="times">
          {(['start', 'end'] as const).map((edge) => (
            <div className="time" key={edge}>
              <FormField
                label={edge === 'start' ? 'Starts at (seconds)' : 'Ends at (seconds)'}
                error={errorFor(`${edge}Ms`)}
              >
                {(control) => (
                  <input
                    {...control}
                    type="number"
                    min={0}
                    max={15.1}
                    step="any"
                    value={step[edge]}
                    required
                    onChange={(event) => onChange({ [edge]: event.target.value })}
                  />
                )}
              </FormField>
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  const time = currentTime();
                  if (time) onChange({ [edge]: time[edge] });
                }}
              >
                {edge === 'start' ? 'Start at this frame' : 'End after this frame'}
              </button>
            </div>
          ))}
        </div>

        {step.settings.length > 0 && (
          <ul className="setting-list" aria-label={`Settings for step ${number}`}>
            {step.settings.map((setting) => (
              <li key={setting.key}>
                <input
                  aria-label="Setting name"
                  placeholder="Blur length"
                  value={setting.name}
                  maxLength={80}
                  required
                  onChange={(event) => changeSetting(setting.key, { name: event.target.value })}
                />
                <input
                  aria-label="Setting value"
                  placeholder="40"
                  value={setting.value}
                  maxLength={200}
                  required
                  onChange={(event) => changeSetting(setting.key, { value: event.target.value })}
                />
                <button
                  type="button"
                  className="text-button"
                  aria-label={`Remove setting ${setting.name}`}
                  onClick={() => onChange({ settings: step.settings.filter(({ key }) => key !== setting.key) })}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="row-actions">
          <button
            type="button"
            disabled={step.settings.length >= 15}
            onClick={() => onChange({ settings: [...step.settings, newSetting()] })}
          >
            Add setting
          </button>
          <button type="button" aria-label={`Move step ${number} up`} disabled={isFirst} onClick={() => onMove(-1)}>
            Move up
          </button>
          <button type="button" aria-label={`Move step ${number} down`} disabled={isLast} onClick={() => onMove(1)}>
            Move down
          </button>
          <button type="button" className="text-button" aria-label={`Remove step ${number}`} onClick={onRemove}>
            Remove step
          </button>
        </div>
      </fieldset>
    </li>
  );
}
