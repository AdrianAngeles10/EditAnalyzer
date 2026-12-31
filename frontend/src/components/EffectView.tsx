import { useState } from 'react';
import { useSearchParams } from 'react-router';
import type { EffectDetail } from '../api/types';
import { formatTime } from '../lib/frames';
import { DIFFICULTY_LABELS, TYPE_LABELS } from '../lib/labels';
import { EffectPlayer } from './EffectPlayer';
import { Message } from './Message';
import { Panel } from './Panel';
import { ReportControl } from './ReportControl';
import { SaveControls } from './SaveControls';

interface Props {
  effect: EffectDetail;
  /** Shown to its author or an admin before it is public, so there is nothing to save or report yet. */
  preview?: boolean;
}

export function EffectView({ effect, preview = false }: Props) {
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);

  const breakdown =
    effect.breakdowns.find(({ software }) => software.slug === params.get('software')) ?? effect.breakdowns[0];
  const steps = breakdown?.steps ?? [];

  const chooseSoftware = (slug: string) => {
    setSelected(null);
    setParams({ software: slug }, { replace: true, preventScrollReset: true });
  };

  return (
    <Panel
      path={[{ label: 'effects', to: '/' }, { label: effect.slug }]}
      note={effect.placeholder ? 'Placeholder' : undefined}
    >
      <article
        className="effect"
        data-type={effect.type}
        data-shape={effect.clip.height > effect.clip.width ? 'tall' : 'wide'}
      >
        <title>{`${effect.title} | EditorAnalyzer`}</title>

        <header className="effect-header">
          <h1>{effect.title}</h1>
          <p className="effect-type">{TYPE_LABELS[effect.type]}</p>
          <p className="effect-summary">{effect.summary}</p>
          {effect.author && <p>Written by {effect.author}</p>}
          {effect.otherNames.length > 0 && (
            <p>
              <strong>Also called</strong> {effect.otherNames.join(', ')}
            </p>
          )}
          {!preview && <SaveControls slug={effect.slug} />}
          {effect.placeholder && (
            <p className="placeholder-note">
              This is a placeholder for testing. The clip and steps are not a real breakdown.
            </p>
          )}
          {!preview && !effect.placeholder && <ReportControl type="EFFECT" post={effect.slug} name="this effect" />}
        </header>

        {/* A new key resets the player when the steps change. */}
        <EffectPlayer
          key={breakdown?.software.slug}
          title={effect.title}
          clip={effect.clip}
          steps={steps}
          selected={selected}
          onSelect={setSelected}
          onActiveStepChange={setActive}
        />

        {breakdown ? (
          <section className="breakdown" aria-label="Breakdown">
            <div className="software-choice" role="group" aria-label="Software">
              {effect.breakdowns.map(({ software }) => (
                <button
                  type="button"
                  key={software.slug}
                  aria-pressed={software.slug === breakdown.software.slug}
                  onClick={() => chooseSoftware(software.slug)}
                >
                  {software.name}
                </button>
              ))}
            </div>
            <p>
              <strong>Difficulty</strong> {DIFFICULTY_LABELS[breakdown.difficulty]}
            </p>

            <ol className="steps">
              {steps.map((step) => (
                <li key={step.position} aria-current={step.position === active ? 'step' : undefined}>
                  <h2>{step.title}</h2>
                  <p className="step-time">
                    {formatTime(step.startMs)} to {formatTime(step.endMs)}
                  </p>
                  <p>{step.body}</p>
                  {step.settings.length > 0 && (
                    <dl>
                      {step.settings.map(({ name, value }) => (
                        <div key={name}>
                          <dt>{name}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              ))}
            </ol>

            {breakdown.curveImageUrl && (
              <figure>
                <img src={breakdown.curveImageUrl} alt={`Speed curve for ${effect.title}`} />
                <figcaption>Speed curve</figcaption>
              </figure>
            )}
          </section>
        ) : (
          <Message title="No breakdown yet" />
        )}
      </article>
    </Panel>
  );
}
