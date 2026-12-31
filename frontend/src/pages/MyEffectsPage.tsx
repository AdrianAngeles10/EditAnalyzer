import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { deleteEffect, fetchOwnEffects } from '../api/client';
import type { OwnEffectSummary } from '../api/types';
import { LoadFailed } from '../components/LoadFailed';
import { Panel } from '../components/Panel';
import { RequireUser } from '../components/RequireUser';
import { EFFECT_STATUS_LABELS } from '../lib/labels';
import { errorText } from '../lib/errors';

const OWN_EFFECTS_KEY = ['saved', 'own-effects'];

export function MyEffectsPage() {
  return (
    <RequireUser>
      <Panel path={[{ label: 'my-effects' }]}>
        <title>My effects | EditorAnalyzer</title>
        <div className="page-heading">
          <h1>My effects</h1>
          <Link className="button-link" to="/my-effects/new">
            Write an effect
          </Link>
        </div>
        <OwnEffects />
      </Panel>
    </RequireUser>
  );
}

function OwnEffects() {
  const effects = useQuery({ queryKey: OWN_EFFECTS_KEY, queryFn: ({ signal }) => fetchOwnEffects(signal) });

  if (effects.isPending) return <p role="status">Loading your effects</p>;
  if (effects.isError) {
    return <LoadFailed what="Your effects" onRetry={() => void effects.refetch()} />;
  }
  if (effects.data.length === 0) {
    return <p>You have not written any effects. Start with one you know well and explain it step by step.</p>;
  }
  return (
    <ul className="clip-list">
      {effects.data.map((effect) => (
        <EffectRow key={effect.id} effect={effect} />
      ))}
    </ul>
  );
}

function EffectRow({ effect }: { effect: OwnEffectSummary }) {
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: () => deleteEffect(effect.id),
    onSettled: () => client.invalidateQueries({ queryKey: OWN_EFFECTS_KEY }),
  });
  const removed = effect.status === 'REMOVED';

  return (
    <li>
      {effect.posterUrl ? (
        <img className="clip-picture" src={effect.posterUrl} alt="" />
      ) : (
        <div className="clip-picture" />
      )}
      <div>
        <p className="clip-name">
          {removed ? effect.title : <Link to={`/my-effects/${effect.id}`}>{effect.title}</Link>}
        </p>
        <p>{EFFECT_STATUS_LABELS[effect.status]}</p>
        {remove.error && (
          <p className="field-error" role="alert">
            {errorText(remove.error)}
          </p>
        )}
      </div>
      <div className="clip-actions">
        {effect.status === 'PUBLISHED' && <Link to={`/effects/${effect.slug}`}>View page</Link>}
        {!removed && (
          <button
            type="button"
            className="text-button"
            aria-label={`Delete ${effect.title}`}
            disabled={remove.isPending}
            onClick={() => {
              if (window.confirm(`Delete ${effect.title}? This cannot be undone.`)) remove.mutate();
            }}
          >
            Delete
          </button>
        )}
      </div>
    </li>
  );
}
