import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ApiError, fetchEffect } from '../api/client';
import type { EffectDetail } from '../api/types';
import { EffectPlayer } from '../components/EffectPlayer';
import { Message } from '../components/Message';
import { SaveControls } from '../components/SaveControls';
import { formatTime } from '../lib/frames';
import { DIFFICULTY_LABELS, TYPE_LABELS } from '../lib/labels';

export function EffectPage() {
  const { slug = '' } = useParams();
  const effect = useQuery({
    queryKey: ['effect', slug],
    queryFn: ({ signal }) => fetchEffect(slug, signal),
  });

  if (effect.isPending) return <p role="status">Loading effect</p>;

  if (effect.isError) {
    const missing = effect.error instanceof ApiError && effect.error.status === 404;
    return (
      <Message title={missing ? 'This effect does not exist' : 'The effect did not load'}>
        <p>{missing ? 'It may have been removed or renamed.' : 'The server could not be reached or had a problem.'}</p>
        {missing ? (
          <Link to="/">See all effects</Link>
        ) : (
          <button type="button" onClick={() => effect.refetch()}>
            Try again
          </button>
        )}
      </Message>
    );
  }

  return <EffectView key={effect.data.slug} effect={effect.data} />;
}

function EffectView({ effect }: { effect: EffectDetail }) {
  const [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<number | null>(null);
  const [active, setActive] = useState<number | null>(null);

  const breakdown =
    effect.breakdowns.find(({ software }) => software.slug === params.get('software')) ??
    effect.breakdowns[0];
  const steps = breakdown?.steps ?? [];

  const chooseSoftware = (slug: string) => {
    setSelected(null);
    setParams({ software: slug }, { replace: true, preventScrollReset: true });
  };

  return (
    <article className="effect" data-type={effect.type} data-shape={effect.clip.height > effect.clip.width ? 'tall' : 'wide'}>
      <title>{`${effect.title} | EditorAnalyzer`}</title>

      <header className="effect-header">
        <h1>{effect.title}</h1>
        <p className="effect-type">{TYPE_LABELS[effect.type]}</p>
        <p className="effect-summary">{effect.summary}</p>
        {effect.otherNames.length > 0 && (
          <p>
            <strong>Also called</strong> {effect.otherNames.join(', ')}
          </p>
        )}
        <SaveControls slug={effect.slug} />
        {effect.placeholder && (
          <p className="placeholder-note">
            This is a placeholder for testing. The clip and steps are not a real breakdown.
          </p>
        )}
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
  );
}
